/**
 * Sponsorship ledger: reserve, release, expire, extend and reassign sponsored places.
 *
 * THE CAP IS STRUCTURAL. The event has exactly `cap` (100) place documents, `sponsorshipPlaces/{eventId}_{000..099}`,
 * created once and never added to. A reservation claims one free place in a transaction; a place can hold at most one
 * reservation or campaign at a time; so no sequence or burst of requests can ever produce place 101. Because claims are
 * spread over 100 documents (not one shared counter), a burst of simultaneous requests (e.g. registrations opening)
 * completes quickly instead of queueing on a single hot document: requests that race for the same place retry on
 * another one, and when no place is free the agent gets a clean "cap reached".
 *
 * `availableNow` opens places in batches: only places numbered below it can be claimed (lowering it never takes back a
 * place already in use).
 *
 * Per-agent limit: each agent has deterministic allocation slots `{eventId}_{uid}_{n}` (n up to perAgentLimit), read in
 * the same transaction as the place, so one agent can't hold more than their limit either.
 *
 * Lifecycle of a place:  free → reserved (allocation, with expiry) → redeemed (campaign; permanent)
 *                                       ↘ free again (released / expired / revoked)
 * A redeemed place is never freed: deleting the campaign does not return it.
 *
 * Redemption (reserved → redeemed) happens in eventCampaignService.js, in the same transaction as the campaign, its
 * excluded billing record and its attribution.
 */
import { FieldValue } from 'firebase-admin/firestore';
import {
  COLL, EventError, eventDefinition, effectiveConfig, participantDocId, allocationDocId, auditEntry, toIso, participantLimit,
} from './eventStore';

const HOUR = 3600 * 1000;
const MAX_HISTORY = 20;
const CLAIM_ROUNDS = 40;      // a lost race for one place is retried on another one
const CANDIDATES = 25;        // free places fetched per round; one is picked at random to spread simultaneous claims
export const TX_ATTEMPTS = 10;

export const PLACES = 'sponsorshipPlaces';
export const placeDocId = (eventId, index) => `${eventId}_${String(index).padStart(3, '0')}`;

/** Reservation still holding a place at `nowMs`. */
export const isLiveReservation = (a, nowMs) => a?.status === 'reserved' && Number(a.expiresAtMs) > nowMs;
/** Counts against the agent's limit. */
export const holdsPlace = (a, nowMs) => a?.status === 'redeemed' || isLiveReservation(a, nowMs);
/** Whether a place can be claimed by a new reservation at `nowMs`. */
export const placeClaimable = (p, limit, nowMs) => !!p && p.index < limit
  && (p.status === 'free' || (p.status === 'reserved' && Number(p.expiresAtMs) <= nowMs));

const historyWith = (prev, entry) => [...(Array.isArray(prev) ? prev : []), entry].slice(-MAX_HISTORY);
const openLimit = (config) => Math.min(config.sponsorship.cap, config.sponsorship.availableNow);

const refs = (db, eventId) => ({
  event: db.collection(COLL.events).doc(eventId),
  participant: (uid) => db.collection(COLL.participants).doc(participantDocId(eventId, uid)),
  allocation: (uid, n) => db.collection(COLL.allocations).doc(allocationDocId(eventId, uid, n)),
  allocationById: (id) => db.collection(COLL.allocations).doc(id),
  place: (i) => db.collection(PLACES).doc(placeDocId(eventId, i)),
  placeById: (id) => db.collection(PLACES).doc(id),
});

const freePlace = (p) => ({ ...p, status: 'free', allocationId: null, uid: null, country: null, officeKey: null, expiresAtMs: null, propertyId: null, updatedAt: FieldValue.serverTimestamp() });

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

/**
 * Reserve one sponsored place for approved participant `uid`. Throws EventError: event-closed | not-approved |
 * limit-reached | cap-reached. Nothing is written unless a place is reserved.
 * `fromWaitlist` (the system offering a freed place): a WAITLISTED participant is accepted too, and becomes approved in
 * the same transaction that reserves the place, so they are never approved without one.
 */
