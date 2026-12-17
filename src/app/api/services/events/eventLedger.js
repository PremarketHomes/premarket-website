/**
 * Sponsorship ledger: reserve, release, expire and extend sponsored places.
 *
 * THE CAP IS STRUCTURAL. The event has exactly `cap` (100) place documents, `sponsorshipPlaces/{eventId}_{000..099}`,
 * created once and never added to. A reservation claims one free place in a transaction; a place can hold at most one
 * reservation or campaign at a time; so no sequence or burst of requests can ever produce place 101. Because claims are
 * spread over 100 documents (not one shared counter), a burst of simultaneous requests completes quickly instead of
 * queueing on a single hot document: requests that race for the same place retry on another one, and when no place is
 * free the caller gets a clean "cap reached".
 *
 * `availableNow` opens places in batches: only places numbered below it can be claimed (lowering it never takes back a
 * place already in use).
 *
 * One allocation per PROPERTY SUBMISSION: `sponsorshipAllocations/{eventId}_sub_{submissionId}` (deterministic, so a
 * submission can never hold two places, and a retried or doubled request finds the same document). An agent may have
 * several submissions, so several places; there is no per-agent limit unless a Premarket admin sets one
 * (`perAgentLimit`, or the participant's own `entitlement`). When a limit applies it is exact: the claim counts the
 * agent's held places with a query inside the transaction AND writes the participant record, so one agent's
 * simultaneous claims are serialised. With no limit (the default) the participant record is only read, so different
 * properties of the same agent never queue behind each other.
 *
 * Lifecycle of a place:  free → reserved (allocation for one submission, with expiry) → redeemed (campaign; permanent)
 *                                       ↘ free again (released / expired / revoked)
 * A redeemed place is never freed: deleting the campaign does not return it. Registration, roster import and
 * activation never reserve anything: a place is reserved only for an eligible property submission.
 *
 * Redemption (reserved → redeemed) happens in eventCampaignService.js, in the same transaction as the campaign, its
 * excluded billing record, its attribution and the submission becoming 'ready'.
 */
import { FieldValue } from 'firebase-admin/firestore';
import {
  COLL, EventError, eventDefinition, effectiveConfig, participantDocId, auditEntry, toIso, participantLimit,
  submissionAllocationId,
} from './eventStore';
import { OPEN_SUBMISSION_STATUSES } from '../../../utils/events/submissions';

const HOUR = 3600 * 1000;
const MAX_HISTORY = 20;
const CLAIM_ROUNDS = 40;      // a lost race for one place is retried on another one
const CANDIDATES = 25;        // free places fetched per round; one is picked at random to spread simultaneous claims
export const TX_ATTEMPTS = 10;

export const PLACES = 'sponsorshipPlaces';
export const placeDocId = (eventId, index) => `${eventId}_${String(index).padStart(3, '0')}`;

/** Reservation still holding a place at `nowMs`. */
export const isLiveReservation = (a, nowMs) => a?.status === 'reserved' && Number(a.expiresAtMs) > nowMs;
/** Holds a place (counts against the cap and any per-agent limit). */
export const holdsPlace = (a, nowMs) => a?.status === 'redeemed' || isLiveReservation(a, nowMs);
/** Whether a place can be claimed by a new reservation at `nowMs`. */
export const placeClaimable = (p, limit, nowMs) => !!p && p.index < limit
  && (p.status === 'free' || (p.status === 'reserved' && Number(p.expiresAtMs) <= nowMs));

const historyWith = (prev, entry) => [...(Array.isArray(prev) ? prev : []), entry].slice(-MAX_HISTORY);
const openLimit = (config) => Math.min(config.sponsorship.cap, config.sponsorship.availableNow);

const refs = (db, eventId) => ({
  event: db.collection(COLL.events).doc(eventId),
  participant: (uid) => db.collection(COLL.participants).doc(participantDocId(eventId, uid)),
  submission: (id) => db.collection(COLL.submissions).doc(id),
  allocationForSubmission: (submissionId) => db.collection(COLL.allocations).doc(submissionAllocationId(eventId, submissionId)),
  allocationById: (id) => db.collection(COLL.allocations).doc(id),
  place: (i) => db.collection(PLACES).doc(placeDocId(eventId, i)),
  placeById: (id) => db.collection(PLACES).doc(id),
});

