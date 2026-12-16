/**
 * Your Day 2027 sponsorship: END-TO-END against the local Firestore EMULATOR (real transactions, real contention).
 * Runs the real event services, route handlers and billing code. Only the signed-in user (verifyAuth / verifyAdmin) is
 * faked. Refuses to run unless FIRESTORE_EMULATOR_HOST points at localhost, so it can never touch a real project.
 *
 *   npx firebase emulators:exec --only firestore,auth --project demo-premarket-e2e 'npx vitest run tests/e2e/yourday-event.test.js'
 */
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';

const FS = process.env.FIRESTORE_EMULATOR_HOST;
const ON = Boolean(FS && /^(localhost|127\.0\.0\.1)/.test(FS) && !process.env.FIREBASE_SERVICE_ACCOUNT && !process.env.FIREBASE_PROJECT_ID);
process.env.EVENTS_ENABLED = '1';

vi.mock('../../src/app/api/middleware/auth', async () => {
  const { adminDb } = await import('../../src/app/firebase/adminApp');
  const verifyAuth = async (req) => {
    const uid = req.headers.get('x-test-uid');
    return uid ? { authenticated: true, uid } : { authenticated: false, error: 'Missing or invalid Authorization header', status: 401 };
  };
  return {
    verifyAuth,
    verifyAdmin: async (req) => {
      const a = await verifyAuth(req);
      if (!a.authenticated) return a;
      const u = await adminDb.collection('users').doc(a.uid).get();
      return u.exists && u.data().superAdmin === true ? a : { authenticated: false, error: 'Forbidden', status: 403 };
    },
    verifyCron: () => ({ authenticated: true }),
  };
});