export async function reserveAllocation(db, { eventId, uid, actorUid, actorRole = 'agent', nowMs = Date.now(), fromWaitlist = false }) {
  const def = eventDefinition(eventId);
  const r = refs(db, eventId);
  const tried = new Set();
  let ensured = false;
  for (let round = 0; round < CLAIM_ROUNDS; round += 1) {
    // Cheap pre-checks (re-checked inside the transaction) so an agent who can't reserve never touches a place.
    const [eventSnap, partSnap] = await Promise.all([r.event.get(), r.participant(uid).get()]);
    const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
    if (config.status !== 'open') throw new EventError('Sponsored places are not open right now.', 409, 'event-closed');
    if (!partSnap.exists || !mayReserve(partSnap.data(), fromWaitlist)) throw new EventError('Your Your Day application must be approved first.', 403, 'not-approved');
    const limit = openLimit(config);
    const candidates = await findCandidates(db, eventId, limit, nowMs, tried);
    if (!candidates.length) {
      if (!ensured && (await ensurePlaces(db, eventId)) > 0) { ensured = true; continue; }
      // Distinguish "this agent already has theirs" from "the event is full".
      const agentLimit = participantLimit(partSnap.data(), config);
      const slots = await Promise.all(Array.from({ length: agentLimit }, (_, i) => r.allocation(uid, i + 1).get()));
      if (slots.filter((s) => s.exists && holdsPlace(s.data(), nowMs)).length >= agentLimit) {
        throw new EventError('You already hold your sponsored place for this event.', 409, 'limit-reached');
      }
      throw new EventError('All sponsored places are currently taken.', 409, 'cap-reached');
    }
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    try {
      return await claimPlace(db, { def, eventId, uid, actorUid, actorRole, nowMs, placeId: pick.id, fromWaitlist });
    } catch (e) {
      if (e instanceof PlaceTaken) { tried.add(pick.id); continue; }
      throw e;
    }
  }
  throw new EventError('Sponsored places are in very high demand right now. Please try again in a moment.', 503, 'busy');
}

const mayReserve = (part, fromWaitlist) => part?.status === 'approved' || (fromWaitlist === true && part?.status === 'waitlisted');

