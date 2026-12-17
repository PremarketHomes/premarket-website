/**
 * Events (e.g. Harcourts Your Day 2027): storage layout, runtime configuration and audit.
 *
 * Everything here is SERVER-ONLY. Every collection below is covered by the firestore.rules default deny (no client rule
 * matches it), so no browser can read or write event membership, sponsorship, attribution or leadership access.
 *
 *   events/{eventId}                         runtime config: status, live sponsorship limits, eligibility, switches
 *   eventCounters/{eventId}                  { reserved, redeemed, byOffice{}, byCountry{} }: every allocation change
 *                                            reads and writes this ONE document in its transaction, so the cap is
 *                                            enforced in strict order (two requests can never both take the last place)
 *   eventParticipants/{eventId}_{uid}        one application / participation record per agent per event
 *   eventSubmissions/{submissionId}          one property submitted (by the agent, or for them) for a managed campaign
 *   eventSubmissionKeys/{eventId}_{hash}     duplicate lock: one open submission per listing (created with it)
 *   sponsorshipAllocations/{eventId}_sub_{submissionId}  at most one place per submission; the deterministic id is the lock
 *                                            (legacy `{eventId}_{uid}_{n}` slot ids are still read where they exist)
 *   eventCampaigns/{propertyId}              THE trusted event attribution, written in the same transaction as the
 *                                            campaign and its excluded billing record
 *   eventLeadershipGrants/{eventId}_{uid}    who may see the event leadership dashboard, and for which countries
 *   eventAudit/{autoId}                      append-only log of every decision and change
 *   eventInvitations/{sha256(token)}         roster activation links (only the hash is stored)
 *   eventAuthThrottle/{sha256(key)}          request counts for the public Your Day password-recovery route
 *
 * The campaign itself stays the ordinary `properties` document (no duplicate record), and its billing record stays the
 * ordinary `propertyCharges/{propertyId}` (created 'excluded', with a `sponsorship` block).
 */
import { FieldValue } from 'firebase-admin/firestore';
import { EVENTS } from '../../../utils/events/yourday';
import { eventsEnabled } from '../environmentGuard';

export const COLL = Object.freeze({
  events: 'events',
  counters: 'eventCounters',
  participants: 'eventParticipants',
  allocations: 'sponsorshipAllocations',
  campaigns: 'eventCampaigns',
  grants: 'eventLeadershipGrants',
  audit: 'eventAudit',
  invitations: 'eventInvitations', // {sha256(token)}: activation links from the roster import (hash only, never the link)
  throttle: 'eventAuthThrottle', // {sha256(kind + key)}: request counts for the public password-recovery route
  submissions: 'eventSubmissions',
  submissionKeys: 'eventSubmissionKeys',
});

export const EVENT_STATUSES = Object.freeze(['draft', 'preview', 'open', 'paused', 'closed', 'archived']);
// 'invited' = prepared by Premarket from an authorised Harcourts roster: eligible and pre-approved, waiting for the
// agent to activate (accept the terms). No place is reserved for a participant: places belong to property submissions.
// 'waitlisted' is kept only for records made before the managed-submission model (submissions are waitlisted instead).
export const PARTICIPANT_STATUSES = Object.freeze(['invited', 'applied', 'approved', 'waitlisted', 'declined', 'withdrawn', 'removed']);
export const ALLOCATION_STATUSES = Object.freeze(['reserved', 'redeemed', 'expired', 'released', 'revoked']);

export class EventError extends Error {
  constructor(message, status = 400, reason = undefined) {
    super(message);
    this.name = 'EventError';
    this.status = status;
    this.reason = reason;
  }
}

export const participantDocId = (eventId, uid) => `${eventId}_${uid}`;
/** Legacy per-agent slot id (records made before the managed-submission model). */
export const allocationDocId = (eventId, uid, n) => `${eventId}_${uid}_${n}`;
/** The ONE allocation a property submission can ever have. */
export const submissionAllocationId = (eventId, submissionId) => `${eventId}_sub_${submissionId}`;
export const grantDocId = (eventId, uid) => `${eventId}_${uid}`;

