/**
 * Premarket superadmin event console: read models and configuration changes. Every route that calls these has already
 * checked verifyAdmin (superAdmin) and requireEventsEnabled. Every change writes an audit entry.
 */
import crypto from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import {
  COLL, EventError, eventDefinition, effectiveConfig, EVENT_STATUSES, EVENT_EMAIL_TYPES, auditEntry, toIso, grantDocId, participantDocId,
} from './eventStore';
import { allocationView, reconcileLedger, placeSummary, ensurePlaces } from './eventLedger';
import { loadEventCampaigns, publicFigures } from './eventMetrics';
import { participantView } from './eventParticipants';
import { isPublicStatus } from './eventPresentation';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const nameOf = (u) => (u ? `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || 'Unknown' : 'Unknown');

async function usersById(db, uids) {
  const ids = [...new Set(uids.filter(Boolean))];
  const out = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    const snaps = await db.getAll(...batch.map((id) => db.collection('users').doc(id)));
    snaps.forEach((s) => { if (s.exists) out.set(s.id, s.data()); });
  }
  return out;
}

export async function getAdminOverview(db, eventId) {
  const def = eventDefinition(eventId);
  const [eventSnap, partSnap, attSnap] = await Promise.all([
    db.collection(COLL.events).doc(eventId).get(),
    db.collection(COLL.participants).where('eventId', '==', eventId).get(),
    db.collection(COLL.campaigns).where('eventId', '==', eventId).get(),
  ]);
  const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
  const places = await placeSummary(db, eventId, config);
  const parts = partSnap.docs.map((d) => d.data());
  const atts = attSnap.docs.map((d) => d.data());
  const applications = { invited: 0, applied: 0, approved: 0, waitlisted: 0, declined: 0, withdrawn: 0, removed: 0 };
  parts.forEach((p) => { applications[p.status] = (applications[p.status] || 0) + 1; });

  const byCountry = config.countries.map((country) => ({
    country,
    agents: parts.filter((p) => p.country === country && p.status === 'approved').length,
    campaigns: atts.filter((a) => a.country === country).length,
  }));
  const offices = new Map();
  parts.filter((p) => p.status === 'approved').forEach((p) => {
    const key = p.officeKey || 'unknown';
    const o = offices.get(key) || { office: p.declaredOffice?.name || 'Unknown office', country: p.country, agents: 0, campaigns: 0 };
    o.agents += 1;
    offices.set(key, o);
  });
  atts.forEach((a) => { const o = offices.get(a.officeKey || 'unknown'); if (o) o.campaigns += 1; });

  const [reconcile, subSnap] = await Promise.all([
    reconcileLedger(db, eventId),
    db.collection(COLL.submissions).where('eventId', '==', eventId).select('status', 'country').get(),
  ]);
  const submissions = { total: subSnap.size, byStatus: {}, byCountry: {} };
  subSnap.docs.forEach((d) => {
    const s = d.data();
    submissions.byStatus[s.status] = (submissions.byStatus[s.status] || 0) + 1;
    if (s.country) submissions.byCountry[s.country] = (submissions.byCountry[s.country] || 0) + 1;
  });
  return {
    event: { ...config, runtimeExists: eventSnap.exists, updatedAt: toIso(eventSnap.data()?.updatedAt) },
    counters: {
      cap: config.sponsorship.cap, availableNow: config.sponsorship.availableNow, reserved: places.reserved, redeemed: places.redeemed,
      remaining: places.remaining, unallocated: places.unallocated, byCountry: places.byCountry,
    },
    // Same shape as the public view: combined AU + NZ, from the place ledger.
    availability: {
      cap: config.sponsorship.cap, reserved: places.reserved, redeemed: places.redeemed,
      remaining: Math.max(0, config.sponsorship.cap - places.reserved - places.redeemed), openNow: Math.max(0, places.remaining),
    },
    submissions,
    ledger: reconcile,
    applications,
    distribution: { byCountry, byOffice: [...offices.values()].sort((a, b) => b.agents - a.agents || a.office.localeCompare(b.office)) },
    value: {
      utilised: { amount: places.redeemed * config.sponsorship.valueAmount, currency: config.sponsorship.valueCurrency },
      payable: { amount: 0, currency: config.sponsorship.valueCurrency },
    },
    synthetic: config.synthetic === true,
  };
}

export async function listParticipants(db, eventId, { status = null } = {}) {
  eventDefinition(eventId);
  let q = db.collection(COLL.participants).where('eventId', '==', eventId);
  if (status) q = q.where('status', '==', status);
  const [snap, allocSnap, attSnap] = await Promise.all([
    q.get(),
    db.collection(COLL.allocations).where('eventId', '==', eventId).get(),
    db.collection(COLL.campaigns).where('eventId', '==', eventId).get(),
  ]);
  const parts = snap.docs.map((d) => d.data());
  const users = await usersById(db, parts.map((p) => p.uid));
  const allocCount = new Map(); allocSnap.docs.forEach((d) => { const a = d.data(); if (a.status === 'reserved' || a.status === 'redeemed') allocCount.set(a.uid, (allocCount.get(a.uid) || 0) + 1); });
  const campCount = new Map(); attSnap.docs.forEach((d) => { const a = d.data(); campCount.set(a.agentUid, (campCount.get(a.agentUid) || 0) + 1); });
  return {
    participants: parts.map((p) => ({
      uid: p.uid,
      name: nameOf(users.get(p.uid)),
      email: users.get(p.uid)?.email || null,
      ...participantView(p),
      allocations: allocCount.get(p.uid) || 0,
      campaigns: campCount.get(p.uid) || 0,
    })).sort((a, b) => (b.appliedAt || '').localeCompare(a.appliedAt || '')),
  };
}

/**
 * The event as one "office" (superAdmin): every Harcourts office taking part, with its agents, submissions, campaigns
 * and buyer engagement, plus event totals. Read from the event's own records only: no Premarket office membership is
 * created or implied, and an HPH office's own reporting is unchanged (its campaigns simply also appear here, counted once).
 */
export async function listEventOffices(db, eventId, { loadCampaigns = loadEventCampaigns } = {}) {
  const def = eventDefinition(eventId);
  const [eventSnap, partSnap, subSnap] = await Promise.all([
    db.collection(COLL.events).doc(eventId).get(),
    db.collection(COLL.participants).where('eventId', '==', eventId).get(),
    db.collection(COLL.submissions).where('eventId', '==', eventId).select('uid', 'status', 'country').get(),
  ]);
  const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
  const { campaigns } = await loadCampaigns(db, { eventId, holds: config.opinionHolds });
  const parts = partSnap.docs.map((d) => d.data()).filter((p) => !['declined', 'removed', 'withdrawn'].includes(p.status));
  const officeOfUid = new Map(parts.map((p) => [p.uid, p.officeKey || 'unknown']));
  const rows = new Map();
  const row = (key, seed) => {
    if (!rows.has(key)) rows.set(key, { officeKey: key, name: seed?.declaredOffice?.name || 'Unknown office', city: seed?.declaredOffice?.city || null, country: seed?.country || null, agents: 0, activatedAgents: 0, invitedAgents: 0, submissions: 0, openSubmissions: 0, campaigns: 0, views: 0, priceOpinions: 0, registrations: 0 });
    return rows.get(key);
  };
  for (const p of parts) {
    const o = row(p.officeKey || 'unknown', p);
    o.agents += 1;
    if (p.status === 'approved') o.activatedAgents += 1;
    if (p.status === 'invited') o.invitedAgents += 1;
  }
  for (const d of subSnap.docs) {
    const s = d.data();
    if (s.status === 'duplicate') continue; // the same property twice is counted once
    const o = row(officeOfUid.get(s.uid) || 'unknown', null);
    o.submissions += 1;
    if (['received', 'importing', 'review', 'needs_info', 'reserved', 'waitlisted'].includes(s.status)) o.openSubmissions += 1;
  }
  for (const c of campaigns) {
    if (!c.counted) continue;
    const o = row(c.attribution.officeKey || officeOfUid.get(c.attribution.agentUid) || 'unknown', { declaredOffice: c.attribution.declaredOffice, country: c.attribution.country });
    const f = publicFigures(c.figures);
    o.campaigns += 1;
    o.views += f.views || 0;
    o.priceOpinions += f.priceOpinions || 0;
    o.registrations += f.registrations || 0;
  }
  const offices = [...rows.values()].sort((a, b) => b.campaigns - a.campaigns || b.agents - a.agents || a.name.localeCompare(b.name));
  const sum = (k) => offices.reduce((t, o) => t + (o[k] || 0), 0);
  return {
    offices,
    totals: {
      offices: offices.filter((o) => o.officeKey !== 'unknown').length,
      agents: sum('agents'), activatedAgents: sum('activatedAgents'), invitedAgents: sum('invitedAgents'),
      submissions: sum('submissions'), openSubmissions: sum('openSubmissions'),
      campaigns: sum('campaigns'), views: sum('views'), priceOpinions: sum('priceOpinions'), registrations: sum('registrations'),
    },
  };
}

export async function listAllocations(db, eventId) {
  eventDefinition(eventId);
  const snap = await db.collection(COLL.allocations).where('eventId', '==', eventId).get();
  const rows = snap.docs.map((d) => ({ ...allocationView(d.id, d.data()), reassignedFrom: d.data().reassignedFrom || null }));
  const users = await usersById(db, rows.map((r) => r.uid));
  return { allocations: rows.map((r) => ({ ...r, agentName: nameOf(users.get(r.uid)) })).sort((a, b) => (b.reservedAt || '').localeCompare(a.reservedAt || '')) };
}

export async function listEventCampaigns(db, eventId) {
  const def = eventDefinition(eventId);
  const eventSnap = await db.collection(COLL.events).doc(eventId).get();
  const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
  const [{ campaigns }, chargeSnaps] = await Promise.all([
    loadEventCampaigns(db, { eventId, holds: config.opinionHolds }),
    db.collection('propertyCharges').where('sponsorship.eventId', '==', eventId).get(),
  ]);
  const charges = new Map(chargeSnaps.docs.map((d) => [d.id, d.data()]));
  const users = await usersById(db, campaigns.map((c) => c.attribution.agentUid));
  return {
    campaigns: campaigns.map((c) => {
      const charge = charges.get(c.attribution.propertyId);
      return {
        propertyId: c.attribution.propertyId,
        address: c.property?.formattedAddress || c.property?.address || c.attribution.addressSnapshot || null,
        agentUid: c.attribution.agentUid,
        agentName: nameOf(users.get(c.attribution.agentUid)),
        office: c.attribution.declaredOffice?.name || null,
        country: c.attribution.country,
        currency: c.attribution.currency,
        status: c.status,
        isTest: c.isTest,
        createdAt: c.attribution.enrolledAtMs ? new Date(c.attribution.enrolledAtMs).toISOString() : toIso(c.property?.createdAt),
        metrics: publicFigures(c.figures),
        billing: {
          status: charge?.status || 'missing',
          sponsored: !!charge?.sponsorship,
          value: { amount: charge?.sponsorship?.valueAmount ?? def.sponsorship.valueAmount, currency: charge?.sponsorship?.valueCurrency || 'AUD' },
          payable: { amount: 0, currency: charge?.sponsorship?.valueCurrency || 'AUD' },
        },
      };
    }).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
  };
}

export async function listAudit(db, eventId, { limit = 200 } = {}) {
  eventDefinition(eventId);
  const snap = await db.collection(COLL.audit).where('eventId', '==', eventId).orderBy('at', 'desc').limit(Math.min(500, Math.max(1, limit))).get();
  const entries = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const isPerson = (u) => u && !['auto', 'system'].includes(u);
  const users = await usersById(db, [...entries.map((e) => e.actorUid), ...entries.map((e) => e.target?.uid), ...entries.map((e) => e.target?.toUid)].filter(isPerson));
  return {
    entries: entries.map((e) => ({
      id: e.id,
      at: toIso(e.at),
      action: e.action,
      actorName: isPerson(e.actorUid) ? nameOf(users.get(e.actorUid)) : 'System',
      actorRole: e.actorRole || null,
      // Plain text (the stored target / detail are objects).
      target: auditTargetText(e.target, users),
      detail: auditDetailText(e.detail),
    })),
  };
}

function auditTargetText(target, users) {
  if (target == null) return null;
  if (typeof target !== 'object') return String(target);
  const parts = [];
  const who = (uid) => (users.has(uid) ? nameOf(users.get(uid)) : uid);
  if (target.uid) parts.push(who(target.uid));
  if (target.toUid) parts.push(`to ${who(target.toUid)}`);
  if (target.propertyId) parts.push(`campaign ${target.propertyId}`);
  if (target.placeId) parts.push(`place ${String(target.placeId).split('_').pop()}`);
  else if (target.allocationId) parts.push(`allocation ${target.allocationId}`);
  if (!parts.length && target.eventId) parts.push(target.eventId);
  return parts.join(' · ') || null;
}

function auditDetailText(detail) {
  if (detail == null) return null;
  if (typeof detail !== 'object') return String(detail);
  const text = Object.entries(detail)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(', ');
  return text.length > 300 ? `${text.slice(0, 297)}…` : (text || null);
}

const intOrNull = (v, min, max) => {
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new EventError(`Must be a whole number from ${min} to ${max}.`, 400, 'invalid');
  return n;
};

/** Apply an admin settings change (contract: PATCH /api/admin/events/{id}). Only known keys; the hard cap never changes. */
export async function updateEventSettings(db, { eventId, patch, actorUid }) {
  const def = eventDefinition(eventId);
  const ref = db.collection(COLL.events).doc(eventId);
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists ? snap.data() : {};
    const next = { ...current };
    const changes = {};
    if (patch.status !== undefined) {
      if (!EVENT_STATUSES.includes(patch.status)) throw new EventError('Unknown status', 400, 'invalid');
      // Leaving the private presentation ('draft', 'preview') for any public status is the official launch: it opens
      // the page to everyone and lets agents register. It needs its own explicit confirmation, separate from every
      // other setting, so it can never happen by accident.
      // Any move from a non-public status ('draft', 'preview' or 'archived') to a public one counts as the launch.
      const from = EVENT_STATUSES.includes(current.status) ? current.status : 'draft';
      if (!isPublicStatus(from) && isPublicStatus(patch.status)) {
        if (patch.confirmPublicLaunch !== true) throw new EventError('Opening the event to the public needs explicit confirmation.', 409, 'confirm-public-launch');
        changes.publicLaunch = { from, to: patch.status };
      }
      next.status = patch.status; changes.status = patch.status;
    }
    if (patch.sponsorship) {
      const s = { ...(current.sponsorship || {}) };
      const p = patch.sponsorship;
      if (p.availableNow !== undefined) s.availableNow = intOrNull(p.availableNow, 0, def.sponsorship.cap) ?? def.sponsorship.cap;
      // null / '' = no per-agent limit (the default); otherwise 1–100 places held at once per agent.
      if (p.perAgentLimit !== undefined) s.perAgentLimit = (p.perAgentLimit === null || p.perAgentLimit === '') ? null : (intOrNull(p.perAgentLimit, 1, 100) ?? def.sponsorship.perAgentLimit ?? null);
      if (p.reservationTtlHours !== undefined) s.reservationTtlHours = intOrNull(p.reservationTtlHours, 1, 720) ?? def.sponsorship.reservationTtlHours;
      if (p.requiresApproval !== undefined) s.requiresApproval = p.requiresApproval !== false;
      next.sponsorship = s; changes.sponsorship = p;
    }
    if (patch.eligibility) {
      const e = { ...(current.eligibility || {}) };
      const p = patch.eligibility;
      const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter(Boolean).slice(0, 50);
      if (p.emailDomains !== undefined) e.emailDomains = list(p.emailDomains).map((d) => d.toLowerCase().replace(/^@/, ''));
      if (p.autoApproveVerified !== undefined) e.autoApproveVerified = p.autoApproveVerified === true;
      if (p.includeOfficeIds !== undefined) e.includeOfficeIds = list(p.includeOfficeIds);
      if (p.excludeOfficeIds !== undefined) e.excludeOfficeIds = list(p.excludeOfficeIds);
      if (p.countries !== undefined) e.countries = list(p.countries).filter((c) => def.countries[c]);
      next.eligibility = e; changes.eligibility = p;
    }
    if (patch.notifications) {
      const n = { ...(current.notifications || {}) };
      for (const [k, v] of Object.entries(patch.notifications)) if (EVENT_EMAIL_TYPES.includes(k)) n[k] = v === true;
      next.notifications = n; changes.notifications = patch.notifications;
    }
    if (patch.pricingIntelligence !== undefined) { next.pricingIntelligence = patch.pricingIntelligence === true; changes.pricingIntelligence = next.pricingIntelligence; }
    if (!Object.keys(changes).length) throw new EventError('Nothing to change', 400, 'invalid');
    next.updatedAt = FieldValue.serverTimestamp();
    next.updatedBy = actorUid;
    tx.set(ref, next);
    auditEntry(db, { eventId, action: 'event.settings', actorUid, actorRole: 'superAdmin', target: { eventId }, detail: changes }, tx);
    return effectiveConfig(def, { ...next, updatedAt: null });
  });
  // The fixed pool of `cap` place documents exists before anyone can reserve (idempotent; never more than the cap).
  if (result.status === 'open' || result.status === 'preview') await ensurePlaces(db, eventId);
  return result;
}

/* ───────────────────────────── leadership access ───────────────────────────── */

export async function listGrants(db, eventId) {
  eventDefinition(eventId);
  const snap = await db.collection(COLL.grants).where('eventId', '==', eventId).get();
  const grants = snap.docs.map((d) => d.data());
  const users = await usersById(db, grants.map((g) => g.uid));
  return {
    grants: grants.map((g) => ({
      uid: g.uid, name: nameOf(users.get(g.uid)), email: users.get(g.uid)?.email || g.email || null,
      countries: g.countries || [], namedAgentReporting: g.namedAgentReporting !== false, // on unless switched off
      grantedAt: toIso(g.grantedAt), status: g.status,
    })).sort((a, b) => (b.grantedAt || '').localeCompare(a.grantedAt || '')),
    invitations: [],
  };
}

/**
 * Give an account event leadership access. An existing Premarket account is granted as-is (its roles, office and
 * campaigns are untouched). A new email gets a leadership-only account (no office, no agent role, no billing) and a
 * one-time password set-up link, sent through the normal email path (on staging it is recorded, never sent).
 */
export async function grantLeadership(db, { eventId, email, countries, namedAgentReporting = true, actorUid, sendSetupLink }) {
  const def = eventDefinition(eventId);
  const addr = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(addr)) throw new EventError('Enter a valid email address.', 400, 'invalid-email');
  const allowed = (Array.isArray(countries) ? countries : []).filter((c) => def.countries[c]);
  if (!allowed.length) throw new EventError('Choose at least one country.', 400, 'invalid-countries');

  let user = null; let created = false;
  try { user = await getAuth().getUserByEmail(addr); } catch (e) { if (e?.code !== 'auth/user-not-found') throw e; }
  if (!user) {
    user = await getAuth().createUser({ email: addr, password: crypto.randomBytes(24).toString('base64url'), emailVerified: false });
    await db.collection('users').doc(user.uid).create({ email: addr, firstName: '', lastName: '', roles: ['leadership'], createdAt: FieldValue.serverTimestamp(), createdVia: `event-leadership:${eventId}` });
    created = true;
  }
  const ref = db.collection(COLL.grants).doc(grantDocId(eventId, user.uid));
  await db.runTransaction(async (tx) => {
    tx.set(ref, { eventId, uid: user.uid, email: addr, countries: allowed, namedAgentReporting: namedAgentReporting !== false, status: 'active', grantedBy: actorUid, grantedAt: FieldValue.serverTimestamp() });
    auditEntry(db, { eventId, action: 'leadership.granted', actorUid, actorRole: 'superAdmin', target: { uid: user.uid }, detail: { countries: allowed, namedAgentReporting: namedAgentReporting !== false, newAccount: created } }, tx);
  });
  if (created && typeof sendSetupLink === 'function') {
    try { await sendSetupLink({ uid: user.uid, email: addr }); } catch (e) { console.error('leadership setup link failed:', e?.message); }
  }
  return { uid: user.uid, created };
}

export async function revokeLeadership(db, { eventId, uid, actorUid }) {
  eventDefinition(eventId);
  const ref = db.collection(COLL.grants).doc(grantDocId(eventId, uid));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new EventError('Grant not found', 404, 'not-found');
    tx.update(ref, { status: 'revoked', revokedAt: FieldValue.serverTimestamp(), revokedBy: actorUid });
    auditEntry(db, { eventId, action: 'leadership.revoked', actorUid, actorRole: 'superAdmin', target: { uid } }, tx);
    return { uid, status: 'revoked' };
  });
}

export { participantDocId };