const freePlace = (p) => ({ ...p, status: 'free', allocationId: null, uid: null, country: null, officeKey: null, expiresAtMs: null, propertyId: null, updatedAt: FieldValue.serverTimestamp() });

/** A submission whose reservation lapsed or was released goes back to review (unless it has moved on). */
const backToReview = (sub, { nowMs, by, note }) => ({
  status: 'review',
  updatedAtMs: nowMs,
  statusHistory: historyWith(sub.statusHistory, { at: nowMs, status: 'review', by, note }),
});

/** Create any missing place documents (idempotent; never more than the definition's cap). Returns how many were created. */
export async function ensurePlaces(db, eventId) {
  const def = eventDefinition(eventId);
  const r = refs(db, eventId);
  const all = Array.from({ length: def.sponsorship.cap }, (_, i) => r.place(i));
  const snaps = await db.getAll(...all);
  const missing = snaps.map((s, i) => (s.exists ? null : i)).filter((i) => i != null);
  for (let k = 0; k < missing.length; k += 400) {
    const batch = db.batch();
    missing.slice(k, k + 400).forEach((i) => batch.create(r.place(i), { eventId, index: i, status: 'free', allocationId: null, uid: null, country: null, officeKey: null, expiresAtMs: null, propertyId: null, createdAt: FieldValue.serverTimestamp() }));
    try { await batch.commit(); } catch (e) { if (e?.code !== 6) throw e; /* ALREADY_EXISTS: created concurrently, fine */ }
  }
  return missing.length;
}

/**
 * Up to CANDIDATES claimable places (outside any transaction; the claim re-checks inside one). Each request starts its
 * search at a random place number (wrapping round), so simultaneous requests look at different places instead of all
 * racing for the lowest-numbered free ones.
 */
async function findCandidates(db, eventId, limit, nowMs, exclude) {
  const base = db.collection(PLACES).where('eventId', '==', eventId);
  const start = Math.floor(Math.random() * Math.max(1, limit));
  const [above, below, stale] = await Promise.all([
    base.where('status', '==', 'free').where('index', '>=', start).where('index', '<', limit).orderBy('index').limit(CANDIDATES).get(),
    base.where('status', '==', 'free').where('index', '<', start).orderBy('index').limit(CANDIDATES).get(),
    base.where('status', '==', 'reserved').where('expiresAtMs', '<=', nowMs).limit(CANDIDATES).get(),
  ]);
  return [...above.docs, ...below.docs, ...stale.docs]
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((p) => !exclude.has(p.id) && placeClaimable(p, limit, nowMs));
}

class PlaceTaken extends Error {}

const submissionMayReserve = (sub) => !!sub && OPEN_SUBMISSION_STATUSES.includes(sub.status);
/** Contention the database gave up on (lock timeout under a burst): safe to retry on another place. */
const isContention = (e) => e?.code === 10 || /ABORTED|Transaction lock timeout|Transaction is invalid or closed/i.test(String(e?.message || ''));

/** The agent's places held now (live reservations + redeemed), read inside `tx`. */
async function heldByAgent(tx, db, { eventId, uid, nowMs, excludeId = null }) {
  const snap = await tx.get(db.collection(COLL.allocations).where('eventId', '==', eventId).where('uid', '==', uid));
  return snap.docs.filter((d) => d.id !== excludeId && holdsPlace(d.data(), nowMs)).length;
}

/**
 * Reserve one sponsored place for property submission `submissionId` (Premarket confirmed it eligible). Idempotent: a
 * submission already holding a place gets that same allocation back ({ existing: true }). Throws EventError:
 * event-closed | not-found | not-eligible | not-approved | limit-reached | cap-reached | busy. Nothing is written unless
 * a place is reserved. `fromWaitlist`: the system offering a freed place to a waitlisted submission.
 */