/** The static definition (copy, defaults) of a known event, or a 404. Unknown ids are never echoed back. */
export function eventDefinition(eventId) {
  const def = Object.prototype.hasOwnProperty.call(EVENTS, eventId) ? EVENTS[eventId] : null;
  if (!def) throw new EventError('Not found', 404, 'unknown-event');
  return def;
}

/** Every event route starts here: 404 when event features are switched off (production, until approval). */
export function requireEventsEnabled(env = process.env) {
  if (!eventsEnabled(env)) throw new EventError('Not found', 404, 'events-disabled');
}

const clampInt = (v, min, max, fallback) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

/**
 * The event's effective configuration: the static defaults overlaid with the runtime document. A missing runtime
 * document means status 'draft' (nothing is open), so a deployment can never accidentally open an event.
 */
export function effectiveConfig(def, runtime = null) {
  const r = runtime || {};
  const s = { ...def.sponsorship, ...(r.sponsorship || {}) };
  const cap = def.sponsorship.cap; // the hard cap is part of the commercial definition, never raised at runtime
  const sponsorship = {
    cap,
    availableNow: clampInt(s.availableNow, 0, cap, cap),
    valueAmount: def.sponsorship.valueAmount,
    valueCurrency: def.sponsorship.valueCurrency,
    payableAmount: 0,
    // null = no per-agent limit (the default). A Premarket admin may set 1–100.
    perAgentLimit: s.perAgentLimit === null ? null : clampInt(s.perAgentLimit, 1, 100, def.sponsorship.perAgentLimit ?? null),
    reservationTtlHours: clampInt(s.reservationTtlHours, 1, 24 * 30, def.sponsorship.reservationTtlHours),
    requiresApproval: s.requiresApproval !== false,
  };
  const e = r.eligibility || {};
  const eligibility = {
    countries: Array.isArray(e.countries) && e.countries.length ? e.countries.filter((c) => def.countries[c]) : Object.keys(def.countries),
    emailDomains: Array.isArray(e.emailDomains) ? e.emailDomains.map((d) => String(d).toLowerCase().replace(/^@/, '')).filter(Boolean) : [],
    autoApproveVerified: e.autoApproveVerified === true,
    includeOfficeIds: Array.isArray(e.includeOfficeIds) ? e.includeOfficeIds.filter((x) => typeof x === 'string') : [],
    excludeOfficeIds: Array.isArray(e.excludeOfficeIds) ? e.excludeOfficeIds.filter((x) => typeof x === 'string') : [],
  };
  const notifications = {};
  for (const k of EVENT_EMAIL_TYPES) notifications[k] = r.notifications?.[k] === true; // default OFF
  return {
    id: def.id,
    name: def.name,
    status: EVENT_STATUSES.includes(r.status) ? r.status : 'draft',
    countries: Object.keys(def.countries),
    sponsorship,
    eligibility,
    notifications,
    pricingIntelligence: r.pricingIntelligence === true, // aggregate price sentiment: OFF unless switched on
    opinionHolds: r.opinionHolds && typeof r.opinionHolds === 'object' ? r.opinionHolds : {},
    synthetic: r.synthetic === true,
    dates: def.dates,
    termsVersion: def.termsVersion,
    namedReportingTermsVersions: Array.isArray(def.namedReportingTermsVersions) ? [...def.namedReportingTermsVersions] : [],
    submissions: { ...(def.submissions || { maxPerAgentPerDay: 20, maxOpenPerAgent: 50 }) },
    support: def.support || null,
    // Weekly coaching (admin-managed; validated when written, re-checked by coachingView before display).
    coaching: {
      webinars: Array.isArray(r.coaching?.webinars) ? r.coaching.webinars.filter((w) => w && typeof w === 'object') : [],
      resources: Array.isArray(r.coaching?.resources) ? r.coaching.resources.filter((x) => x && typeof x === 'object') : [],
    },
  };
}