const { adminDb: db } = await import('../../src/app/firebase/adminApp');
const { YOURDAY_ID: EV, YOURDAY } = await import('../../src/app/utils/events/yourday');
const { COLL } = await import('../../src/app/api/services/events/eventStore');
const ledger = await import('../../src/app/api/services/events/eventLedger');
const { createSponsoredCampaign, reassignEventCampaign } = await import('../../src/app/api/services/events/eventCampaignService');
const { applyToEvent, decideParticipant } = await import('../../src/app/api/services/events/eventParticipants');
const { recordPropertyCharge, reconcileMissingCharges } = await import('../../src/app/api/services/billingService');
const { createInvoiceRunFromPendingCharges } = await import('../../src/app/api/services/invoiceRunService');
const { assertNoSponsoredProperties, SponsoredChargeError } = await import('../../src/app/api/services/events/sponsorshipGuard');
const { checkRetroPromotion } = await import('../../src/app/api/services/retroPromotion');
const { POST: reserveRoute } = await import('../../src/app/api/events/[eventId]/reserve/route');
const { POST: campaignRoute } = await import('../../src/app/api/events/[eventId]/campaigns/route');
const { GET: leadershipRoute } = await import('../../src/app/api/events/[eventId]/leadership/route');
const { GET: publicRoute } = await import('../../src/app/api/events/[eventId]/public/route');
const { POST: genericReassignRoute } = await import('../../src/app/api/admin/reassign-properties/route');
const { clearEventSnapshot } = await import('../../src/app/api/services/events/eventSnapshot');
const { POST: rosterRoute } = await import('../../src/app/api/admin/events/[eventId]/roster/route');
const { POST: invitationRoute } = await import('../../src/app/api/events/[eventId]/invitation/route');
const { POST: activateRoute } = await import('../../src/app/api/events/[eventId]/activate/route');
const { POST: recoveryRoute } = await import('../../src/app/api/events/[eventId]/password-recovery/route');
const { getAuth } = await import('firebase-admin/auth');
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
/** Auth emulator: remove every account (Firestore is cleared separately). */
const clearAuth = async () => { if (AUTH_HOST) await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' }); };
/**
 * The Firebase password codes the Auth emulator has issued for this project. (The browser then completes a code with
 * Firebase's own confirmPasswordReset; that step is Firebase's code, not ours, and the emulator's browser-style REST
 * endpoints only serve the emulator's default project, so the tests check the issued code itself.)
 */
const oobCodes = async () => (await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/oobCodes`).then((r) => r.json())).oobCodes || [];
const tokenOf = (url) => new URL(url).searchParams.get('t');
const { getApps } = await import('firebase-admin/app');
const PROJECT = getApps()[0]?.options?.projectId || 'premarket-homes';

let seq = 0;
const rid = () => `req-${Date.now().toString(36)}-${(++seq).toString(36).padStart(10, '0')}`;
const auInput = (n = 1) => ({ address: `${n} Test Street, Paddington NSW`, formattedAddress: `${n} Test Street, Paddington NSW 2021, Australia`, streetNumber: String(n), streetName: 'Test Street', suburb: 'Paddington', state: 'NSW', postcode: '2021', price: '1500000', bedrooms: 3, bathrooms: 2, carSpaces: 1, propertyType: 1, imageUrls: ['https://premarketvideos.b-cdn.net/a.jpg'], title: `Campaign ${n}` });
const req = (method, uid, body) => new Request('http://localhost/x', { method, headers: { 'content-type': 'application/json', ...(uid ? { 'x-test-uid': uid } : {}) }, body: body ? JSON.stringify(body) : undefined });
const ctx = (params = {}) => ({ params: Promise.resolve({ eventId: EV, ...params }) });
const all = async (c, f = (q) => q) => (await f(db.collection(c)).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
/** Place pool as it stands (reserved = live reservations), plus the ledger consistency check. */
const counter = async () => {
  const places = (await db.collection(ledger.PLACES).where('eventId', '==', EV).get()).docs.map((d) => d.data());
  const now = Date.now();
  const byCountry = {};
  places.filter((p) => p.status !== 'free').forEach((p) => { byCountry[p.country] = (byCountry[p.country] || 0) + 1; });
  return { places: places.length, reserved: places.filter((p) => p.status === 'reserved' && p.expiresAtMs > now).length, redeemed: places.filter((p) => p.status === 'redeemed').length, byCountry };
};

async function clear() {
  const r = await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  if (!r.ok) throw new Error('could not clear emulator');
}
const user = (uid, extra = {}) => db.collection('users').doc(uid).set({ firstName: uid, lastName: 'Agent', email: `${uid}@example.test`, agent: true, roles: ['agent'], accountStatus: 'active', ...extra });
/** An approved participant written directly (the application flow itself is tested separately). */
async function participant(uid, country = 'AU', extra = {}) {
  await user(uid);
  await db.collection(COLL.participants).doc(`${EV}_${uid}`).set({
    eventId: EV, uid, status: 'approved', country, officeId: null, officeKey: `declared:${country}:office ${uid.slice(-1)}|city`,
    declaredOffice: { name: `Harcourts ${uid}`, city: 'City' }, termsVersion: YOURDAY.termsVersion, appliedAtMs: Date.now(), history: [], ...extra,
  });
}
async function openEvent(extra = {}) {
  await db.collection(COLL.events).doc(EV).set({ status: 'open', ...extra });
  await ledger.ensurePlaces(db, EV);
  await db.collection('settings').doc('invoicing').set({ pricePerListing: 200, gstRate: 0, billingActivatedAt: new Date('2026-10-21T01:03:29Z'), excludeAgentIds: [] });
}
async function createFor(uid, n = 1, extra = {}) {
  return createSponsoredCampaign(db, { eventId: EV, ownerUid: uid, requestId: rid(), input: auInput(n), acceptTerms: true, ...extra });
}

describe.skipIf(!ON)('Your Day 2027 sponsorship (Firestore emulator)', () => {
  beforeAll(() => { process.env.EVENTS_ENABLED = '1'; });
  beforeEach(async () => { await clear(); await openEvent(); clearEventSnapshot(); });
  // The CAP test pushes 180 transactions through the emulator at once. Leave it empty and give it a moment to settle,
  // so the next test file (e.g. hph-promo's 6-at-once RETRIES test) doesn't start while it is still catching up.
  afterAll(async () => { await clear(); await new Promise((r) => setTimeout(r, 5000)); }, 20000);

  it('CAP: 150 different approved agents reserving at once get exactly 100 places; 50 are told the cap is reached', async () => {
    const uids = Array.from({ length: 150 }, (_, i) => `cap${String(i).padStart(3, '0')}`);
    await Promise.all(uids.map((u, i) => participant(u, i % 3 === 0 ? 'NZ' : 'AU')));
    const results = await Promise.allSettled(uids.map((uid) => reserveRoute(req('POST', uid), ctx())));
    const statuses = await Promise.all(results.map(async (r) => (r.status === 'fulfilled' ? [r.value.status, (await r.value.json()).reason || null] : ['rejected', String(r.reason)])));
    const ok = statuses.filter(([s]) => s === 201).length;
    const capped = statuses.filter(([s, reason]) => s === 409 && reason === 'cap-reached').length;
    expect({ ok, capped, other: 150 - ok - capped }).toEqual({ ok: 100, capped: 50, other: 0 });
    const c = await counter();
    expect(c.places).toBe(100); // the pool never grows
    expect(c.reserved).toBe(100);
    expect(c.redeemed).toBe(0);
    const reserved = await all(COLL.allocations, (q) => q.where('status', '==', 'reserved'));
    expect(reserved.length).toBe(100);
    expect(new Set(reserved.map((a) => a.uid)).size).toBe(100);
    expect(new Set(reserved.map((a) => a.placeId)).size).toBe(100);
    expect((c.byCountry.AU || 0) + (c.byCountry.NZ || 0)).toBe(100);
    expect(await ledger.reconcileLedger(db, EV)).toMatchObject({ consistent: true, places: 100, reserved: 100 });
    // A second wave of 30 more agents: still nobody beyond 100.
    const more = Array.from({ length: 30 }, (_, i) => `late${i}`);
    await Promise.all(more.map((u) => participant(u)));
    const late = await Promise.all(more.map((uid) => reserveRoute(req('POST', uid), ctx())));
    expect(late.every((r) => r.status === 409)).toBe(true);
    expect((await counter()).reserved).toBe(100);
  }, 240000);

  it('ONE PER AGENT: 10 simultaneous reservations by one agent give exactly one place', async () => {
    await participant('solo');
    const rs = await Promise.allSettled(Array.from({ length: 10 }, () => ledger.reserveAllocation(db, { eventId: EV, uid: 'solo', actorUid: 'solo' })));
    expect(rs.filter((r) => r.status === 'fulfilled').length).toBe(1);
    expect(rs.filter((r) => r.status === 'rejected').every((r) => r.reason.reason === 'limit-reached')).toBe(true);
    expect((await counter()).reserved).toBe(1);
  }, 60000);

  it('REDEEM: campaign + excluded charge + attribution + redeemed place, created together; $0 payable; never billable', async () => {
    await participant('ava');
    const r = await createFor('ava');
    expect(r.duplicate).toBe(false);
    const prop = (await db.collection('properties').doc(r.propertyId).get()).data();
    expect(prop).toMatchObject({ userId: 'ava', active: true, visibility: false });
    expect(prop).not.toHaveProperty('eventId'); // attribution is never on the owner-editable document
    const charge = (await db.collection('propertyCharges').doc(r.propertyId).get()).data();
    // A$199 standard value, waived in full: the excluded record shows A$199 even though the live platform price
    // (settings/invoicing, A$200 here) is different, and that live price is left exactly as it was.
    expect(charge).toMatchObject({ status: 'excluded', pricePerListing: 199, totalInc: 199, sponsorship: { eventId: EV, valueAmount: 199, valueCurrency: 'AUD', payableAmount: 0 }, adjustment: { by: 'sponsorship' } });
    expect((await db.collection('settings').doc('invoicing').get()).data().pricePerListing).toBe(200);
    const att = (await db.collection(COLL.campaigns).doc(r.propertyId).get()).data();
    expect(att).toMatchObject({ eventId: EV, agentUid: 'ava', sponsored: true, country: 'AU', currency: 'AUD', allocationId: r.allocationId });
    const alloc = (await db.collection(COLL.allocations).doc(r.allocationId).get()).data();
    expect(alloc).toMatchObject({ status: 'redeemed', propertyId: r.propertyId });
    expect(await counter()).toMatchObject({ reserved: 0, redeemed: 1 });
    // The charge sweep never turns it into a pending charge.
    expect(await recordPropertyCharge({ id: r.propertyId, ...prop })).toMatchObject({ created: false });
    await reconcileMissingCharges();
    expect((await all('propertyCharges', (q) => q.where('status', '==', 'pending'))).length).toBe(0);
  });

  it('NZ: a New Zealand agent’s sponsored campaign is an NZ / NZD campaign; the sponsorship stays A$199 value, $0 payable, never an NZD charge', async () => {
    await participant('kiwi', 'NZ');
    const nzInput = { address: 'Ponsonby, Auckland, New Zealand', formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011', country: 'NZ', price: '1250000', bedrooms: 3, bathrooms: 2, carSpaces: 1, propertyType: 1, imageUrls: ['https://premarketvideos.b-cdn.net/a.jpg'], title: 'NZ campaign' };
    const r = await createSponsoredCampaign(db, { eventId: EV, ownerUid: 'kiwi', requestId: rid(), input: nzInput, acceptTerms: true });
    expect((await db.collection('properties').doc(r.propertyId).get()).data()).toMatchObject({ country: 'NZ', currency: 'NZD', city: 'Auckland', state: 'Auckland' });
    expect((await db.collection(COLL.campaigns).doc(r.propertyId).get()).data()).toMatchObject({ country: 'NZ', currency: 'NZD', sponsorshipValue: { amount: 199, currency: 'AUD' } });
    const charge = (await db.collection('propertyCharges').doc(r.propertyId).get()).data();
    expect(charge).toMatchObject({ status: 'excluded', sponsorship: { valueCurrency: 'AUD', payableAmount: 0 } });
    expect(JSON.stringify(charge)).not.toContain('NZD');
    // An AU address from an NZ participant is refused.
    await participant('kiwi2', 'NZ');
    await expect(createFor('kiwi2')).rejects.toMatchObject({ reason: 'country-mismatch' });
  });

  it('IDEMPOTENT: the same request sent 5 times at once creates one campaign and uses one place', async () => {
    await participant('ben');
    const requestId = rid();
    const rs = await Promise.allSettled(Array.from({ length: 5 }, () => createSponsoredCampaign(db, { eventId: EV, ownerUid: 'ben', requestId, input: auInput(7), acceptTerms: true })));
    const ok = rs.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    expect(new Set(ok.map((x) => x.propertyId)).size).toBe(1);
    expect((await all('properties')).length).toBe(1);
    expect((await all('propertyCharges')).length).toBe(1);
    expect(await counter()).toMatchObject({ redeemed: 1, reserved: 0 });
  }, 60000);

  it('ONE CAMPAIGN PER PLACE: two different campaigns racing for the same place: exactly one wins', async () => {
    await participant('cal');
    const a = await ledger.reserveAllocation(db, { eventId: EV, uid: 'cal', actorUid: 'cal' });
    const rs = await Promise.allSettled([createFor('cal', 1, { allocationId: a.id }), createFor('cal', 2, { allocationId: a.id })]);
    expect(rs.filter((r) => r.status === 'fulfilled').length).toBe(1);
    expect(rs.find((r) => r.status === 'rejected').reason.reason).toBe('already-redeemed');
    expect((await all('properties')).length).toBe(1);
    expect(await counter()).toMatchObject({ redeemed: 1, reserved: 0 });
  });

  it('DELETION: deleting a sponsored campaign does not give the place back', async () => {
    await participant('dee');
    const r = await createFor('dee');
    await db.collection('properties').doc(r.propertyId).delete();
    await expect(ledger.reserveAllocation(db, { eventId: EV, uid: 'dee', actorUid: 'dee' })).rejects.toMatchObject({ reason: 'limit-reached' });
    await expect(createFor('dee', 2)).rejects.toMatchObject({ reason: 'limit-reached' });
    expect(await counter()).toMatchObject({ redeemed: 1, reserved: 0 });
    await reconcileMissingCharges();
    expect((await db.collection('propertyCharges').doc(r.propertyId).get()).data().status).toBe('excluded');
  });

  it('DEFENCE IN DEPTH: even if the charge record were lost or tampered with, nothing bills a sponsored campaign', async () => {
    await participant('eve');
    const r = await createFor('eve');
    const prop = (await db.collection('properties').doc(r.propertyId).get()).data();
    // 1. Charge record lost: the sweep recreates it as a sponsored EXCLUSION, never pending.
    await db.collection('propertyCharges').doc(r.propertyId).delete();
    await recordPropertyCharge({ id: r.propertyId, ...prop });
    expect((await db.collection('propertyCharges').doc(r.propertyId).get()).data()).toMatchObject({ status: 'excluded', sponsorship: { eventId: EV } });
    // 2. Charge tampered to 'pending' with its sponsorship block removed: the invoice run still leaves it out
    //    (checked against the independent server-only attribution record), and the Xero guard refuses it.
    await db.collection('billingContacts').doc('agent:eve').set({ billingEntityKey: 'agent:eve', status: 'confirmed', name: 'Eve', email: 'eve@example.test' });
    const charge = (await db.collection('propertyCharges').doc(r.propertyId).get()).data();
    delete charge.sponsorship; delete charge.adjustment;
    await db.collection('propertyCharges').doc(r.propertyId).set({ ...charge, status: 'pending', billingEntityKey: 'agent:eve', billingEntityType: 'agent' });
    await createInvoiceRunFromPendingCharges({ createdBy: 'test' });
    expect(JSON.stringify(await all('invoiceRunItems'))).not.toContain(r.propertyId);
    await expect(assertNoSponsoredProperties(db, [r.propertyId])).rejects.toBeInstanceOf(SponsoredChargeError);
    // 3. Retro promotion refuses it.
    const sponsoredCharge = { ...charge, status: 'pending', sponsorship: { eventId: EV } };
    const check = await checkRetroPromotion(db, { chargeId: r.propertyId, charge: sponsoredCharge }).catch((e) => ({ refused: e.code || e.reason || e.message }));
    expect(JSON.stringify(check)).toMatch(/sponsored/);
  });

  it('NZ NOT INVOICED: a non-sponsored New Zealand campaign is recorded excluded (review), never pending, never in a run; Australian billing unchanged', async () => {
    await user('kiri'); await user('aussie');
    await db.collection('billingContacts').doc('agent:kiri').set({ billingEntityKey: 'agent:kiri', status: 'confirmed', name: 'Kiri', email: 'kiri@example.test' });
    await db.collection('billingContacts').doc('agent:aussie').set({ billingEntityKey: 'agent:aussie', status: 'confirmed', name: 'Aussie', email: 'aussie@example.test' });
    const nz = { userId: 'kiri', formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', country: 'NZ', currency: 'NZD', createdAt: new Date() };
    const au = { userId: 'aussie', formattedAddress: '1 Test Street, Paddington NSW 2021, Australia', createdAt: new Date() };
    await db.collection('properties').doc('p_nz_plain').set(nz);
    await db.collection('properties').doc('p_au_plain').set(au);
    // The usual billing paths: record-charge (client wizard / managed create) and the hourly sweep.
    expect(await recordPropertyCharge({ id: 'p_nz_plain', ...nz })).toMatchObject({ created: true });
    expect(await recordPropertyCharge({ id: 'p_au_plain', ...au })).toMatchObject({ created: true });
    await reconcileMissingCharges();
    const nzCharge = (await db.collection('propertyCharges').doc('p_nz_plain').get()).data();
    expect(nzCharge).toMatchObject({ status: 'excluded', countryHold: { country: 'NZ', reviewRequired: true }, adjustment: { by: 'country' } });
    expect((await db.collection('propertyCharges').doc('p_au_plain').get()).data()).toMatchObject({ status: 'pending', totalInc: 200 });
    // Even tampered to pending without its hold, the run and the Xero guard leave it out (the stored country decides).
    const { countryHold, adjustment, ...rest } = nzCharge; void countryHold; void adjustment;
    await db.collection('propertyCharges').doc('p_nz_plain').set({ ...rest, status: 'pending', billingEntityKey: 'agent:kiri', billingEntityType: 'agent' });
    await createInvoiceRunFromPendingCharges({ createdBy: 'test' });
    const lines = JSON.stringify(await all('invoiceRunItems'));
    expect(lines).not.toContain('p_nz_plain');
    expect(lines).toContain('p_au_plain');
    await expect(assertNoSponsoredProperties(db, ['p_nz_plain'])).rejects.toBeInstanceOf(SponsoredChargeError);
    await expect(assertNoSponsoredProperties(db, ['p_au_plain'])).resolves.toBeUndefined();
  });

  it('WAITLIST: when the pool is full approved agents wait; freed places go to the waitlist, earliest application first', async () => {
    await openEvent({ sponsorship: { availableNow: 2 } });
    await participant('w1'); await participant('w2');
    for (const u of ['w1', 'w2']) await ledger.reserveAllocation(db, { eventId: EV, uid: u, actorUid: u });
    const t = Date.now();
    await participant('late', 'AU', { status: 'waitlisted', appliedAtMs: t + 2 });
    await participant('early', 'NZ', { status: 'waitlisted', appliedAtMs: t + 1 });
    const { promoteWaitlist } = await import('../../src/app/api/services/events/eventParticipants');
    expect(await promoteWaitlist(db, { eventId: EV })).toEqual([]); // nothing free yet
    // w1's reservation expires: the hourly job releases it and offers it to the earliest waiting agent only.
    const a1 = (await all(COLL.allocations, (q) => q.where('uid', '==', 'w1')))[0];
    await db.collection(COLL.allocations).doc(a1.id).update({ expiresAtMs: Date.now() - 1000 });
    await db.collection(ledger.PLACES).doc(a1.placeId).update({ expiresAtMs: Date.now() - 1000 });
    const { GET: maintenance } = await import('../../src/app/api/cron/events-maintenance/route');
    const out = await (await maintenance(new Request('http://localhost/cron'))).json();
    expect(out.results[0]).toMatchObject({ expired: 1, waitlistPromoted: 1, ledgerConsistent: true });
    expect((await db.collection(COLL.participants).doc(`${EV}_early`).get()).data().status).toBe('approved');
    expect((await db.collection(COLL.participants).doc(`${EV}_late`).get()).data().status).toBe('waitlisted');
    const live = (await all(COLL.allocations, (q) => q.where('eventId', '==', EV))).filter((a) => a.status === 'reserved' && a.expiresAtMs > Date.now());
    expect(live.map((a) => a.uid).sort()).toEqual(['early', 'w2']);
    expect((await counter()).reserved).toBe(2); // the cap (2 available) still holds
  });

  it('REASSIGNMENT: the generic tool refuses an event campaign; the event console moves owner + attribution, charge stays excluded', async () => {
    await participant('fay'); await participant('gus');
    await user('root', { superAdmin: true });
    const r = await createFor('fay');
    const res = await genericReassignRoute(req('POST', 'root', { propertyIds: [r.propertyId], targetUserId: 'gus' }));
    const body = await res.json();
    expect(body.refused).toEqual([{ propertyId: r.propertyId, reason: 'event-campaign' }]);
    expect(body.changed).toBe(0);
    expect((await db.collection('properties').doc(r.propertyId).get()).data().userId).toBe('fay');

    await reassignEventCampaign(db, { eventId: EV, propertyId: r.propertyId, toUid: 'gus', actorUid: 'root' });
    expect((await db.collection('properties').doc(r.propertyId).get()).data().userId).toBe('gus');
    expect((await db.collection(COLL.campaigns).doc(r.propertyId).get()).data().agentUid).toBe('gus');
    expect((await db.collection('propertyCharges').doc(r.propertyId).get()).data()).toMatchObject({ status: 'excluded', agentUserId: 'gus' });
    // To someone who isn't an approved participant: refused.
    await user('stranger');
    await expect(reassignEventCampaign(db, { eventId: EV, propertyId: r.propertyId, toUid: 'stranger', actorUid: 'root' })).rejects.toMatchObject({ reason: 'not-approved' });
  });

  it('EXPIRY: when full, an expired reservation is taken over inside the next reservation; the place is reused', async () => {
    await db.collection(COLL.events).doc(EV).set({ status: 'open', sponsorship: { availableNow: 1 } }); // only place 000 is open
    await participant('hal'); await participant('ivy');
    const a = await ledger.reserveAllocation(db, { eventId: EV, uid: 'hal', actorUid: 'hal' });
    await expect(ledger.reserveAllocation(db, { eventId: EV, uid: 'ivy', actorUid: 'ivy' })).rejects.toMatchObject({ reason: 'cap-reached' });
    const later = a.expiresAtMs + 1000;
    const b = await ledger.reserveAllocation(db, { eventId: EV, uid: 'ivy', actorUid: 'ivy', nowMs: later });
    expect(b.uid).toBe('ivy');
    expect((await db.collection(COLL.allocations).doc(a.id).get()).data().status).toBe('expired');
    expect(await counter()).toMatchObject({ reserved: 1 });
  });

  it('RULES: event closed, not approved, wrong country, terms not accepted are all refused and create nothing', async () => {
    await participant('jo'); await participant('kim', 'NZ'); await user('lee');
    await expect(createFor('jo', 1, { acceptTerms: false })).rejects.toMatchObject({ reason: 'terms' });
    await expect(createFor('lee')).rejects.toMatchObject({ reason: 'not-approved' });
    await expect(createFor('kim')).rejects.toMatchObject({ reason: 'country-mismatch' }); // NZ participant, AU address
    await db.collection(COLL.events).doc(EV).set({ status: 'paused' });
    await expect(ledger.reserveAllocation(db, { eventId: EV, uid: 'jo', actorUid: 'jo' })).rejects.toMatchObject({ reason: 'event-closed' });
    expect((await all('properties')).length).toBe(0);
    expect((await all('propertyCharges')).length).toBe(0);
  });

  it('APPLY: idempotent; an excluded office is refused; approval reserves a place, or waitlists when none are left', async () => {
    await user('max', { officeId: 'hphOffice' }); await user('ned'); await user('oli');
    const input = { country: 'AU', officeName: 'Harcourts Test', officeCity: 'Brisbane', mobile: '0412 345 678', acceptTerms: true, termsVersion: YOURDAY.termsVersion };
    await db.collection(COLL.events).doc(EV).set({ status: 'open', eligibility: { excludeOfficeIds: ['hphOffice'] }, sponsorship: { availableNow: 1 } });
    await expect(applyToEvent(db, { eventId: EV, uid: 'max', input })).rejects.toMatchObject({ reason: 'office-not-eligible' });
    const first = await applyToEvent(db, { eventId: EV, uid: 'ned', input });
    const again = await applyToEvent(db, { eventId: EV, uid: 'ned', input });
    expect(first.created).toBe(true); expect(again.created).toBe(false);
    expect(first.participant.status).toBe('applied');
    const d1 = await decideParticipant(db, { eventId: EV, uid: 'ned', action: 'approve', actorUid: 'root' });
    expect(d1.allocation?.uid).toBe('ned');
    await applyToEvent(db, { eventId: EV, uid: 'oli', input });
    const d2 = await decideParticipant(db, { eventId: EV, uid: 'oli', action: 'approve', actorUid: 'root' });
    expect(d2.allocation).toBeNull();
    expect((await db.collection(COLL.participants).doc(`${EV}_oli`).get()).data().status).toBe('waitlisted');
  });

  it('LEADERSHIP: grant decides the countries; AU-only cannot see NZ; the payload carries no addresses, ids or amounts', async () => {
    await participant('uidzq7', 'AU'); await participant('quin', 'NZ');
    const r1 = await createFor('uidzq7');
    await db.collection('offers').add({ propertyId: r1.propertyId, type: 'opinion', offerAmount: 1490000, buyerName: 'Secret Buyer', buyerEmail: 'buyer@secret.test', createdAt: new Date(), serious: false });
    await user('lead-au'); await user('nobody');
    await db.collection(COLL.grants).doc(`${EV}_lead-au`).set({ eventId: EV, uid: 'lead-au', countries: ['AU'], status: 'active', namedAgentReporting: false });
    expect((await leadershipRoute(req('GET', 'nobody'), ctx())).status).toBe(403);
    const nz = await leadershipRoute(new Request('http://localhost/x?country=NZ', { headers: { 'x-test-uid': 'lead-au' } }), ctx());
    expect(nz.status).toBe(403);
    const res = await leadershipRoute(new Request('http://localhost/x?country=ALL', { headers: { 'x-test-uid': 'lead-au' } }), ctx());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.scope).toMatchObject({ allowed: ['AU'], selected: 'AU', canCombine: false });
    expect(body.overview).toMatchObject({ campaignsCreated: 1, priceOpinions: 1 });
    const text = JSON.stringify(body);
    for (const secret of [r1.propertyId, 'Test Street', 'Secret Buyer', 'buyer@secret.test', '1490000', 'uidzq7']) expect(text).not.toContain(secret);
  });

  it('LEADING YOUR DAY AGENTS: named under the accepted terms, within the leader’s countries only; earlier choices and privacy settings respected', async () => {
    // AU: one on the current terms; one under earlier terms who did NOT opt in; one who switched the leaderboard off on
    // their account. NZ: one on the current terms.
    await participant('lbau1', 'AU');
    await participant('lbau2', 'AU', { termsVersion: 'yourday-2027-draft-1', leadershipNameConsent: false });
    await participant('lbau3', 'AU');
    await db.collection('users').doc('lbau3').update({ showLeaderboard: false });
    await participant('lbnz1', 'NZ');
    const nzInput = { address: 'Ponsonby, Auckland, New Zealand', formattedAddress: '9 Example Street, Ponsonby, Auckland 1011, New Zealand', streetNumber: '9', streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011', country: 'NZ', price: '1250000', bedrooms: 3, bathrooms: 2, carSpaces: 1, propertyType: 1, imageUrls: ['https://premarketvideos.b-cdn.net/a.jpg'], title: 'NZ' };
    const made = { lbau1: await createFor('lbau1', 11), lbau2: await createFor('lbau2', 12), lbau3: await createFor('lbau3', 13), lbnz1: await createSponsoredCampaign(db, { eventId: EV, ownerUid: 'lbnz1', requestId: rid(), input: nzInput, acceptTerms: true }) };
    for (const [uid, r] of Object.entries(made)) {
      await db.collection('offers').add({ propertyId: r.propertyId, type: 'opinion', offerAmount: 987654, buyerName: `Buyer of ${uid}`, buyerEmail: `${uid}-buyer@secret.test`, createdAt: new Date(), serious: false });
    }
    const before = (await db.collection('users').doc('lbau2').get()).data();
    await user('lead-au2'); await user('lead-all'); await user('lead-off');
    await db.collection(COLL.grants).doc(`${EV}_lead-au2`).set({ eventId: EV, uid: 'lead-au2', countries: ['AU'], status: 'active' });
    await db.collection(COLL.grants).doc(`${EV}_lead-all`).set({ eventId: EV, uid: 'lead-all', countries: ['AU', 'NZ'], status: 'active' });
    await db.collection(COLL.grants).doc(`${EV}_lead-off`).set({ eventId: EV, uid: 'lead-off', countries: ['AU', 'NZ'], status: 'active', namedAgentReporting: false });
    const view = async (uid, country) => (await leadershipRoute(new Request(`http://localhost/x?country=${country}`, { headers: { 'x-test-uid': uid } }), ctx())).json();

    const au = await view('lead-au2', 'ALL');
    expect(au.topAgents.map((a) => a.name)).toEqual(['lbau1 Agent']);
    expect(Object.keys(au.topAgents[0]).sort()).toEqual(['avatarUrl', 'campaigns', 'country', 'name', 'office', 'priceOpinions', 'rank', 'registrations', 'views']);
    expect(au.topAgents[0]).toMatchObject({ rank: 1, country: 'AU', campaigns: 1, priceOpinions: 1, office: 'Harcourts lbau1' });
    expect(au.overview.priceOpinions).toBe(3); // everyone is counted in the totals, named or not

    const all = await view('lead-all', 'ALL');
    expect(all.topAgents.map((a) => a.name).sort()).toEqual(['lbau1 Agent', 'lbnz1 Agent']);
    const nzOnly = await view('lead-all', 'NZ');
    expect(nzOnly.topAgents.map((a) => a.name)).toEqual(['lbnz1 Agent']);
    expect((await view('lead-off', 'ALL')).topAgents).toEqual([]);

    // No buyer, opinion amount, vendor, address or id anywhere in any payload.
    const text = JSON.stringify([au, all, nzOnly]);
    for (const secret of ['Buyer of', 'secret.test', '987654', 'Test Street', 'Example Street', made.lbau1.propertyId, '"lbau1"', '"uid"']) expect(text).not.toContain(secret);
    // The earlier record's choice is untouched.
    expect((await db.collection('users').doc('lbau2').get()).data()).toEqual(before);
    expect((await db.collection(COLL.participants).doc(`${EV}_lbau2`).get()).data().leadershipNameConsent).toBe(false);
  });

  describe.skipIf(!AUTH_HOST)('prepared onboarding (Auth emulator)', () => {
    beforeEach(async () => { await clearAuth(); });
    afterAll(async () => { await clearAuth(); });

    it('ROSTER → ACTIVATION: new accounts prepared without a password; existing agents never duplicated or reset; places reserved only on activation', async () => {
      await user('root', { superAdmin: true });
      // An existing Premarket agent (with their own password) and a buyer-only account.
      const existing = await getAuth().createUser({ email: 'existing.agent@example.test', password: 'their-own-pass-1' });
      await user(existing.uid, { email: 'existing.agent@example.test', firstName: 'Existing', lastName: 'Agent', phone: '+61400000999', avatar: 'https://cdn.example/existing.jpg' });
      const buyer = await getAuth().createUser({ email: 'buyer.only@example.test', password: 'buyer-pass-123' });
      await db.collection('users').doc(buyer.uid).set({ firstName: 'Buyer', email: 'buyer.only@example.test', roles: ['buyer'] });
      const existingUserBefore = (await db.collection('users').doc(existing.uid).get()).data();
      const existingAuthBefore = await getAuth().getUser(existing.uid);

      const rows = [
        { line: 2, firstName: 'Ava', lastName: 'Roster', email: 'ava.roster@example.test', officeName: 'Harcourts Demo Brisbane', officeCity: 'Brisbane', country: 'AU', mobile: '+61400000101', entitlement: 2 },
        { line: 3, firstName: 'Existing', lastName: 'Agent', email: 'EXISTING.AGENT@example.test', officeName: 'Harcourts Demo Sydney', officeCity: 'Sydney', country: 'AU' },
        { line: 4, firstName: 'Buyer', lastName: 'Only', email: 'buyer.only@example.test', officeName: 'Harcourts Demo', country: 'AU' },
        { line: 5, firstName: 'Ava', lastName: 'Again', email: 'ava.roster@example.test', officeName: 'Harcourts Demo Brisbane', country: 'AU' },
        { line: 6, firstName: 'Mia', lastName: 'Roster', email: 'mia.roster@example.test', officeName: 'Harcourts Demo Auckland', country: 'NZ' },
      ];
      const post = (body, uid = 'root') => rosterRoute(req('POST', uid, body), ctx());
      // Only a superadmin can import.
      await user('agent-x');
      expect((await post({ action: 'preview', rows }, 'agent-x')).status).toBe(403);

      // Preview changes nothing.
      const preview = await (await post({ action: 'preview', rows })).json();
      expect(preview.results.map((r) => r.outcome)).toEqual(['new-account', 'existing-agent', 'error', 'error', 'new-account']);
      expect(preview.summary).toMatchObject({ total: 5, newAccounts: 2, existingAgents: 1, errors: 2 });
      expect(await all(COLL.participants)).toHaveLength(0);
      await expect(getAuth().getUserByEmail('ava.roster@example.test')).rejects.toMatchObject({ code: 'auth/user-not-found' });

      const imported = await (await post({ action: 'import', rows })).json();
      expect(imported.summary).toMatchObject({ newAccounts: 2, existingAgents: 1, errors: 2 });
      const [ava, ex, , , mia] = imported.results;
      expect(ava.activationUrl).toMatch(/\/yourday\/activate\?t=[A-Za-z0-9_-]{40,}$/);
      expect(ex.uid).toBe(existing.uid); // the same account, never a second one
      expect((await getAuth().listUsers()).users.filter((u) => u.email === 'existing.agent@example.test')).toHaveLength(1);
      // The prepared account: an agent profile with no password yet; nothing reserved.
      const avaAuth = await getAuth().getUser(ava.uid);
      expect(avaAuth.passwordHash).toBeUndefined();
      expect((await db.collection('users').doc(ava.uid).get()).data()).toMatchObject({ agent: true, accountStatus: 'invited', firstName: 'Ava', email: 'ava.roster@example.test' });
      expect((await db.collection(COLL.participants).doc(`${EV}_${ava.uid}`).get()).data()).toMatchObject({ status: 'invited', country: 'AU', entitlement: 2, verification: { method: 'roster' } });
      expect(await counter()).toMatchObject({ reserved: 0, redeemed: 0 });
      // Tokens are stored hashed only.
      expect(JSON.stringify(await all(COLL.invitations))).not.toContain(tokenOf(ava.activationUrl));
      // The existing agent's profile and sign-in are untouched.
      expect((await db.collection('users').doc(existing.uid).get()).data()).toEqual(existingUserBefore);
      expect((await getAuth().getUser(existing.uid)).passwordHash).toBe(existingAuthBefore.passwordHash);
      // An invited agent can't be approved (or waitlisted) by an admin: they activate themselves.
      await expect(decideParticipant(db, { eventId: EV, uid: ava.uid, action: 'approve', actorUid: 'root' })).rejects.toMatchObject({ reason: 'not-activated' });

      // Opening the link changes nothing (link scanners).
      const inspect = async (url) => invitationRoute(req('POST', null, { token: tokenOf(url) }), ctx());
      const info = await (await inspect(ava.activationUrl)).json();
      expect(info).toMatchObject({ firstName: 'Ava', officeName: 'Harcourts Demo Brisbane', country: 'AU', needsPassword: true, existingAccount: false, activated: false, hasPhoto: false });
      expect(info.emailHint).toBe('a••••••@example.test');
      expect(JSON.stringify(info)).not.toContain('ava.roster@');
      expect((await invitationRoute(req('POST', null, { token: 'not-a-real-token' }), ctx())).status).toBe(404);

      // 1. Set a password: a fresh Firebase reset code, completed exactly as the browser SDK does.
      const pw = await (await invitationRoute(req('POST', null, { token: tokenOf(ava.activationUrl), intent: 'password' }), ctx())).json();
      expect(pw.oobCode).toBeTruthy();
      expect(await oobCodes()).toEqual(expect.arrayContaining([expect.objectContaining({ email: 'ava.roster@example.test', requestType: 'PASSWORD_RESET', oobCode: pw.oobCode })]));
      await getAuth().updateUser(ava.uid, { password: 'ava-new-pass-1' }); // what the browser's confirmPasswordReset does
      // An existing agent's link never issues a reset code.
      const exInfo = await (await inspect(ex.activationUrl)).json();
      expect(exInfo).toMatchObject({ needsPassword: false, existingAccount: true, hasPhoto: true });
      expect(await (await invitationRoute(req('POST', null, { token: tokenOf(ex.activationUrl), intent: 'password' }), ctx())).json()).toEqual({ alreadyActive: true });
      expect((await oobCodes()).filter((c) => c.email === 'existing.agent@example.test')).toHaveLength(0);

      // 2. (Photo is optional.) 3. Accept the terms → approved, a place reserved through the ordinary ledger.
      const activate = (uid, body) => activateRoute(req('POST', uid, body), ctx());
      expect((await activate(ava.uid, { acceptTerms: true, termsVersion: 'yourday-2027-draft-1', token: tokenOf(ava.activationUrl) })).status).toBe(400);
      const act = await (await activate(ava.uid, { acceptTerms: true, termsVersion: YOURDAY.termsVersion, token: tokenOf(ava.activationUrl) })).json();
      expect(act).toMatchObject({ activated: true, participant: { status: 'approved', termsVersion: YOURDAY.termsVersion, leadershipReporting: true, prepared: true } });
      expect(act.allocation?.uid).toBe(ava.uid);
      expect((await db.collection('users').doc(ava.uid).get()).data().accountStatus).toBe('active');
      expect(await counter()).toMatchObject({ reserved: 1 });
      // Again: nothing more happens.
      expect((await (await activate(ava.uid, { acceptTerms: true, termsVersion: YOURDAY.termsVersion })).json()).activated).toBe(false);
      expect(await counter()).toMatchObject({ reserved: 1 });
      // Entitlement 2 (from the roster): a second place is allowed, a third is not.
      await ledger.reserveAllocation(db, { eventId: EV, uid: ava.uid, actorUid: ava.uid });
      await expect(ledger.reserveAllocation(db, { eventId: EV, uid: ava.uid, actorUid: ava.uid })).rejects.toMatchObject({ reason: 'limit-reached' });

      // The existing agent activates by signing in with their own password (never reset), no token needed.
      expect((await (await activate(existing.uid, { acceptTerms: true, termsVersion: YOURDAY.termsVersion })).json()).participant.status).toBe('approved');
      expect((await db.collection('users').doc(existing.uid).get()).data()).toEqual(existingUserBefore);
      const exAuthAfter = await getAuth().getUser(existing.uid);
      expect(exAuthAfter.passwordHash).toBe(existingAuthBefore.passwordHash);
      expect(exAuthAfter.tokensValidAfterTime).toBe(existingAuthBefore.tokensValidAfterTime); // no sessions revoked

      // Someone without an invitation can't activate; a removed agent's link stops working.
      expect((await activate('agent-x', { acceptTerms: true, termsVersion: YOURDAY.termsVersion })).status).toBe(404);
      await decideParticipant(db, { eventId: EV, uid: mia.uid, action: 'remove', actorUid: 'root' });
      expect((await inspect(mia.activationUrl)).status).toBe(410);

      // Re-importing the same roster: nobody is duplicated or changed; activated agents keep their status.
      const again = await (await post({ action: 'import', rows: rows.slice(0, 2) })).json();
      expect(again.results.map((r) => r.outcome)).toEqual(['already-participating', 'already-participating']);
      expect((await db.collection(COLL.participants).doc(`${EV}_${ava.uid}`).get()).data().status).toBe('approved');

      // A new link replaces the old one.
      const fresh = await (await post({ action: 'import', rows: [{ firstName: 'Zed', lastName: 'Roster', email: 'zed.roster@example.test', officeName: 'Harcourts Demo', country: 'AU' }] })).json();
      const zed = fresh.results[0];
      const re = await (await post({ action: 'reissue', uid: zed.uid })).json();
      expect([404, 410]).toContain((await inspect(zed.activationUrl)).status); // the replaced link no longer works
      expect((await inspect(re.activationUrl)).status).toBe(200);
      // Audit trail.
      const actions = (await all(COLL.audit)).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['roster.imported', 'participant.invited', 'participant.activated']));
    }, 60000);

    it('PASSWORD RECOVERY: the same answer whether or not an account exists; a branded link only to a real account; throttled; nothing sent', async () => {
      const saved = { s: process.env.PREMARKET_STAGING, o: process.env.YOURDAY_PUBLIC_ORIGIN, a: process.env.EMAIL_ALLOWLIST };
      process.env.PREMARKET_STAGING = '1'; // isolated staging: emails go to the outbox, never to anyone
      process.env.YOURDAY_PUBLIC_ORIGIN = 'http://localhost:3410';
      delete process.env.EMAIL_ALLOWLIST;
      try {
        const known = await getAuth().createUser({ email: 'known.agent@example.test', password: 'known-pass-123' });
        await user(known.uid, { email: 'known.agent@example.test', firstName: 'Known' });
        const passwordHashBefore = (await getAuth().getUser(known.uid)).passwordHash;
        const ask = async (email, ip = '203.0.113.7') => recoveryRoute(new Request('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ email }) }), ctx());
        const a = await ask('known.agent@example.test');
        const b = await ask('nobody.here@example.test');
        expect([a.status, b.status]).toEqual([200, 200]);
        expect(await a.json()).toEqual({ ok: true });
        expect(await b.json()).toEqual({ ok: true });
        expect((await ask('not-an-email')).status).toBe(400);
        // The work runs after the response: wait for it to settle (until the count stops changing).
        const outbox = async (want) => {
          let last = -1; let rows = [];
          for (let i = 0; i < 40; i += 1) {
            await new Promise((r) => setTimeout(r, 150));
            rows = await all('stagingEmailOutbox');
            if (rows.length === want && rows.length === last) break;
            last = rows.length;
          }
          return rows;
        };
        let mail = await outbox(1);
        expect(mail).toHaveLength(1);
        expect(JSON.stringify(mail[0].to)).toContain('known.agent@example.test');
        expect(mail[0]).toMatchObject({ subject: 'Reset your Your Day password', suppressed: true });
        const link = mail[0].html.match(/href="(http:\/\/localhost:3410\/yourday\/reset-password\?oobCode=[^"&]+)/)[1];
        // The link carries a genuine Firebase reset code for that account (completed by the branded reset page).
        const oobCode = new URL(link.replace(/&amp;/g, '&')).searchParams.get('oobCode');
        expect(await oobCodes()).toEqual(expect.arrayContaining([expect.objectContaining({ email: 'known.agent@example.test', requestType: 'PASSWORD_RESET', oobCode })]));
        // Nothing for an email with no account, and the password itself is unchanged until the agent chooses a new one.
        expect((await oobCodes()).filter((c) => c.email === 'nobody.here@example.test')).toHaveLength(0);
        expect((await getAuth().getUser(known.uid)).passwordHash).toBe(passwordHashBefore);
        // At most 3 an hour for one email.
        for (let i = 0; i < 4; i += 1) await ask('known.agent@example.test');
        mail = await outbox(3);
        expect(mail).toHaveLength(3);
      } finally {
        if (saved.s === undefined) delete process.env.PREMARKET_STAGING; else process.env.PREMARKET_STAGING = saved.s;
        if (saved.o === undefined) delete process.env.YOURDAY_PUBLIC_ORIGIN; else process.env.YOURDAY_PUBLIC_ORIGIN = saved.o;
        if (saved.a !== undefined) process.env.EMAIL_ALLOWLIST = saved.a;
      }
    }, 30000);
  });

  it('FLAG: with EVENTS_ENABLED unset every event route is a 404', async () => {
    process.env.EVENTS_ENABLED = '';
    try {
      expect((await publicRoute(req('GET'), ctx())).status).toBe(404);
      expect((await reserveRoute(req('POST', 'anyone'), ctx())).status).toBe(404);
      expect((await campaignRoute(req('POST', 'anyone', {}), ctx())).status).toBe(404);
      expect((await rosterRoute(req('POST', 'anyone', { action: 'preview', rows: [] }), ctx())).status).toBe(404);
      expect((await invitationRoute(req('POST', null, { token: 'x' }), ctx())).status).toBe(404);
      expect((await activateRoute(req('POST', 'anyone', {}), ctx())).status).toBe(404);
      expect((await recoveryRoute(req('POST', null, { email: 'a@b.co' }), ctx())).status).toBe(404);
    } finally { process.env.EVENTS_ENABLED = '1'; }
  });
});