async function claimPlace(db, { def, eventId, uid, actorUid, actorRole, nowMs, placeId, fromWaitlist = false }) {
  const r = refs(db, eventId);
  const placeRef = r.placeById(placeId);
  return db.runTransaction(async (tx) => {
    const [eventSnap, partSnap, placeSnap] = await Promise.all([tx.get(r.event), tx.get(r.participant(uid)), tx.get(placeRef)]);
    const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
    if (config.status !== 'open') throw new EventError('Sponsored places are not open right now.', 409, 'event-closed');
    const part = partSnap.exists ? partSnap.data() : null;
    if (!part || !mayReserve(part, fromWaitlist)) throw new EventError('Your Your Day application must be approved first.', 403, 'not-approved');

    const perAgent = participantLimit(part, config);
    const slotRefs = Array.from({ length: perAgent }, (_, i) => r.allocation(uid, i + 1));
    const slots = await Promise.all(slotRefs.map((ref) => tx.get(ref)));
    if (slots.filter((s) => s.exists && holdsPlace(s.data(), nowMs)).length >= perAgent) {
      throw new EventError('You already hold your sponsored place for this event.', 409, 'limit-reached');
    }
    const place = placeSnap.exists ? placeSnap.data() : null;
    if (!placeClaimable(place, openLimit(config), nowMs)) throw new PlaceTaken();

    // Taking over an expired reservation: that allocation is marked expired in this same transaction.
    const staleRef = place.status === 'reserved' && place.allocationId ? r.allocationById(place.allocationId) : null;
    const staleSnap = staleRef ? await tx.get(staleRef) : null;

    const freeIndex = slots.findIndex((s) => !s.exists || !holdsPlace(s.data(), nowMs));
    const slotRef = slotRefs[freeIndex];
    const prev = slots[freeIndex].exists ? slots[freeIndex].data() : null;
    // This agent's own earlier, lapsed reservation in this slot on ANOTHER place: that place is freed too (read now:
    // every read must come before the first write).
    const oldPlaceRef = prev?.status === 'reserved' && prev.placeId && prev.placeId !== placeId ? r.placeById(prev.placeId) : null;
    const oldPlace = oldPlaceRef ? await tx.get(oldPlaceRef) : null;
    const expiresAtMs = nowMs + config.sponsorship.reservationTtlHours * HOUR;
    const allocation = {
      eventId,
      uid,
      slot: freeIndex + 1,
      placeId,
      status: 'reserved',
      officeKey: part.officeKey || null,
      country: part.country || null,
      reservedAtMs: nowMs,
      expiresAtMs,
      redeemedAtMs: null,
      propertyId: null,
      reservedBy: { uid: actorUid || uid, role: actorRole },
      reassignedFrom: null,
      history: historyWith(prev?.status === 'reserved' && prev.placeId ? [...(prev.history || []), { at: nowMs, status: 'expired', by: 'system' }] : prev?.history,
        { at: nowMs, status: 'reserved', by: actorUid || uid, placeId }),
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (staleSnap?.exists && staleRef.path !== slotRef.path) {
      const s = staleSnap.data();
      if (s.status === 'reserved') tx.set(staleRef, { ...s, status: 'expired', expiredAtMs: nowMs, history: historyWith(s.history, { at: nowMs, status: 'expired', by: 'system' }), updatedAt: FieldValue.serverTimestamp() });
    }
    if (oldPlace?.exists && oldPlace.data().allocationId === slotRef.id && oldPlace.data().status === 'reserved') tx.set(oldPlaceRef, freePlace(oldPlace.data()));
    tx.set(slotRef, allocation);
    tx.set(placeRef, { ...place, status: 'reserved', allocationId: slotRef.id, uid, country: allocation.country, officeKey: allocation.officeKey, expiresAtMs, propertyId: null, updatedAt: FieldValue.serverTimestamp() });
    if (part.status === 'waitlisted') {
      // Offered a freed place from the waitlist: approved together with the reservation.
      tx.update(r.participant(uid), { status: 'approved', decidedAtMs: nowMs, decidedBy: 'system', history: [...(part.history || []), { at: nowMs, status: 'approved', by: 'system', note: 'place-available' }].slice(-20) });
      auditEntry(db, { eventId, action: 'participant.approved', actorUid: 'system', actorRole: 'system', target: { uid }, detail: { note: 'place-available' } }, tx);
    }
    auditEntry(db, { eventId, action: 'allocation.reserved', actorUid: actorUid || uid, actorRole, target: { uid, allocationId: slotRef.id, placeId }, detail: { expiresAt: new Date(expiresAtMs).toISOString() } }, tx);
    return { id: slotRef.id, ...allocation, updatedAt: null };
  }, { maxAttempts: TX_ATTEMPTS });
}

/** Release (or expire / revoke) an UNUSED reservation. A redeemed place is never released: it stays with its campaign. */
export async function releaseAllocation(db, { eventId, allocationId, actorUid = null, actorRole = 'system', reason = 'released', nowMs = Date.now(), onlyIfExpired = false }) {
  if (!['released', 'expired', 'revoked'].includes(reason)) throw new EventError('Invalid release reason', 400, 'invalid');
  const r = refs(db, eventId);
  const ref = r.allocationById(allocationId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().eventId !== eventId) throw new EventError('Allocation not found', 404, 'not-found');
    const a = snap.data();
    const placeRef = a.placeId ? r.placeById(a.placeId) : null;
    const placeSnap = placeRef ? await tx.get(placeRef) : null;
    if (a.status === 'redeemed') throw new EventError('This place has already been used for a campaign and can’t be released.', 409, 'already-redeemed');
    if (a.status !== 'reserved') return { id: ref.id, status: a.status, unchanged: true };
    if (onlyIfExpired && isLiveReservation(a, nowMs)) return { id: ref.id, status: a.status, unchanged: true };
    tx.set(ref, { ...a, status: reason, releasedAtMs: nowMs, history: historyWith(a.history, { at: nowMs, status: reason, by: actorUid || 'system' }), updatedAt: FieldValue.serverTimestamp() });
    if (placeSnap?.exists && placeSnap.data().allocationId === ref.id && placeSnap.data().status === 'reserved') tx.set(placeRef, freePlace(placeSnap.data()));
    auditEntry(db, { eventId, action: `allocation.${reason}`, actorUid, actorRole, target: { uid: a.uid, allocationId: ref.id, placeId: a.placeId || null } }, tx);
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
    auditEntry(db, { eventId, action: 'allocation.extended', actorUid, actorRole: 'superAdmin', target: { uid: a.uid, allocationId: ref.id }, detail: { hours: h } }, tx);
    return { id: ref.id, expiresAt: new Date(expiresAtMs).toISOString() };
  }, { maxAttempts: TX_ATTEMPTS });
}