export async function reserveForSubmission(db, { eventId, submissionId, actorUid, actorRole = 'superAdmin', nowMs = Date.now(), fromWaitlist = false }) {
  const def = eventDefinition(eventId);
  const r = refs(db, eventId);
  const tried = new Set();
  let ensured = false;
  for (let round = 0; round < CLAIM_ROUNDS; round += 1) {
    // Cheap pre-checks (all re-checked inside the transaction) so a request that can't reserve never touches a place.
    const [eventSnap, subSnap, allocSnap] = await Promise.all([r.event.get(), r.submission(submissionId).get(), r.allocationForSubmission(submissionId).get()]);
    const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
    const sub = subSnap.exists ? subSnap.data() : null;
    if (!sub || sub.eventId !== eventId) throw new EventError('Submission not found', 404, 'not-found');
    if (allocSnap.exists && holdsPlace(allocSnap.data(), nowMs)) return { existing: true, id: allocSnap.id, ...allocSnap.data(), updatedAt: null };
    if (config.status !== 'open') throw new EventError('Sponsored places are not open right now.', 409, 'event-closed');
    if (!submissionMayReserve(sub)) throw new EventError('This submission is closed.', 409, 'not-eligible');
    const partSnap = await r.participant(sub.uid).get();
    if (!partSnap.exists || partSnap.data().status !== 'approved') throw new EventError('The agent must be an approved Your Day participant.', 403, 'not-approved');
    const limit = openLimit(config);
    const candidates = await findCandidates(db, eventId, limit, nowMs, tried);
    if (!candidates.length) {
      if (!ensured && (await ensurePlaces(db, eventId)) > 0) { ensured = true; continue; }
      throw new EventError('All sponsored places are currently allocated.', 409, 'cap-reached');
    }
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    try {
      return await claimPlace(db, { def, eventId, submissionId, uid: subSnap.data().uid, actorUid, actorRole, nowMs, placeId: pick.id, fromWaitlist });
    } catch (e) {
      if (e instanceof PlaceTaken) { tried.add(pick.id); continue; }
      if (!(e instanceof EventError) && isContention(e)) { tried.add(pick.id); continue; }
      throw e;
    }
  }
  throw new EventError('Sponsored places are in very high demand right now. Please try again in a moment.', 503, 'busy');
}

