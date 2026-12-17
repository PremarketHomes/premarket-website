/**
 * Event participation: applying, eligibility verification, approval decisions, and the agent's own view.
 *
 * A participant is an ordinary Premarket agent with one extra server-only record. Applying never changes the agent's
 * account, office membership or campaigns. Everything that decides eligibility comes from the server (the account's
 * own Firebase Auth email + verification, its server-side office), never from what the browser says about it; the
 * declared Harcourts office is recorded for reporting only and grants nothing.
 */
import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import {
  COLL, EventError, eventDefinition, effectiveConfig, participantDocId, auditEntry, loadEvent, toIso, publicEventView,
  participantLimit,
} from './eventStore';
import { EVENTS } from '../../../utils/events/yourday';
import { allocationView, placeSummary } from './eventLedger';
import { loadEventCampaigns, publicFigures } from './eventMetrics';
import { namedInReporting } from './eventLeadership';
import { listAgentSubmissions, campaignLinks, qrImageUrl, agentCoaching } from './eventSubmissions';
import { publicOrigin } from './eventOrigin';
import { getOrCreatePropNumbers } from '../shortLinkService';
import { isPublicStatus } from './eventPresentation';

const isAgentUser = (u) => !!(u?.agent || u?.isAgent || u?.roles?.includes?.('agent'));
const clean = (v, max) => (typeof v === 'string' ? v.normalize('NFKC').replace(/[\u0000-\u001f\u007f<>{}\\^`|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const digits = (v) => String(v || '').replace(/[^\d+]/g, '');

/** A stable key for "the same office": the Premarket office when onboarded, else the declared Harcourts office. */
export function officeKeyFor({ officeId, country, officeName, officeCity }) {
  if (officeId) return `office:${officeId}`;
  const norm = (s) => String(s || '').toLowerCase().replace(/^harcourts\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
  return `declared:${country}:${norm(officeName)}|${norm(officeCity)}`;
}

/** Pure: how an application is verified, from server-side facts only. */
export function verificationFor({ email, emailVerified, officeId }, eligibility) {
  if (officeId && eligibility.includeOfficeIds.includes(officeId)) return 'office';
  const domain = String(email || '').toLowerCase().split('@')[1] || '';
  if (emailVerified === true && domain && eligibility.emailDomains.some((d) => domain === d || domain.endsWith(`.${d}`))) return 'email-domain';
  return null;
}

/** Pure: the status a new application starts in. */
export function initialStatus(config, verification) {
  if (!config.sponsorship.requiresApproval) return 'approved';
  if (verification && config.eligibility.autoApproveVerified) return 'approved';
  return 'applied';
}

export function participantView(p) {
  if (!p) return null;
  return {
    status: p.status,
    country: p.country,
    declaredOffice: p.declaredOffice || null,
    officeId: p.officeId || null,
    verification: { method: p.verification?.method || null },
    appliedAt: toIso(p.appliedAt) || (p.appliedAtMs ? new Date(p.appliedAtMs).toISOString() : null),
    decidedAt: p.decidedAtMs ? new Date(p.decidedAtMs).toISOString() : null,
    // Shown in Harcourts leadership reporting under the terms this agent accepted (see eventLeadership.js).
    leadershipReporting: namedInReporting(p, (Object.prototype.hasOwnProperty.call(EVENTS, p.eventId) && EVENTS[p.eventId].namedReportingTermsVersions) || []),
    termsVersion: p.termsVersion || null,
    prepared: p.verification?.method === 'roster', // prepared by Premarket from the Harcourts roster
  };
}

/**
 * Apply to take part. Idempotent: a second application returns the existing record unchanged. Returns
 * { participant, created, autoApproved }.
 */
export async function applyToEvent(db, { eventId, uid, input, nowMs = Date.now() }) {
  const def = eventDefinition(eventId);
  const config = await loadEvent(db, eventId);
  if (config.status !== 'open') throw new EventError('Registration isn’t open yet.', 409, 'event-closed');

  const country = input?.country;
  if (!config.eligibility.countries.includes(country)) throw new EventError('Choose Australia or New Zealand.', 400, 'invalid-country');
  const officeName = clean(input?.officeName, 120);
  const officeCity = clean(input?.officeCity, 80);
  if (officeName.length < 2) throw new EventError('Enter your Harcourts office name.', 400, 'invalid-office');
  if (officeCity.length < 2) throw new EventError('Enter your office’s town or city.', 400, 'invalid-office');
  const mobile = digits(input?.mobile);
  if (mobile.replace('+', '').length < 8 || mobile.replace('+', '').length > 15) throw new EventError('Enter a valid mobile number.', 400, 'invalid-mobile');
  if (input?.acceptTerms !== true || input?.termsVersion !== def.termsVersion) throw new EventError('Please accept the Your Day participation terms.', 400, 'terms');

  const userRef = db.collection('users').doc(uid);
  const userSnap = await userRef.get();
  const user = userSnap.exists ? userSnap.data() : null;
  if (!user || !isAgentUser(user)) throw new EventError('Your Day is for agents. Create an agent account to apply.', 403, 'not-agent');
  if (user.officeId && config.eligibility.excludeOfficeIds.includes(user.officeId)) {
    throw new EventError('Your office isn’t taking part in this sponsorship. Contact Premarket for details.', 403, 'office-not-eligible');
  }

  let authUser = null;
  try { authUser = await getAuth().getUser(uid); } catch { /* unknown: treated as unverified */ }
  const verification = verificationFor({ email: authUser?.email || user.email, emailVerified: authUser?.emailVerified, officeId: user.officeId }, config.eligibility);
  const status = initialStatus(config, verification);

  const partRef = db.collection(COLL.participants).doc(participantDocId(eventId, uid));
  const record = {
    eventId,
    uid,
    status,
    country,
    declaredOffice: { name: officeName, city: officeCity },
    officeId: user.officeId || null,
    officeKey: officeKeyFor({ officeId: user.officeId, country, officeName, officeCity }),
    mobile,
    verification: { method: verification, at: verification ? nowMs : null },
    termsVersion: def.termsVersion,
    termsAcceptedAtMs: nowMs,
    // No leaderboard toggle: these terms include leadership reporting (namedReportingTermsVersions).
    appliedAt: FieldValue.serverTimestamp(),
    appliedAtMs: nowMs,
    decidedAtMs: status === 'approved' ? nowMs : null,
    decidedBy: status === 'approved' ? 'auto' : null,
    history: [{ at: nowMs, status, by: status === 'approved' ? 'auto' : uid }],
  };

  const created = await db.runTransaction(async (tx) => {
    const existing = await tx.get(partRef);
    if (existing.exists) return false;
    tx.create(partRef, record);
    auditEntry(db, { eventId, action: 'participant.applied', actorUid: uid, actorRole: 'agent', target: { uid }, detail: { country, status, verification } }, tx);
    return true;
  });
  // Registration never takes a sponsored place: places belong to property submissions (eventSubmissions.js).
  return { participant: participantView((await partRef.get()).data()), created, autoApproved: created && status === 'approved', allocation: null };
}

async function setParticipantStatus(db, { eventId, uid, status, actorUid, actorRole, note = null, nowMs = Date.now() }) {
  const ref = db.collection(COLL.participants).doc(participantDocId(eventId, uid));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new EventError('Participant not found', 404, 'not-found');
    const p = snap.data();
    tx.update(ref, { status, decidedAtMs: nowMs, decidedBy: actorUid, history: [...(p.history || []), { at: nowMs, status, by: actorUid, note }].slice(-20) });
    auditEntry(db, { eventId, action: `participant.${status}`, actorUid, actorRole, target: { uid }, detail: note ? { note } : null }, tx);
    return { from: p.status, to: status };
  });
}

const ACTION_STATUS = { approve: 'approved', decline: 'declined', waitlist: 'waitlisted', remove: 'removed' };

/**
 * Admin decision on an application. Approving never reserves a place (places belong to property submissions).
 * 'waitlist' is kept for records made before the managed-submission model.
 */
export async function decideParticipant(db, { eventId, uid, action, note = null, actorUid, nowMs = Date.now() }) {
  eventDefinition(eventId);
  const status = ACTION_STATUS[action];
  if (!status) throw new EventError('Unknown action', 400, 'invalid');
  const cleanNote = clean(note, 300) || null;
  if (status === 'approved' || status === 'waitlisted') {
    // A roster-prepared agent is approved (or waitlisted) by activating, which records their acceptance of the terms;
    // never by an admin. Premarket can still remove or decline them.
    const snap = await db.collection(COLL.participants).doc(participantDocId(eventId, uid)).get();
    if (snap.exists && snap.data().status === 'invited') throw new EventError('This agent hasn’t activated yet. They’re approved when they accept the terms from their activation link.', 409, 'not-activated');
  }
  const change = await setParticipantStatus(db, { eventId, uid, status, actorUid, actorRole: 'superAdmin', note: cleanNote, nowMs });
  return { ...change, allocation: null };
}

/**
 * The Premarket dashboard's "Your Day" menu item: shown only to an agent who takes part (two document reads, nothing
 * about the event itself), and only once the event is public.
 */
export async function getMyEventNav(db, { eventId, uid }) {
  const def = eventDefinition(eventId);
  const [eventSnap, partSnap] = await Promise.all([
    db.collection(COLL.events).doc(eventId).get(),
    db.collection(COLL.participants).doc(participantDocId(eventId, uid)).get(),
  ]);
  const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
  const status = partSnap.exists ? partSnap.data().status : null;
  const takesPart = ['invited', 'applied', 'approved', 'waitlisted'].includes(status);
  return { show: isPublicStatus(config.status) && takesPart };
}

/** The signed-in agent's own Your Day view (contract: GET /api/events/{id}/me). */
export async function getMyEventView(db, { eventId, uid, nowMs = Date.now() }) {
  const def = eventDefinition(eventId);
  const [eventSnap, partSnap, allocSnap] = await Promise.all([
    db.collection(COLL.events).doc(eventId).get(),
    db.collection(COLL.participants).doc(participantDocId(eventId, uid)).get(),
    db.collection(COLL.allocations).where('eventId', '==', eventId).where('uid', '==', uid).get(),
  ]);
  const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
  const participant = partSnap.exists ? partSnap.data() : null;
  // During the private presentation ('draft', 'preview') or once archived, the event is invisible to anyone who isn't
  // already a participant: the same 404 as an unknown event.
  if (!participant && !isPublicStatus(config.status)) throw new EventError('Not found', 404, 'not-public');
  const allocations = allocSnap.docs.map((d) => allocationView(d.id, d.data())).sort((a, b) => (a.reservedAt || '').localeCompare(b.reservedAt || ''));
  const origin = publicOrigin();
  const approved = participant?.status === 'approved';
  const [{ campaigns }, submissions, summary] = await Promise.all([
    loadEventCampaigns(db, { eventId, agentUid: uid, holds: config.opinionHolds }),
    participant ? listAgentSubmissions(db, { eventId, uid, origin }) : Promise.resolve([]),
    placeSummary(db, eventId, config, { maxAgeMs: 30000, nowMs }),
  ]);
  const visible = campaigns.filter((c) => c.property && c.property.hidden !== true);
  // Each campaign's own links (email and SMS are attributed separately in its report).
  let numbers = {};
  try { numbers = visible.length ? await getOrCreatePropNumbers(db, visible.slice(0, 50).map((c) => c.attribution.propertyId)) : {}; } catch { numbers = {}; }
  const used = allocations.filter((a) => a.status === 'redeemed').length;
  const reservedActive = allocations.filter((a) => a.status === 'reserved').length;
  return {
    event: publicEventView(config, summary),
    eligibility: participant ? { canApply: false, reason: 'already-applied' } : { canApply: config.status === 'open', reason: config.status === 'open' ? null : 'event-not-open' },
    participant: participantView(participant),
    allocations,
    sponsorship: {
      perAgentLimit: participantLimit(participant, config),
      limit: participantLimit(participant, config), // older clients
      used,
      reservedActive,
      valuePerCampaign: { amount: config.sponsorship.valueAmount, currency: config.sponsorship.valueCurrency },
      payable: { amount: 0, currency: config.sponsorship.valueCurrency },
    },
    submissions,
    campaigns: visible.map((c) => {
      const n = numbers[c.attribution.propertyId] || null;
      return {
        propertyId: c.attribution.propertyId,
        submissionId: c.attribution.submissionId || null,
        address: c.property.formattedAddress || c.property.address || c.attribution.addressSnapshot || null,
        country: c.attribution.country,
        currency: c.attribution.currency,
        status: c.status,
        createdAt: toIso(c.property.createdAt) || (c.attribution.enrolledAtMs ? new Date(c.attribution.enrolledAtMs).toISOString() : null),
        thumbnail: Array.isArray(c.property.imageUrls) && c.property.imageUrls[0] ? c.property.imageUrls[0] : null,
        campaignUrl: `/find-property?propertyId=${encodeURIComponent(c.attribution.propertyId)}`,
        propNumber: n,
        links: campaignLinks(n, origin),
        qrUrl: qrImageUrl(eventId, n, origin),
        metrics: publicFigures(c.figures),
      };
    }),
    // Coaching join links and resources are for participants only.
    coaching: approved ? agentCoaching(config, nowMs) : { next: null, upcoming: [], past: [], resources: [] },
    support: config.support || null,
    synthetic: config.synthetic === true,
  };
}