/**
 * Move an UNUSED reservation to another approved participant, in one transaction: the source becomes 'released' and the
 * target gets the SAME place with the same expiry, so no other agent can take it in between.
 */
export async function reassignAllocation(db, { eventId, allocationId, toUid, actorUid, nowMs = Date.now() }) {
  const def = eventDefinition(eventId);
  const r = refs(db, eventId);
  const srcRef = r.allocationById(allocationId);
  return db.runTransaction(async (tx) => {
    const [eventSnap, srcSnap, targetPart] = await Promise.all([tx.get(r.event), tx.get(srcRef), tx.get(r.participant(toUid))]);
    const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
    if (!srcSnap.exists || srcSnap.data().eventId !== eventId) throw new EventError('Allocation not found', 404, 'not-found');
    const src = srcSnap.data();
    const placeRef = r.placeById(src.placeId);
    const placeSnap = await tx.get(placeRef);
    const part = targetPart.exists ? targetPart.data() : null;
    const limit = participantLimit(part, config);
    const slotRefs = Array.from({ length: limit }, (_, i) => r.allocation(toUid, i + 1));
    const slots = await Promise.all(slotRefs.map((ref) => tx.get(ref)));
    if (!isLiveReservation(src, nowMs) || !placeSnap.exists || placeSnap.data().allocationId !== srcRef.id) throw new EventError('Only a live, unused reservation can be reassigned.', 409, 'not-reserved');
    if (src.uid === toUid) throw new EventError('That agent already holds this place.', 409, 'same-agent');
    if (!part || part.status !== 'approved') throw new EventError('The new agent must be an approved participant.', 409, 'not-approved');
    if (slots.filter((s) => s.exists && holdsPlace(s.data(), nowMs)).length >= limit) throw new EventError('The new agent already holds their sponsored place.', 409, 'limit-reached');
    const i = slots.findIndex((s) => !s.exists || !holdsPlace(s.data(), nowMs));
    const prev = slots[i].exists ? slots[i].data() : null;
    const target = {
      eventId, uid: toUid, slot: i + 1, placeId: src.placeId, status: 'reserved', officeKey: part.officeKey || null, country: part.country || null,
      reservedAtMs: nowMs, expiresAtMs: Number(src.expiresAtMs), redeemedAtMs: null, propertyId: null,
      reservedBy: { uid: actorUid, role: 'superAdmin' }, reassignedFrom: srcRef.id,
      history: historyWith(prev?.history, { at: nowMs, status: 'reserved', by: actorUid, reassignedFrom: srcRef.id }),
      updatedAt: FieldValue.serverTimestamp(),
    };
    tx.set(srcRef, { ...src, status: 'released', releasedAtMs: nowMs, reassignedTo: slotRefs[i].id, history: historyWith(src.history, { at: nowMs, status: 'released', by: actorUid, reassignedTo: toUid }), updatedAt: FieldValue.serverTimestamp() });
    tx.set(slotRefs[i], target);
    tx.update(placeRef, { allocationId: slotRefs[i].id, uid: toUid, country: target.country, officeKey: target.officeKey, updatedAt: FieldValue.serverTimestamp() });
    auditEntry(db, { eventId, action: 'allocation.reassigned', actorUid, actorRole: 'superAdmin', target: { fromUid: src.uid, toUid, allocationId: srcRef.id, newAllocationId: slotRefs[i].id } }, tx);
    return { from: srcRef.id, to: slotRefs[i].id };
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

/** Pure: summary of the place pool. */
export function summarisePlaces(places, config, nowMs = Date.now()) {
  const limit = openLimit(config);
  const out = { cap: config.sponsorship.cap, availableNow: config.sponsorship.availableNow, reserved: 0, redeemed: 0, remaining: 0, byCountry: {} };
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
  status: a.status === 'reserved' && Number(a.expiresAtMs) <= nowMs ? 'expired' : a.status,
  reservedAt: a.reservedAtMs ? new Date(a.reservedAtMs).toISOString() : null,
  expiresAt: a.expiresAtMs ? new Date(a.expiresAtMs).toISOString() : null,
  redeemedAt: a.redeemedAtMs ? new Date(a.redeemedAtMs).toISOString() : toIso(a.redeemedAt),
  propertyId: a.propertyId || null,
});