async function claimPlace(db, { def, eventId, submissionId, uid, actorUid, actorRole, nowMs, placeId, fromWaitlist }) {
  const r = refs(db, eventId);
  const placeRef = r.placeById(placeId);
  const subRef = r.submission(submissionId);
  const allocRef = r.allocationForSubmission(submissionId);
  const partRef = r.participant(uid);
  return db.runTransaction(async (tx) => {
    // Every read comes before the first write (all the usual ones at once, to keep the transaction short).
    const [eventSnap, subSnap, allocSnap, placeSnap, partSnap] = await Promise.all([tx.get(r.event), tx.get(subRef), tx.get(allocRef), tx.get(placeRef), tx.get(partRef)]);
    const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
    const sub = subSnap.exists ? subSnap.data() : null;
    if (!sub || sub.eventId !== eventId) throw new EventError('Submission not found', 404, 'not-found');
    const prev = allocSnap.exists ? allocSnap.data() : null;
    if (prev && holdsPlace(prev, nowMs)) return { existing: true, id: allocRef.id, ...prev, updatedAt: null };
    if (config.status !== 'open') throw new EventError('Sponsored places are not open right now.', 409, 'event-closed');
    if (!submissionMayReserve(sub)) throw new EventError('This submission is closed.', 409, 'not-eligible');
    if (sub.uid !== uid) throw new PlaceTaken(); // moved to another agent meanwhile: start again with the new agent
    const part = partSnap.exists ? partSnap.data() : null;
    if (!part || part.status !== 'approved') throw new EventError('The agent must be an approved Your Day participant.', 403, 'not-approved');

    // Optional per-agent limit (none by default), counted exactly inside this transaction.
    const perAgent = participantLimit(part, config);
    if (perAgent != null && (await heldByAgent(tx, db, { eventId, uid, nowMs, excludeId: allocRef.id })) >= perAgent) {
      throw new EventError(`This agent already holds ${perAgent} sponsored ${perAgent === 1 ? 'place' : 'places'} (the limit set for them).`, 409, 'limit-reached');
    }
    const place = placeSnap.exists ? placeSnap.data() : null;
    if (!placeClaimable(place, openLimit(config), nowMs)) throw new PlaceTaken();

    // Taking over another submission's LAPSED reservation: that allocation is marked expired and its submission goes
    // back to review, in this same transaction.
    const staleRef = place.status === 'reserved' && place.allocationId && place.allocationId !== allocRef.id ? r.allocationById(place.allocationId) : null;
    const staleSnap = staleRef ? await tx.get(staleRef) : null;
    const stale = staleSnap?.exists ? staleSnap.data() : null;
    const staleSubRef = stale?.status === 'reserved' && stale.submissionId ? r.submission(stale.submissionId) : null;
    const staleSub = staleSubRef ? await tx.get(staleSubRef) : null;
    // This submission's own lapsed reservation on ANOTHER place: that place is freed too.
    const oldPlaceRef = prev?.status === 'reserved' && prev.placeId && prev.placeId !== placeId ? r.placeById(prev.placeId) : null;
    const oldPlace = oldPlaceRef ? await tx.get(oldPlaceRef) : null;

    const expiresAtMs = nowMs + config.sponsorship.reservationTtlHours * HOUR;
    const country = sub.country || part.country || null;
    const allocation = {
      eventId,
      uid: sub.uid,
      submissionId,
      placeId,
      status: 'reserved',
      officeKey: part.officeKey || null,
      country,
      reservedAtMs: nowMs,
      expiresAtMs,
      redeemedAtMs: null,
      propertyId: null,
      reservedBy: { uid: actorUid || 'system', role: actorRole },
      history: historyWith(prev?.status === 'reserved' && prev.placeId ? [...(prev.history || []), { at: nowMs, status: 'expired', by: 'system' }] : prev?.history,
        { at: nowMs, status: 'reserved', by: actorUid || 'system', placeId, fromWaitlist: fromWaitlist === true }),
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (stale && stale.status === 'reserved') {
      tx.set(staleRef, { ...stale, status: 'expired', expiredAtMs: nowMs, history: historyWith(stale.history, { at: nowMs, status: 'expired', by: 'system' }), updatedAt: FieldValue.serverTimestamp() });
      if (staleSub?.exists && staleSub.data().status === 'reserved') tx.update(staleSubRef, backToReview(staleSub.data(), { nowMs, by: 'system', note: 'reservation-lapsed' }));
    }
    if (oldPlace?.exists && oldPlace.data().allocationId === allocRef.id && oldPlace.data().status === 'reserved') tx.set(oldPlaceRef, freePlace(oldPlace.data()));
    tx.set(allocRef, allocation);
    tx.set(placeRef, { ...place, status: 'reserved', allocationId: allocRef.id, uid: sub.uid, country, officeKey: allocation.officeKey, expiresAtMs, propertyId: null, updatedAt: FieldValue.serverTimestamp() });
    tx.update(subRef, {
      status: 'reserved',
      allocationId: allocRef.id,
      reservedAtMs: nowMs,
      updatedAtMs: nowMs,
      statusHistory: historyWith(sub.statusHistory, { at: nowMs, status: 'reserved', by: actorUid || 'system', note: fromWaitlist ? 'place-available' : null }),
    });
    // With a limit, the participant record is the lock that serialises this agent's claims (see heldByAgent).
    if (perAgent != null) tx.update(partRef, { placeClaimedAtMs: nowMs });
    auditEntry(db, { eventId, action: 'allocation.reserved', actorUid: actorUid || 'system', actorRole, target: { uid: sub.uid, submissionId, allocationId: allocRef.id, placeId }, detail: { expiresAt: new Date(expiresAtMs).toISOString(), fromWaitlist: fromWaitlist === true } }, tx);
    return { id: allocRef.id, ...allocation, updatedAt: null };
  }, { maxAttempts: TX_ATTEMPTS });
}

/**
 * Release (or expire / revoke) an UNUSED reservation. A redeemed place is never released: it stays with its campaign.
 * The submission it was held for goes to `submissionStatus` (default: back to 'review'), in the same transaction.
 */
export async function releaseAllocation(db, { eventId, allocationId, actorUid = null, actorRole = 'system', reason = 'released', nowMs = Date.now(), onlyIfExpired = false, submissionStatus = 'review', note = null }) {
  if (!['released', 'expired', 'revoked'].includes(reason)) throw new EventError('Invalid release reason', 400, 'invalid');
  const r = refs(db, eventId);
  const ref = r.allocationById(allocationId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().eventId !== eventId) throw new EventError('Allocation not found', 404, 'not-found');
    const a = snap.data();
    const placeRef = a.placeId ? r.placeById(a.placeId) : null;
    const placeSnap = placeRef ? await tx.get(placeRef) : null;
    const subRef = a.submissionId ? r.submission(a.submissionId) : null;
    const subSnap = subRef ? await tx.get(subRef) : null;
    if (a.status === 'redeemed') throw new EventError('This place has already been used for a campaign and can’t be released.', 409, 'already-redeemed');
    if (a.status !== 'reserved') return { id: ref.id, status: a.status, unchanged: true };
    if (onlyIfExpired && isLiveReservation(a, nowMs)) return { id: ref.id, status: a.status, unchanged: true };
    tx.set(ref, { ...a, status: reason, releasedAtMs: nowMs, history: historyWith(a.history, { at: nowMs, status: reason, by: actorUid || 'system' }), updatedAt: FieldValue.serverTimestamp() });
    if (placeSnap?.exists && placeSnap.data().allocationId === ref.id && placeSnap.data().status === 'reserved') tx.set(placeRef, freePlace(placeSnap.data()));
    if (subSnap?.exists && subSnap.data().status === 'reserved' && subSnap.data().allocationId === ref.id) {
      const sub = subSnap.data();
      const by = actorUid || 'system';
      const why = note || (reason === 'expired' ? 'reservation-lapsed' : 'reservation-released');
      tx.update(subRef, submissionStatus === 'review'
        ? backToReview(sub, { nowMs, by, note: why })
        : { status: submissionStatus, updatedAtMs: nowMs, statusHistory: historyWith(sub.statusHistory, { at: nowMs, status: submissionStatus, by, note: why }) });
    }
    auditEntry(db, { eventId, action: `allocation.${reason}`, actorUid, actorRole, target: { uid: a.uid, submissionId: a.submissionId || null, allocationId: ref.id, placeId: a.placeId || null } }, tx);
    return { id: ref.id, status: reason };
  }, { maxAttempts: TX_ATTEMPTS });
}