/**
 * Event email types (each one OFF until a Premarket admin switches it on). `campaignActivated` is the campaign-ready
 * email (links, QR, CRM wording, coaching); `infoRequested` tells the agent Premarket needs more information about a
 * submitted property; `allocationConfirmed` tells them a sponsored place is held for a property.
 */
export const EVENT_EMAIL_TYPES = Object.freeze([
  'activationInvitation', 'applicationReceived', 'applicationApproved', 'allocationConfirmed', 'reservationExpiring', 'campaignActivated',
  'infoRequested', 'leadershipInvitation',
]);

/**
 * How many sponsored places this participant may hold at once, or null for no limit (the default). Their own
 * entitlement when Premarket set one (e.g. from the Harcourts roster import, 1–100), otherwise the event's per-agent
 * limit. The 100-place cap is separate and absolute.
 */
export function participantLimit(part, config) {
  const own = Number(part?.entitlement);
  if (Number.isInteger(own) && own >= 1 && own <= 100) return own;
  const ev = config.sponsorship.perAgentLimit;
  return Number.isInteger(ev) && ev >= 1 ? ev : null;
}

export async function loadEvent(db, eventId) {
  const def = eventDefinition(eventId);
  const snap = await db.collection(COLL.events).doc(eventId).get();
  return effectiveConfig(def, snap.exists ? snap.data() : null);
}

/** The public view of an event: no figures beyond places remaining, no config internals. `summary` from placeSummary. */
export function publicEventView(config, summary = null) {
  const { cap } = config.sponsorship;
  return {
    id: config.id,
    name: config.name,
    status: config.status,
    countries: config.countries,
    sponsorship: {
      cap,
      valueAmount: config.sponsorship.valueAmount,
      valueCurrency: config.sponsorship.valueCurrency,
      payableAmount: 0,
      perAgentLimit: config.sponsorship.perAgentLimit,
    },
    placesRemaining: summary ? Math.max(0, summary.remaining) : null,
    // The authoritative combined (AU + NZ) availability from the place ledger: live reservations and redeemed
    // campaigns both count as allocated. `openNow` = places that can be claimed right now (batch opening).
    availability: summary ? {
      cap,
      reserved: summary.reserved,
      redeemed: summary.redeemed,
      remaining: Math.max(0, cap - summary.reserved - summary.redeemed),
      openNow: Math.max(0, summary.remaining),
    } : null,
    datesPlaceholder: config.dates?.placeholder === true,
    dates: { AU: config.dates?.AU || {}, NZ: config.dates?.NZ || {} },
  };
}

/** Append-only audit entry. Pass `tx` to write it inside the same transaction as the change it records. */
export function auditEntry(db, { eventId, action, actorUid, actorRole, target = null, detail = null }, tx = null) {
  const ref = db.collection(COLL.audit).doc();
  const data = { eventId, action, actorUid: actorUid || null, actorRole: actorRole || null, target, detail, at: FieldValue.serverTimestamp() };
  if (tx) tx.create(ref, data);
  else return ref.create(data);
  return null;
}

export const toMs = (t) => {
  if (!t) return null;
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (typeof t === 'number') return t;
  const n = new Date(t).getTime();
  return Number.isNaN(n) ? null : n;
};
export const toIso = (t) => { const ms = toMs(t); return ms == null ? null : new Date(ms).toISOString(); };

/** Turns any error into a JSON response body + status, never leaking internals. */
export function errorResponse(err) {
  if (err instanceof EventError) {
    return { body: { error: err.message, reason: err.reason || null, ...(Array.isArray(err.blockers) ? { blockers: err.blockers } : {}) }, status: err.status };
  }
  console.error('Event route error:', err);
  return { body: { error: 'Something went wrong. Please try again.' }, status: 500 };
}
