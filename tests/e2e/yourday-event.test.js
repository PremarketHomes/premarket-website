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
const { YOURDAY_ID: EV } = await import('../../src/app/utils/events/yourday');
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
    declaredOffice: { name: `Harcourts ${uid}`, city: 'City' }, leadershipNameConsent: false, appliedAtMs: Date.now(), history: [], ...extra,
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
    expect(charge).toMatchObject({ status: 'excluded', sponsorship: { eventId: EV, valueAmount: 200, valueCurrency: 'AUD', payableAmount: 0 }, adjustment: { by: 'sponsorship' } });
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

  it('NZ: a New Zealand agent’s sponsored campaign is an NZ / NZD campaign; the sponsorship stays A$200 value, $0 payable, never an NZD charge', async () => {
    await participant('kiwi', 'NZ');
    const nzInput = { address: 'Ponsonby, Auckland, New Zealand', formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011', country: 'NZ', price: '1250000', bedrooms: 3, bathrooms: 2, carSpaces: 1, propertyType: 1, imageUrls: ['https://premarketvideos.b-cdn.net/a.jpg'], title: 'NZ campaign' };
    const r = await createSponsoredCampaign(db, { eventId: EV, ownerUid: 'kiwi', requestId: rid(), input: nzInput, acceptTerms: true });
    expect((await db.collection('properties').doc(r.propertyId).get()).data()).toMatchObject({ country: 'NZ', currency: 'NZD', city: 'Auckland', state: 'Auckland' });
    expect((await db.collection(COLL.campaigns).doc(r.propertyId).get()).data()).toMatchObject({ country: 'NZ', currency: 'NZD', sponsorshipValue: { amount: 200, currency: 'AUD' } });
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
    const input = { country: 'AU', officeName: 'Harcourts Test', officeCity: 'Brisbane', mobile: '0412 345 678', acceptTerms: true, termsVersion: 'yourday-2027-draft-1' };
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

  it('FLAG: with EVENTS_ENABLED unset every event route is a 404', async () => {
    process.env.EVENTS_ENABLED = '';
    try {
      expect((await publicRoute(req('GET'), ctx())).status).toBe(404);
      expect((await reserveRoute(req('POST', 'anyone'), ctx())).status).toBe(404);
      expect((await campaignRoute(req('POST', 'anyone', {}), ctx())).status).toBe(404);
    } finally { process.env.EVENTS_ENABLED = '1'; }
  });
});