/** Extend an unused reservation's expiry by `hours` (admin). */
export async function extendAllocation(db, { eventId, allocationId, hours, actorUid, nowMs = Date.now() }) {
  const h = Number(hours);
  if (!Number.isInteger(h) || h < 1 || h > 24 * 30) throw new EventError('Extension must be 1–720 hours', 400, 'invalid');
  const r = refs(db, eventId);
  const ref = r.allocationById(allocationId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().eventId !== eventId) throw new EventError('Allocation not found', 404, 'not-found');
    const a = snap.data();
    const placeRef = r.placeById(a.placeId);
    const place = await tx.get(placeRef);
    if (!isLiveReservation(a, nowMs) || !place.exists || place.data().allocationId !== ref.id) throw new EventError('Only a live reservation can be extended.', 409, 'not-reserved');
    const expiresAtMs = Number(a.expiresAtMs) + h * HOUR;
    tx.set(ref, { ...a, expiresAtMs, history: historyWith(a.history, { at: nowMs, status: 'extended', by: actorUid, hours: h }), updatedAt: FieldValue.serverTimestamp() });
    tx.update(placeRef, { expiresAtMs, updatedAt: FieldValue.serverTimestamp() });
    auditEntry(db, { eventId, action: 'allocation.extended', actorUid, actorRole: 'superAdmin', target: { uid: a.uid, submissionId: a.submissionId || null, allocationId: ref.id }, detail: { hours: h } }, tx);
    return { id: ref.id, expiresAt: new Date(expiresAtMs).toISOString() };
  }, { maxAttempts: TX_ATTEMPTS });
}

/** Release every expired reservation of the event (cron / admin). Each one in its own transaction. */
export async function sweepExpired(db, eventId, { nowMs = Date.now(), limit = 200 } = {}) {
  const snap = await db.collection(COLL.allocations)
    .where('eventId', '==', eventId).where('status', '==', 'reserved').where('expiresAtMs', '<=', nowMs).limit(limit).get();
  let expired = 0;
  for (const d of snap.docs) {
    const res = await releaseAllocation(db, { eventId, allocationId: d.id, reason: 'expired', nowMs, onlyIfExpired: true });
    if (!res.unchanged) expired += 1;
  }
  return { expired };
}

/** Pure: summary of the place pool. `remaining` = places claimable now; `unallocated` = cap − held (reserved + redeemed). */
export function summarisePlaces(places, config, nowMs = Date.now()) {
  const limit = openLimit(config);
  const out = { cap: config.sponsorship.cap, availableNow: config.sponsorship.availableNow, reserved: 0, redeemed: 0, remaining: 0, unallocated: 0, byCountry: {} };
  for (const p of places) {
    const live = p.status === 'reserved' && Number(p.expiresAtMs) > nowMs;
    if (p.status === 'redeemed') out.redeemed += 1;
    if (live) out.reserved += 1;
    if (p.status === 'redeemed' || live) {
      const c = p.country || 'unknown';
      out.byCountry[c] = out.byCountry[c] || { reserved: 0, redeemed: 0 };
      out.byCountry[c][p.status === 'redeemed' ? 'redeemed' : 'reserved'] += 1;
    }
    if (placeClaimable(p, limit, nowMs)) out.remaining += 1;
  }
  // Places not yet created (an event that has never opened) are all still to come.
  out.remaining += Math.max(0, limit - places.filter((p) => p.index < limit).length);
  out.unallocated = Math.max(0, out.cap - out.reserved - out.redeemed);
  return out;
}

export async function loadPlaces(db, eventId) {
  const snap = await db.collection(PLACES).where('eventId', '==', eventId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** Short cache for the public "places remaining" figure (read by landing-page visitors). */
const summaryCache = new Map();
export async function placeSummary(db, eventId, config, { maxAgeMs = 0, nowMs = Date.now() } = {}) {
  const hit = summaryCache.get(eventId);
  if (maxAgeMs && hit && nowMs - hit.at < maxAgeMs && hit.key === JSON.stringify(config.sponsorship)) return hit.value;
  const value = summarisePlaces(await loadPlaces(db, eventId), config, nowMs);
  summaryCache.set(eventId, { at: nowMs, key: JSON.stringify(config.sponsorship), value });
  return value;
}

/**
 * Check the place pool against the allocation records (read-only; the admin console and the hourly job show it).
 * Consistent = never more than `cap` places, every reserved/redeemed place points at an allocation in the same state,
 * and every reserved/redeemed allocation holds a place that points back at it.
 */
export async function reconcileLedger(db, eventId) {
  const def = eventDefinition(eventId);
  const [places, allocSnap] = await Promise.all([loadPlaces(db, eventId), db.collection(COLL.allocations).where('eventId', '==', eventId).get()]);
  const allocations = new Map(allocSnap.docs.map((d) => [d.id, d.data()]));
  const problems = [];
  if (places.length > def.sponsorship.cap) problems.push(`more than ${def.sponsorship.cap} places`);
  for (const p of places) {
    if (p.status === 'free') continue;
    const a = allocations.get(p.allocationId);
    if (!a) problems.push(`place ${p.index}: allocation missing`);
    else if (a.status !== p.status && !(p.status === 'reserved' && a.status === 'expired')) problems.push(`place ${p.index}: ${p.status} vs allocation ${a.status}`);
  }
  for (const [id, a] of allocations) {
    if (a.status !== 'reserved' && a.status !== 'redeemed') continue;
    const p = places.find((x) => x.id === a.placeId);
    if (!p || p.allocationId !== id) problems.push(`allocation ${id}: place not held`);
  }
  return {
    places: places.length,
    reserved: places.filter((p) => p.status === 'reserved').length,
    redeemed: places.filter((p) => p.status === 'redeemed').length,
    consistent: problems.length === 0,
    problems: problems.slice(0, 20),
  };
}

/** Allocation as the API returns it. */
export const allocationView = (id, a, nowMs = Date.now()) => ({
  id,
  uid: a.uid,
  submissionId: a.submissionId || null,
  country: a.country || null,
  status: a.status === 'reserved' && Number(a.expiresAtMs) <= nowMs ? 'expired' : a.status,
  reservedAt: a.reservedAtMs ? new Date(a.reservedAtMs).toISOString() : null,
  expiresAt: a.expiresAtMs ? new Date(a.expiresAtMs).toISOString() : null,
  redeemedAt: a.redeemedAtMs ? new Date(a.redeemedAtMs).toISOString() : toIso(a.redeemedAt),
  propertyId: a.propertyId || null,
});
