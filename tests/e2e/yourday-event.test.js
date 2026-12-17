/**
 * Your Day 2027 sponsorship: END-TO-END against the local Firestore EMULATOR (real transactions, real contention).
 * Runs the real event services, route handlers, importer and billing code. Only the signed-in user (verifyAuth /
 * verifyAdmin) is faked. Refuses to run unless FIRESTORE_EMULATOR_HOST points at localhost, so it can never touch a
 * real project.
 *
 * The managed model: agents submit property links; Premarket reviews, reserves one place per property and creates the
 * campaign. Registration and activation never take a place; there is no per-agent limit unless an admin sets one.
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
const subs = await import('../../src/app/api/services/events/eventSubmissions');
const { reassignEventCampaign } = await import('../../src/app/api/services/events/eventCampaignService');
const { applyToEvent, decideParticipant, getMyEventView } = await import('../../src/app/api/services/events/eventParticipants');
const { updateCoaching } = await import('../../src/app/api/services/events/eventCoaching');
const { recordPropertyCharge, reconcileMissingCharges } = await import('../../src/app/api/services/billingService');
const { createInvoiceRunFromPendingCharges } = await import('../../src/app/api/services/invoiceRunService');
const { assertNoSponsoredProperties, SponsoredChargeError } = await import('../../src/app/api/services/events/sponsorshipGuard');
const { checkRetroPromotion } = await import('../../src/app/api/services/retroPromotion');
const { POST: reserveRoute } = await import('../../src/app/api/events/[eventId]/reserve/route');
const { POST: campaignRoute } = await import('../../src/app/api/events/[eventId]/campaigns/route');
const { POST: submitRoute } = await import('../../src/app/api/events/[eventId]/submissions/route');
const { POST: agentSubRoute } = await import('../../src/app/api/events/[eventId]/submissions/[submissionId]/route');
const { GET: adminSubsList } = await import('../../src/app/api/admin/events/[eventId]/submissions/route');
const { POST: adminSubRoute } = await import('../../src/app/api/admin/events/[eventId]/submissions/[submissionId]/route');
const { GET: emailPreviewRoute } = await import('../../src/app/api/admin/events/[eventId]/submissions/[submissionId]/email-preview/route');
const { GET: officesRoute } = await import('../../src/app/api/admin/events/[eventId]/offices/route');
const { GET: coachingAdminRoute } = await import('../../src/app/api/admin/events/[eventId]/coaching/route');
const { GET: qrRoute } = await import('../../src/app/api/events/[eventId]/qr/[slug]/route');
const { GET: meRoute } = await import('../../src/app/api/events/[eventId]/me/route');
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

const FIXTURE = (id, cc = 'au') => `https://listings.yourday-demo.invalid/${cc}/${id}`;
const otherUrl = (key) => `https://agency.example.com/listing/${key}`;
const PHOTO = 'https://premarketvideos.b-cdn.net/a.jpg';
/** A completed review (what the admin confirms in the console). */
const REVIEW = (n, country = 'AU') => ({
  address: country === 'NZ'
    ? { formatted: `${n} Example Street, Ponsonby, Auckland 1011, New Zealand`, unitNumber: '', streetNumber: String(n), streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011' }
    : { formatted: `${n} Test Street, Paddington NSW 2021, Australia`, unitNumber: '', streetNumber: String(n), streetName: 'Test Street', suburb: 'Paddington', city: '', state: 'NSW', postcode: '2021' },
  country, location: null, propertyType: 'House', propertyTypeCode: 1, bedrooms: 3, bathrooms: 2, carSpaces: 1, landSize: null, floorArea: null,
  headline: `Campaign ${n}`, description: 'A family home.', listingStatus: 'on-market',
  photos: [{ url: PHOTO, order: 0, include: true, kind: 'photo', origin: 'uploaded' }],
  priceBasis: { amount: 1500000, source: 'agent-written', note: '', rulesReviewed: true }, opinionRange: { min: 1125000, max: 1875000 },
  auction: null, auctionConfirmed: true, contentRightsConfirmed: true, contentRightsNote: 'Agent confirmed rights', editedAtMs: Date.now(), editedBy: 'root',
});
const req = (method, uid, body, url = 'http://localhost/x') => new Request(url, { method, headers: { 'content-type': 'application/json', ...(uid ? { 'x-test-uid': uid } : {}) }, body: body ? JSON.stringify(body) : undefined });
const ctx = (params = {}) => ({ params: Promise.resolve({ eventId: EV, ...params }) });
const all = async (c, f = (q) => q) => (await f(db.collection(c)).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const subDoc = async (sid) => (await db.collection(COLL.submissions).doc(sid).get()).data();
/** Place pool as it stands (reserved = live reservations). */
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
  await user('root', { superAdmin: true });
}
/** A submission made by Premarket for `uid`, with its review completed (the import path is tested separately). */
async function submitFor(uid, n = 1, { country = 'AU', review = true, key = `${uid}-${n}` } = {}) {
  const res = await subs.createSubmission(db, { eventId: EV, uid, url: otherUrl(key), submittedBy: { uid: 'root', role: 'superAdmin' } });
  if (review) await db.collection(COLL.submissions).doc(res.id).update({ status: 'review', review: REVIEW(n, country), 'import.status': 'manual' });
  return res.id;
}
/** Submit, review and approve: the whole managed pipeline. */
async function readyFor(uid, n = 1, country = 'AU') {
  const submissionId = await submitFor(uid, n, { country });
  const r = await subs.approveSubmission(db, { eventId: EV, submissionId, actorUid: 'root' });
  return { submissionId, propertyId: r.campaign.propertyId, allocationId: `${EV}_sub_${submissionId}`, ...r };
}
const adminAct = (sid, body) => adminSubRoute(req('POST', 'root', body), ctx({ submissionId: sid }));
/** Run `fn` as isolated staging (emails go to the outbox; links on a staging origin; fixture photos). */
async function asStaging(fn) {
  const saved = { s: process.env.PREMARKET_STAGING, v: process.env.VERCEL_PROJECT_PRODUCTION_URL, a: process.env.EMAIL_ALLOWLIST };
  process.env.PREMARKET_STAGING = '1';
  process.env.VERCEL_PROJECT_PRODUCTION_URL = 'yd-e2e-staging.vercel.app';
  delete process.env.EMAIL_ALLOWLIST;
  try { return await fn(); } finally {
    if (saved.s === undefined) delete process.env.PREMARKET_STAGING; else process.env.PREMARKET_STAGING = saved.s;
    if (saved.v === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL; else process.env.VERCEL_PROJECT_PRODUCTION_URL = saved.v;
    if (saved.a !== undefined) process.env.EMAIL_ALLOWLIST = saved.a;
  }
}
/** Wait for after-response work to settle (until the count stops changing). */
async function settled(collection, want) {
  let last = -1; let rows = [];
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 150));
    rows = await all(collection);
    if (rows.length === want && rows.length === last) break;
    last = rows.length;
  }
  return rows;
}

describe.skipIf(!ON)('Your Day 2027 sponsorship (Firestore emulator)', () => {
  beforeAll(() => { process.env.EVENTS_ENABLED = '1'; });
  beforeEach(async () => { await clear(); await openEvent(); clearEventSnapshot(); });
  // The CAP test pushes ~180 transactions through the emulator at once. Leave it empty and give it a moment to settle,
  // so the next test file (e.g. hph-promo's 6-at-once RETRIES test) doesn't start while it is still catching up.
  afterAll(async () => { await clear(); await new Promise((r) => setTimeout(r, 5000)); }, 20000);

  it('CAP: 150 property submissions (50 agents × 3 each) reserved at once get exactly 100 places; 50 are waitlisted; no per-agent limit', async () => {
    const uids = Array.from({ length: 50 }, (_, i) => `cap${String(i).padStart(2, '0')}`);
    await Promise.all(uids.map((u, i) => participant(u, i % 3 === 0 ? 'NZ' : 'AU')));
    const sids = [];
    for (const u of uids) for (let n = 1; n <= 3; n += 1) sids.push(await submitFor(u, n, { review: false }));
    const results = await Promise.allSettled(sids.map((sid) => adminAct(sid, { action: 'reserve' })));
    const bodies = await Promise.all(results.map(async (r) => (r.status === 'fulfilled' ? { status: r.value.status, ...(await r.value.json()) } : { status: 'rejected', error: String(r.reason) })));
    const reserved = bodies.filter((b) => b.status === 200 && b.waitlisted === false).length;
    const waitlisted = bodies.filter((b) => b.status === 200 && b.waitlisted === true).length;
    expect({ reserved, waitlisted, other: 150 - reserved - waitlisted }).toEqual({ reserved: 100, waitlisted: 50, other: 0 });
    const c = await counter();
    expect(c.places).toBe(100); // the pool never grows
    expect(c.reserved).toBe(100);
    const allocs = await all(COLL.allocations, (q) => q.where('status', '==', 'reserved'));
    expect(allocs.length).toBe(100);
    expect(new Set(allocs.map((a) => a.submissionId)).size).toBe(100); // one place per property
    expect(new Set(allocs.map((a) => a.placeId)).size).toBe(100);
    const perAgent = allocs.reduce((m, a) => m.set(a.uid, (m.get(a.uid) || 0) + 1), new Map());
    expect(Math.max(...perAgent.values())).toBeGreaterThan(1); // agents hold several places: no per-agent limit
    expect((await all(COLL.submissions, (q) => q.where('status', '==', 'waitlisted'))).length).toBe(50);
    expect((c.byCountry.AU || 0) + (c.byCountry.NZ || 0)).toBe(100);
    expect(await ledger.reconcileLedger(db, EV)).toMatchObject({ consistent: true, places: 100, reserved: 100 });
    // The public counter: 100 allocated, 0 remaining.
    const pub = await (await publicRoute(req('GET'), ctx())).json();
    expect(pub.event.availability).toMatchObject({ cap: 100, reserved: 100, redeemed: 0, remaining: 0 });
    // A second wave of 30 more submissions: still nobody beyond 100 (they are waitlisted).
    const more = [];
    for (let i = 0; i < 30; i += 1) more.push(await submitFor(uids[i % 50], 10 + i, { review: false }));
    const late = await Promise.all(more.map(async (sid) => (await adminAct(sid, { action: 'reserve' })).json()));
    expect(late.every((b) => b.waitlisted === true)).toBe(true);
    expect((await counter()).reserved).toBe(100);
  }, 300000);

  it('ONE PLACE PER PROPERTY: 10 simultaneous reservations of one submission give exactly one place', async () => {
    await participant('solo');
    const sid = await submitFor('solo');
    const rs = await Promise.allSettled(Array.from({ length: 10 }, () => ledger.reserveForSubmission(db, { eventId: EV, submissionId: sid, actorUid: 'root' })));
    expect(rs.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(new Set(rs.map((r) => r.value.id))).toEqual(new Set([`${EV}_sub_${sid}`]));
    expect((await counter()).reserved).toBe(1);
  }, 60000);

  it('OPTIONAL LIMIT: with a per-agent limit of 2, four simultaneous reservations for one agent give exactly 2', async () => {
    await openEvent({ sponsorship: { perAgentLimit: 2 } });
    await participant('lim');
    const sids = [];
    for (let n = 1; n <= 4; n += 1) sids.push(await submitFor('lim', n, { review: false }));
    const rs = await Promise.allSettled(sids.map((sid) => ledger.reserveForSubmission(db, { eventId: EV, submissionId: sid, actorUid: 'root' })));
    expect(rs.filter((r) => r.status === 'fulfilled').length).toBe(2);
    expect(rs.filter((r) => r.status === 'rejected').every((r) => r.reason.reason === 'limit-reached')).toBe(true);
    expect((await counter()).reserved).toBe(2);
  }, 60000);

  it('SUBMIT: an agent pastes a listing link; it is imported (fixture), never published, nothing inferred; duplicates are caught', async () => {
    await asStaging(async () => {
      await participant('sam'); await participant('tia');
      const post = (uid, body) => submitRoute(req('POST', uid, body), ctx());
      // Checks before anything is recorded.
      expect((await post('sam', { url: FIXTURE('yd-demo-1001') })).status).toBe(400); // must confirm authorisation
      expect((await post('sam', { url: 'http://insecure.example.com/listing/1', confirmAuthorised: true })).status).toBe(400);
      await user('nobody');
      expect((await post('nobody', { url: FIXTURE('yd-demo-1001'), confirmAuthorised: true })).status).toBe(403);
      await participant('inv', 'AU', { status: 'invited' });
      const notYet = await post('inv', { url: FIXTURE('yd-demo-1001'), confirmAuthorised: true });
      expect([notYet.status, (await notYet.json()).reason]).toEqual([403, 'not-activated']);

      const res = await post('sam', { url: `${FIXTURE('yd-demo-1001')}?utm_source=crm`, confirmAuthorised: true });
      expect(res.status).toBe(201);
      const { submission } = await res.json();
      expect(['awaiting_approval', 'under_review']).toContain(submission.agentStatus.key);
      expect(submission.campaign).toBeNull();
      const stored = await subDoc(submission.id);
      expect(stored.import).toMatchObject({ status: 'done', attempts: 1 });
      expect(stored.import.durationMs).toBeGreaterThanOrEqual(0);
      expect(stored.review.priceBasis).toBeNull(); // never inferred, even though the listing shows an auction / price text
      expect(stored.review.contentRightsConfirmed).toBe(false);
      expect(stored.review.photos.length).toBeGreaterThan(0);
      expect(stored.review.photos.every((p) => p.origin === 'staging-fixture' && p.url.startsWith('https://yd-e2e-staging.vercel.app/'))).toBe(true);
      expect(stored.review.address.formatted).toMatch(/Wattlebird/);
      expect((await all('properties')).length).toBe(0); // nothing published
      expect(await counter()).toMatchObject({ reserved: 0, redeemed: 0 }); // submitting uses no place

      // The same agent again: the same submission. Another agent: recorded as a duplicate, told nothing about who.
      const again = await post('sam', { url: FIXTURE('yd-demo-1001'), confirmAuthorised: true });
      expect([again.status, (await again.json()).submission.id]).toEqual([200, submission.id]);
      const dup = await (await post('tia', { url: FIXTURE('yd-demo-1001'), confirmAuthorised: true })).json();
      expect(dup.submission).toMatchObject({ status: 'duplicate', agentStatus: { key: 'duplicate' } });
      expect(JSON.stringify(dup)).not.toContain('sam');
      expect((await subDoc(dup.submission.id)).import.status).toBe('skipped'); // never imported
      const dupAgain = await (await post('tia', { url: FIXTURE('yd-demo-1001'), confirmAuthorised: true })).json();
      expect(dupAgain.submission.id).toBe(dup.submission.id); // pasting it again doesn't add another record

      // A removed listing and a site we don't import from both fall back to Premarket preparing it.
      const gone = await (await post('sam', { url: FIXTURE('yd-demo-1404'), confirmAuthorised: true })).json();
      expect((await subDoc(gone.submission.id)).import.status).toBe('manual');
      const other = await (await post('sam', { url: otherUrl('sam-1'), confirmAuthorised: true })).json();
      expect((await subDoc(other.submission.id)).import).toMatchObject({ status: 'manual', error: { code: 'unsupported-url' } });

      // Agents can't see or act on someone else's submission.
      expect((await agentSubRoute(req('POST', 'tia', { action: 'withdraw' }), ctx({ submissionId: submission.id }))).status).toBe(404);
      // The agent's own view lists all of theirs, newest first.
      const me = await (await meRoute(req('GET', 'sam'), ctx())).json();
      expect(me.submissions.map((s) => s.id)).toEqual(expect.arrayContaining([submission.id, gone.submission.id, other.submission.id]));
    });
  }, 60000);

  it('PIPELINE: review → approve creates the campaign, excluded A$199/$0 record, attribution, redemption, links, QR and the captured email, once', async () => {
    await asStaging(async () => {
      await participant('ava');
      // Event emails go only to the address on the agent's sign-in account.
      if (AUTH_HOST) { await clearAuth(); await getAuth().createUser({ uid: 'ava', email: 'ava@example.test' }); }
      await db.collection(COLL.events).doc(EV).set({ notifications: { campaignActivated: true, infoRequested: true } }, { merge: true });
      const { submission } = await (await submitRoute(req('POST', 'ava', { url: FIXTURE('yd-demo-1001'), confirmAuthorised: true }), ctx())).json();
      const sid = submission.id;
      // Approving an unfinished review is refused with the list of what's missing; nothing is created.
      const early = await adminAct(sid, { action: 'approve' });
      const earlyBody = await early.json();
      expect([early.status, earlyBody.reason]).toEqual([409, 'review-incomplete']);
      expect(earlyBody.blockers.join(' ')).toMatch(/price basis/i);
      expect(earlyBody.blockers.join(' ')).toMatch(/reuse/i);
      expect(await counter()).toMatchObject({ reserved: 0, redeemed: 0 });
      // Ask the agent for something; they reply from their workspace.
      expect((await adminAct(sid, { action: 'request-info', message: 'Please confirm the auction venue.' })).status).toBe(200);
      expect((await subDoc(sid)).status).toBe('needs_info');
      const replied = await (await agentSubRoute(req('POST', 'ava', { action: 'reply', message: 'On site.' }), ctx({ submissionId: sid }))).json();
      expect(replied.submission).toMatchObject({ status: 'review', reply: { message: 'On site.' } });
      // The reviewer confirms the price basis, the auction and the content rights.
      const reviewStartedAt = new Date(Date.now() - 95 * 1000).toISOString();
      const cur = (await subDoc(sid)).review;
      const saved = await (await adminAct(sid, { action: 'save', review: {
        priceBasis: { amount: '1,650,000', source: 'agent-written', note: 'Agent’s written estimate', rulesReviewed: true },
        auctionConfirmed: true, contentRightsConfirmed: true, photos: cur.photos.slice().reverse(),
      } })).json();
      expect(saved.submission.review.opinionRange).toEqual({ min: 1240000, max: 2060000 }); // ±25%, on the slider's steps
      expect(saved.submission.canApprove).toBe(true);
      const preview = await (await emailPreviewRoute(req('GET', 'root'), ctx({ submissionId: sid }))).json();
      expect(preview.subject).toMatch(/campaign is ready/);
      expect(preview.placeholderLinks).toBe(true);

      const ok = await (await adminAct(sid, { action: 'approve', reviewStartedAt })).json();
      expect(ok.submission).toMatchObject({ status: 'ready', agentStatus: { key: 'ready' } });
      const pid = ok.campaign.propertyId;
      expect(ok.campaign.links.email).toMatch(/^https:\/\/yd-e2e-staging\.vercel\.app\/prop\d{10}e$/);
      expect(ok.campaign.links.sms).toMatch(/s$/);
      if (AUTH_HOST) expect(ok.email.outcome).toBe('captured');
      const prop = (await db.collection('properties').doc(pid).get()).data();
      expect(prop).toMatchObject({ userId: 'ava', active: true, visibility: true, price: '1650000', listingStatus: 'on-market', addressSource: 'listing-import' });
      expect(prop.imageUrls[0]).toBe(cur.photos.slice().reverse().find((p) => p.include).url); // the reviewer's photo order
      expect(prop).not.toHaveProperty('eventId'); // attribution is never on the owner-editable document
      const charge = (await db.collection('propertyCharges').doc(pid).get()).data();
      expect(charge).toMatchObject({
        status: 'excluded', pricePerListing: 199, totalInc: 199, adjustment: { by: 'sponsorship' },
        sponsorship: { eventId: EV, allocationId: `${EV}_sub_${sid}`, campaignId: pid, submissionId: sid, agentUid: 'ava', officeKey: expect.any(String), country: 'AU', valueAmount: 199, valueCurrency: 'AUD', payableAmount: 0 },
      });
      expect((await db.collection('settings').doc('invoicing').get()).data().pricePerListing).toBe(200); // live price untouched
      expect((await db.collection(COLL.campaigns).doc(pid).get()).data()).toMatchObject({ eventId: EV, agentUid: 'ava', submissionId: sid, creationPath: 'event-submission', sponsored: true, country: 'AU', currency: 'AUD' });
      expect((await db.collection(COLL.allocations).doc(`${EV}_sub_${sid}`).get()).data()).toMatchObject({ status: 'redeemed', propertyId: pid, submissionId: sid });
      expect(await counter()).toMatchObject({ reserved: 0, redeemed: 1 });
      expect((await subDoc(sid)).reviewDurationMs).toBeGreaterThanOrEqual(95000);
      // The campaign-ready email was captured (never sent): links, QR, CRM wording, support.
      const mail = await settled('stagingEmailOutbox', 2);
      expect(mail).toHaveLength(2); // the information request + campaign ready
      const ready = mail.find((m) => /campaign is ready/.test(m.subject));
      expect(ready).toMatchObject({ suppressed: true });
      expect(JSON.stringify(ready.to)).toContain('ava@example.test');
      expect(ready.html).toContain(ok.campaign.links.email);
      expect(ready.html).toContain(ok.campaign.links.sms);
      expect(ready.html).toContain('/api/events/yourday-2027/qr/prop');
      expect(ready.html).toMatch(/Reply STOP to opt out/);
      expect(ready.html).toContain('knockknock@premarket.homes');
      // Approving again changes nothing and sends nothing more.
      const again = await (await adminAct(sid, { action: 'approve' })).json();
      expect(again.campaign.propertyId).toBe(pid);
      expect((await all('properties')).length).toBe(1);
      expect((await settled('stagingEmailOutbox', 2))).toHaveLength(2);
      // The QR code is a PNG for exactly that link.
      const n = ok.campaign.links.buyer.match(/prop(\d{10})/)[1];
      const qr = await qrRoute(req('GET'), ctx({ slug: `prop${n}e` }));
      expect([qr.status, qr.headers.get('content-type')]).toEqual([200, 'image/png']);
      expect((await qrRoute(req('GET'), ctx({ slug: 'javascript:alert(1)' }))).status).toBe(404);
      // The agent's dashboard: the campaign with its links; the submission shows "Campaign ready".
      const me = await getMyEventView(db, { eventId: EV, uid: 'ava' });
      expect(me.submissions[0]).toMatchObject({ id: sid, status: 'ready', campaign: { propertyId: pid, links: ok.campaign.links } });
      expect(me.campaigns[0]).toMatchObject({ propertyId: pid, submissionId: sid, links: ok.campaign.links });
      // The charge sweep never turns it into a pending charge.
      expect(await recordPropertyCharge({ id: pid, ...prop })).toMatchObject({ created: false });
      await reconcileMissingCharges();
      expect((await all('propertyCharges', (q) => q.where('status', '==', 'pending'))).length).toBe(0);
      // Leadership-facing office view: the event as one office.
      const offices = await (await officesRoute(req('GET', 'root'), ctx())).json();
      expect(offices.totals).toMatchObject({ agents: 1, submissions: 1, campaigns: 1 });
    });
  }, 60000);

  it('IDEMPOTENT: the same approval sent 5 times at once creates one campaign, one record and uses one place', async () => {
    await participant('ben');
    const sid = await submitFor('ben', 7);
    const rs = await Promise.allSettled(Array.from({ length: 5 }, () => subs.approveSubmission(db, { eventId: EV, submissionId: sid, actorUid: 'root' })));
    const ok = rs.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    expect(ok.length).toBeGreaterThan(0);
    expect(new Set(ok.map((x) => x.campaign.propertyId)).size).toBe(1);
    expect((await all('properties')).length).toBe(1);
    expect((await all('propertyCharges')).length).toBe(1);
    expect(await counter()).toMatchObject({ redeemed: 1, reserved: 0 });
  }, 60000);

  it('NZ: a New Zealand property is an NZ / NZD campaign; the sponsorship stays A$199 value, $0 payable, never an NZD charge', async () => {
    await participant('kiwi', 'NZ');
    const r = await readyFor('kiwi', 12, 'NZ');
    expect((await db.collection('properties').doc(r.propertyId).get()).data()).toMatchObject({ country: 'NZ', currency: 'NZD', city: 'Auckland' });
    expect((await db.collection(COLL.campaigns).doc(r.propertyId).get()).data()).toMatchObject({ country: 'NZ', currency: 'NZD', sponsorshipValue: { amount: 199, currency: 'AUD' } });
    const charge = (await db.collection('propertyCharges').doc(r.propertyId).get()).data();
    expect(charge).toMatchObject({ status: 'excluded', sponsorship: { valueCurrency: 'AUD', payableAmount: 0, country: 'NZ' } });
    expect(JSON.stringify(charge)).not.toContain('NZD');
    // An Australian property for an NZ participant is blocked at review.
    await participant('kiwi2', 'NZ');
    const sid = await submitFor('kiwi2', 3, { country: 'AU' });
    await expect(subs.approveSubmission(db, { eventId: EV, submissionId: sid, actorUid: 'root' })).rejects.toMatchObject({ reason: 'review-incomplete' });
    expect(await counter()).toMatchObject({ redeemed: 1, reserved: 0 });
  });

  it('DELETION: deleting a sponsored campaign does not give the place back', async () => {
    await participant('dee');
    const r = await readyFor('dee');
    await db.collection('properties').doc(r.propertyId).delete();
    expect(await counter()).toMatchObject({ redeemed: 1, reserved: 0 });
    await reconcileMissingCharges();
    expect((await db.collection('propertyCharges').doc(r.propertyId).get()).data().status).toBe('excluded');
    // The submission can't be withdrawn or reused for a second campaign.
    expect((await agentSubRoute(req('POST', 'dee', { action: 'withdraw' }), ctx({ submissionId: r.submissionId }))).status).toBe(409);
  });

  it('DEFENCE IN DEPTH: even if the charge record were lost or tampered with, nothing bills a sponsored campaign', async () => {
    await participant('eve');
    const r = await readyFor('eve');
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

  it('NZ NOT INVOICED (only where New Zealand campaigns are on): excluded for review, never pending or in a run; in production the country field changes nothing; Australian billing unchanged', async () => {
    await user('kiri'); await user('aussie'); await user('sneaky');
    for (const k of ['kiri', 'aussie', 'sneaky']) await db.collection('billingContacts').doc(`agent:${k}`).set({ billingEntityKey: `agent:${k}`, status: 'confirmed', name: k, email: `${k}@example.test` });
    const nz = { userId: 'kiri', formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', country: 'NZ', currency: 'NZD', createdAt: new Date() };
    const au = { userId: 'aussie', formattedAddress: '1 Test Street, Paddington NSW 2021, Australia', createdAt: new Date() };
    // An Australian campaign whose owner set country 'NZ' on their own property (owner-writable under the live rules).
    const tampered = { userId: 'sneaky', formattedAddress: '3 Test Street, Paddington NSW 2021, Australia', country: 'NZ', createdAt: new Date() };
    await db.collection('properties').doc('p_au_plain').set(au);
    await db.collection('properties').doc('p_au_tampered').set(tampered);

    // PRODUCTION (New Zealand campaigns off): the country field never avoids billing.
    delete process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED;
    expect(await recordPropertyCharge({ id: 'p_au_tampered', ...tampered })).toMatchObject({ created: true });
    expect(await recordPropertyCharge({ id: 'p_au_plain', ...au })).toMatchObject({ created: true });
    expect((await db.collection('propertyCharges').doc('p_au_tampered').get()).data()).toMatchObject({ status: 'pending', totalInc: 200, adjustment: null });
    expect((await db.collection('propertyCharges').doc('p_au_tampered').get()).data().countryHold).toBeUndefined();
    await expect(assertNoSponsoredProperties(db, ['p_au_tampered', 'p_au_plain'])).resolves.toBeUndefined();

    // STAGING (New Zealand campaigns on): the usual billing paths (record-charge and the hourly sweep) hold it.
    process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED = '1';
    try {
      await db.collection('properties').doc('p_nz_plain').set(nz);
      expect(await recordPropertyCharge({ id: 'p_nz_plain', ...nz })).toMatchObject({ created: true });
      await reconcileMissingCharges();
      const nzCharge = (await db.collection('propertyCharges').doc('p_nz_plain').get()).data();
      expect(nzCharge).toMatchObject({ status: 'excluded', countryHold: { country: 'NZ', reviewRequired: true }, adjustment: { by: 'country' } });
      // The run leaves it out; the Xero guard refuses it (its own record says so).
      await createInvoiceRunFromPendingCharges({ createdBy: 'test' });
      const lines = JSON.stringify(await all('invoiceRunItems'));
      expect(lines).not.toContain('p_nz_plain');
      expect(lines).toContain('p_au_plain');
      expect(lines).toContain('p_au_tampered');
      await expect(assertNoSponsoredProperties(db, ['p_nz_plain'])).rejects.toBeInstanceOf(SponsoredChargeError);
    } finally {
      delete process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED;
    }
    // Both Australian charges went into the run as usual (queued); the NZ one stayed excluded.
    for (const id of ['p_au_plain', 'p_au_tampered']) expect((await db.collection('propertyCharges').doc(id).get()).data()).toMatchObject({ status: 'queued', totalInc: 200 });
    expect((await db.collection('propertyCharges').doc('p_nz_plain').get()).data().status).toBe('excluded');
  });

  it('WAITLIST: when the pool is full properties wait; a lapsed place goes to the earliest waitlisted property; the lapsed one returns to review', async () => {
    await openEvent({ sponsorship: { availableNow: 2 } });
    await participant('w1'); await participant('w2');
    const s1 = await submitFor('w1'); const s2 = await submitFor('w2');
    for (const sid of [s1, s2]) expect((await subs.reserveSubmission(db, { eventId: EV, submissionId: sid, actorUid: 'root' })).waitlisted).toBe(false);
    const late = await submitFor('w2', 2);
    const early = await submitFor('w1', 2);
    // Waitlisted in this order: `early` first.
    await subs.reserveSubmission(db, { eventId: EV, submissionId: early, actorUid: 'root', nowMs: Date.now() - 5000 });
    await subs.reserveSubmission(db, { eventId: EV, submissionId: late, actorUid: 'root' });
    expect([(await subDoc(early)).status, (await subDoc(late)).status]).toEqual(['waitlisted', 'waitlisted']);
    expect(await subs.promoteWaitlistedSubmissions(db, { eventId: EV })).toEqual([]); // nothing free yet
    // s1's reservation lapses: the hourly job releases it (s1 back to review) and offers it to `early` only.
    const a1 = (await db.collection(COLL.allocations).doc(`${EV}_sub_${s1}`).get()).data();
    await db.collection(COLL.allocations).doc(`${EV}_sub_${s1}`).update({ expiresAtMs: Date.now() - 1000 });
    await db.collection(ledger.PLACES).doc(a1.placeId).update({ expiresAtMs: Date.now() - 1000 });
    const { GET: maintenance } = await import('../../src/app/api/cron/events-maintenance/route');
    const out = await (await maintenance(new Request('http://localhost/cron'))).json();
    expect(out.results[0]).toMatchObject({ expired: 1, waitlistPromoted: 1, ledgerConsistent: true });
    expect((await subDoc(early)).status).toBe('reserved');
    expect((await subDoc(late)).status).toBe('waitlisted');
    expect((await subDoc(s1)).status).toBe('review');
    expect((await counter()).reserved).toBe(2); // the cap (2 available) still holds
  });

  it('EXPIRY: when full, a lapsed reservation is taken over inside the next reservation; the lapsed property returns to review', async () => {
    await db.collection(COLL.events).doc(EV).set({ status: 'open', sponsorship: { availableNow: 1 } }); // only place 000 is open
    await participant('hal'); await participant('ivy');
    const sa = await submitFor('hal'); const sb = await submitFor('ivy');
    const a = await ledger.reserveForSubmission(db, { eventId: EV, submissionId: sa, actorUid: 'root' });
    await expect(ledger.reserveForSubmission(db, { eventId: EV, submissionId: sb, actorUid: 'root' })).rejects.toMatchObject({ reason: 'cap-reached' });
    const later = a.expiresAtMs + 1000;
    const b = await ledger.reserveForSubmission(db, { eventId: EV, submissionId: sb, actorUid: 'root', nowMs: later });
    expect(b).toMatchObject({ uid: 'ivy', submissionId: sb });
    expect((await db.collection(COLL.allocations).doc(a.id).get()).data().status).toBe('expired');
    expect((await subDoc(sa)).status).toBe('review');
    expect((await subDoc(sb)).status).toBe('reserved');
  });

  it('CLOSE: withdraw, reject and duplicate release a held place in the same step; a reopened listing can’t be held twice', async () => {
    await participant('jon'); await participant('kay');
    const s1 = await submitFor('jon', 1); const s2 = await submitFor('jon', 2);
    await subs.reserveSubmission(db, { eventId: EV, submissionId: s1, actorUid: 'root' });
    await subs.reserveSubmission(db, { eventId: EV, submissionId: s2, actorUid: 'root' });
    expect((await counter()).reserved).toBe(2);
    const w = await (await agentSubRoute(req('POST', 'jon', { action: 'withdraw' }), ctx({ submissionId: s1 }))).json();
    expect(w.submission).toMatchObject({ status: 'withdrawn', canWithdraw: false });
    expect((await adminAct(s2, { action: 'reject', reason: 'Not a Your Day property' })).status).toBe(200);
    expect((await counter()).reserved).toBe(0);
    expect(await ledger.reconcileLedger(db, EV)).toMatchObject({ consistent: true });
    // Reopen: back to review. A second submission of the same listing while one is open is a duplicate.
    expect((await adminAct(s1, { action: 'reopen' })).status).toBe(200);
    const dup = await subs.createSubmission(db, { eventId: EV, uid: 'kay', url: otherUrl('jon-1'), submittedBy: { uid: 'root', role: 'superAdmin' } });
    expect(dup.submission.status).toBe('duplicate');
    // Assign: a held place moves with the property to another agent in the same country.
    await subs.reserveSubmission(db, { eventId: EV, submissionId: s1, actorUid: 'root' });
    expect((await adminAct(s1, { action: 'assign', uid: 'kay' })).status).toBe(200);
    expect((await db.collection(COLL.allocations).doc(`${EV}_sub_${s1}`).get()).data()).toMatchObject({ uid: 'kay', status: 'reserved' });
    expect((await subDoc(s1)).uid).toBe('kay');
    expect(await ledger.reconcileLedger(db, EV)).toMatchObject({ consistent: true, reserved: 1 });
  });

  it('REASSIGNMENT: the generic tool refuses an event campaign; the event console moves owner + attribution + submission, charge stays excluded', async () => {
    await participant('fay'); await participant('gus');
    const r = await readyFor('fay');
    const res = await genericReassignRoute(req('POST', 'root', { propertyIds: [r.propertyId], targetUserId: 'gus' }));
    const body = await res.json();
    expect(body.refused).toEqual([{ propertyId: r.propertyId, reason: 'event-campaign' }]);
    expect(body.changed).toBe(0);
    await reassignEventCampaign(db, { eventId: EV, propertyId: r.propertyId, toUid: 'gus', actorUid: 'root' });
    expect((await db.collection('properties').doc(r.propertyId).get()).data().userId).toBe('gus');
    expect((await db.collection(COLL.campaigns).doc(r.propertyId).get()).data().agentUid).toBe('gus');
    expect((await subDoc(r.submissionId)).uid).toBe('gus');
    expect((await db.collection('propertyCharges').doc(r.propertyId).get()).data()).toMatchObject({ status: 'excluded', agentUserId: 'gus' });
    await user('stranger');
    await expect(reassignEventCampaign(db, { eventId: EV, propertyId: r.propertyId, toUid: 'stranger', actorUid: 'root' })).rejects.toMatchObject({ reason: 'not-approved' });
  });

  it('RULES: event paused, not approved, retired self-service routes: all refused, nothing created', async () => {
    await participant('jo');
    const sid = await submitFor('jo');
    // Agents can no longer reserve or build Your Day campaigns themselves.
    expect((await reserveRoute(req('POST', 'jo'), ctx())).status).toBe(410);
    expect((await campaignRoute(req('POST', 'jo', {}), ctx())).status).toBe(410);
    // Only a superadmin can work the queue.
    expect((await adminSubRoute(req('POST', 'jo', { action: 'approve' }), ctx({ submissionId: sid }))).status).toBe(403);
    expect((await adminSubsList(req('GET', 'jo'), ctx())).status).toBe(403);
    await db.collection(COLL.events).doc(EV).set({ status: 'paused' }, { merge: true });
    await expect(subs.approveSubmission(db, { eventId: EV, submissionId: sid, actorUid: 'root' })).rejects.toMatchObject({ reason: 'event-closed' });
    expect((await submitRoute(req('POST', 'jo', { url: otherUrl('x'), confirmAuthorised: true }), ctx())).status).toBe(409);
    expect((await all('properties')).length).toBe(0);
    expect((await all('propertyCharges')).length).toBe(0);
    expect(await counter()).toMatchObject({ reserved: 0, redeemed: 0 });
  });

  it('APPLY: idempotent; an excluded office is refused; registration and approval never take a place, even when the pool is full', async () => {
    await user('max', { officeId: 'hphOffice' }); await user('ned'); await user('oli');
    const input = { country: 'AU', officeName: 'Harcourts Test', officeCity: 'Brisbane', mobile: '0412 345 678', acceptTerms: true, termsVersion: YOURDAY.termsVersion };
    await db.collection(COLL.events).doc(EV).set({ status: 'open', eligibility: { excludeOfficeIds: ['hphOffice'] }, sponsorship: { availableNow: 1 } });
    await expect(applyToEvent(db, { eventId: EV, uid: 'max', input })).rejects.toMatchObject({ reason: 'office-not-eligible' });
    const first = await applyToEvent(db, { eventId: EV, uid: 'ned', input });
    const again = await applyToEvent(db, { eventId: EV, uid: 'ned', input });
    expect(first.created).toBe(true); expect(again.created).toBe(false);
    const d1 = await decideParticipant(db, { eventId: EV, uid: 'ned', action: 'approve', actorUid: 'root' });
    expect(d1.allocation).toBeNull();
    expect(await counter()).toMatchObject({ reserved: 0, redeemed: 0 });
    // Fill the only place with a property, then register and approve another agent: they are approved, not waitlisted.
    const sid = await submitFor('ned');
    await subs.reserveSubmission(db, { eventId: EV, submissionId: sid, actorUid: 'root' });
    await applyToEvent(db, { eventId: EV, uid: 'oli', input });
    await decideParticipant(db, { eventId: EV, uid: 'oli', action: 'approve', actorUid: 'root' });
    expect((await db.collection(COLL.participants).doc(`${EV}_oli`).get()).data().status).toBe('approved');
    expect((await counter()).reserved).toBe(1);
  });

  it('COACHING: validated links; the public page gets the next session’s time only; participants get the join link', async () => {
    await participant('cia'); await user('outsider');
    await expect(updateCoaching(db, { eventId: EV, actorUid: 'root', body: { action: 'upsert', webinar: { title: 'Weekly coaching', startsAt: new Date(Date.now() + 864e5).toISOString(), timeZone: 'Australia/Brisbane', joinUrl: 'http://insecure.example.com/j' } } })).rejects.toMatchObject({ reason: 'invalid-webinar' });
    await expect(updateCoaching(db, { eventId: EV, actorUid: 'root', body: { action: 'upsert', webinar: { title: 'Weekly coaching', startsAt: new Date(Date.now() + 864e5).toISOString(), timeZone: 'Mars/Olympus' } } })).rejects.toMatchObject({ reason: 'invalid-webinar' });
    const startsAt = new Date(Date.now() + 2 * 864e5).toISOString();
    await updateCoaching(db, { eventId: EV, actorUid: 'root', body: { action: 'upsert', webinar: { title: 'Database activation', description: 'SMS and email', startsAt, durationMinutes: 45, timeZone: 'Australia/Brisbane', joinUrl: 'https://meet.example.com/yd-weekly', recordingUrl: null, resources: [{ title: 'Checklist', url: 'https://example.com/c.pdf' }] } } });
    const pub = await (await publicRoute(req('GET'), ctx())).json();
    expect(pub.event.nextWebinar).toMatchObject({ title: 'Database activation', startsAt, timeZone: 'Australia/Brisbane' });
    expect(JSON.stringify(pub)).not.toContain('meet.example.com');
    const me = await (await meRoute(req('GET', 'cia'), ctx())).json();
    expect(me.coaching.next).toMatchObject({ title: 'Database activation', joinUrl: 'https://meet.example.com/yd-weekly', status: 'upcoming' });
    expect(me.support).toMatchObject({ email: 'knockknock@premarket.homes' });
    const out = await (await meRoute(req('GET', 'outsider'), ctx())).json();
    expect(out.coaching.next).toBeNull();
    const adminView = await (await coachingAdminRoute(req('GET', 'root'), ctx())).json();
    expect(adminView.webinars).toHaveLength(1);
    expect((await all(COLL.audit)).map((a) => a.action)).toContain('coaching.upsert');
  });

  it('LEADERSHIP: grant decides the countries; AU-only cannot see NZ; the payload carries no addresses, ids or amounts', async () => {
    await participant('uidzq7', 'AU'); await participant('quin', 'NZ');
    const r1 = await readyFor('uidzq7');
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
    for (const secret of [r1.propertyId, r1.submissionId, 'Test Street', 'Secret Buyer', 'buyer@secret.test', '1490000', 'uidzq7']) expect(text).not.toContain(secret);
  });

  it('LEADING YOUR DAY AGENTS: named under the accepted terms, within the leader’s countries only; earlier choices and privacy settings respected', async () => {
    await participant('lbau1', 'AU');
    await participant('lbau2', 'AU', { termsVersion: 'yourday-2027-draft-1', leadershipNameConsent: false });
    await participant('lbau3', 'AU');
    await db.collection('users').doc('lbau3').update({ showLeaderboard: false });
    await participant('lbnz1', 'NZ');
    const made = { lbau1: await readyFor('lbau1', 11), lbau2: await readyFor('lbau2', 12), lbau3: await readyFor('lbau3', 13), lbnz1: await readyFor('lbnz1', 9, 'NZ') };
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

    const both = await view('lead-all', 'ALL');
    expect(both.topAgents.map((a) => a.name).sort()).toEqual(['lbau1 Agent', 'lbnz1 Agent']);
    const nzOnly = await view('lead-all', 'NZ');
    expect(nzOnly.topAgents.map((a) => a.name)).toEqual(['lbnz1 Agent']);
    expect((await view('lead-off', 'ALL')).topAgents).toEqual([]);

    const text = JSON.stringify([au, both, nzOnly]);
    for (const secret of ['Buyer of', 'secret.test', '987654', 'Test Street', 'Example Street', made.lbau1.propertyId, '"lbau1"', '"uid"']) expect(text).not.toContain(secret);
    expect((await db.collection('users').doc('lbau2').get()).data()).toEqual(before);
    expect((await db.collection(COLL.participants).doc(`${EV}_lbau2`).get()).data().leadershipNameConsent).toBe(false);
  });

  describe.skipIf(!AUTH_HOST)('prepared onboarding (Auth emulator)', () => {
    beforeEach(async () => { await clearAuth(); });
    afterAll(async () => { await clearAuth(); });

    it('ROSTER → ACTIVATION: new accounts prepared without a password; existing agents never duplicated or reset; activation takes no place', async () => {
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
      await user('agent-x');
      expect((await post({ action: 'preview', rows }, 'agent-x')).status).toBe(403);

      const preview = await (await post({ action: 'preview', rows })).json();
      expect(preview.results.map((r) => r.outcome)).toEqual(['new-account', 'existing-agent', 'error', 'error', 'new-account']);
      expect(preview.summary).toMatchObject({ total: 5, newAccounts: 2, existingAgents: 1, errors: 2 });
      expect(await all(COLL.participants)).toHaveLength(0);
      await expect(getAuth().getUserByEmail('ava.roster@example.test')).rejects.toMatchObject({ code: 'auth/user-not-found' });

      const imported = await (await post({ action: 'import', rows })).json();
      expect(imported.summary).toMatchObject({ newAccounts: 2, existingAgents: 1, errors: 2 });
      const [ava, ex, , , mia] = imported.results;
      expect(ava.activationUrl).toMatch(/\/yourday\/activate\?t=[A-Za-z0-9_-]{40,}$/);
      expect(ex.uid).toBe(existing.uid);
      expect((await getAuth().listUsers()).users.filter((u) => u.email === 'existing.agent@example.test')).toHaveLength(1);
      const avaAuth = await getAuth().getUser(ava.uid);
      expect(avaAuth.passwordHash).toBeUndefined();
      expect((await db.collection('users').doc(ava.uid).get()).data()).toMatchObject({ agent: true, accountStatus: 'invited', firstName: 'Ava', email: 'ava.roster@example.test' });
      expect((await db.collection(COLL.participants).doc(`${EV}_${ava.uid}`).get()).data()).toMatchObject({ status: 'invited', country: 'AU', entitlement: 2, verification: { method: 'roster' } });
      expect(await counter()).toMatchObject({ reserved: 0, redeemed: 0 });
      expect(JSON.stringify(await all(COLL.invitations))).not.toContain(tokenOf(ava.activationUrl));
      expect((await db.collection('users').doc(existing.uid).get()).data()).toEqual(existingUserBefore);
      expect((await getAuth().getUser(existing.uid)).passwordHash).toBe(existingAuthBefore.passwordHash);
      await expect(decideParticipant(db, { eventId: EV, uid: ava.uid, action: 'approve', actorUid: 'root' })).rejects.toMatchObject({ reason: 'not-activated' });

      const inspect = async (url) => invitationRoute(req('POST', null, { token: tokenOf(url) }), ctx());
      const info = await (await inspect(ava.activationUrl)).json();
      expect(info).toMatchObject({ firstName: 'Ava', officeName: 'Harcourts Demo Brisbane', country: 'AU', needsPassword: true, existingAccount: false, activated: false, hasPhoto: false });
      expect(info.emailHint).toBe('a••••••@example.test');
      expect(JSON.stringify(info)).not.toContain('ava.roster@');
      expect((await invitationRoute(req('POST', null, { token: 'not-a-real-token' }), ctx())).status).toBe(404);

      const pw = await (await invitationRoute(req('POST', null, { token: tokenOf(ava.activationUrl), intent: 'password' }), ctx())).json();
      expect(pw.oobCode).toBeTruthy();
      expect(await oobCodes()).toEqual(expect.arrayContaining([expect.objectContaining({ email: 'ava.roster@example.test', requestType: 'PASSWORD_RESET', oobCode: pw.oobCode })]));
      await getAuth().updateUser(ava.uid, { password: 'ava-new-pass-1' });
      const exInfo = await (await inspect(ex.activationUrl)).json();
      expect(exInfo).toMatchObject({ needsPassword: false, existingAccount: true, hasPhoto: true });
      expect(await (await invitationRoute(req('POST', null, { token: tokenOf(ex.activationUrl), intent: 'password' }), ctx())).json()).toEqual({ alreadyActive: true });
      expect((await oobCodes()).filter((c) => c.email === 'existing.agent@example.test')).toHaveLength(0);

      // Accept the terms → approved. No place is taken (places belong to property submissions).
      const activate = (uid, body) => activateRoute(req('POST', uid, body), ctx());
      expect((await activate(ava.uid, { acceptTerms: true, termsVersion: 'yourday-2027-draft-1', token: tokenOf(ava.activationUrl) })).status).toBe(400);
      const act = await (await activate(ava.uid, { acceptTerms: true, termsVersion: YOURDAY.termsVersion, token: tokenOf(ava.activationUrl) })).json();
      expect(act).toMatchObject({ activated: true, allocation: null, participant: { status: 'approved', termsVersion: YOURDAY.termsVersion, leadershipReporting: true, prepared: true } });
      expect((await db.collection('users').doc(ava.uid).get()).data().accountStatus).toBe('active');
      expect(await counter()).toMatchObject({ reserved: 0, redeemed: 0 });
      expect((await (await activate(ava.uid, { acceptTerms: true, termsVersion: YOURDAY.termsVersion })).json()).activated).toBe(false);
      // Roster place limit 2: two of Ava's properties can hold a place at once, a third waits for one of them.
      const s = [await submitFor(ava.uid, 1, { review: false }), await submitFor(ava.uid, 2, { review: false }), await submitFor(ava.uid, 3, { review: false })];
      await ledger.reserveForSubmission(db, { eventId: EV, submissionId: s[0], actorUid: 'root' });
      await ledger.reserveForSubmission(db, { eventId: EV, submissionId: s[1], actorUid: 'root' });
      await expect(ledger.reserveForSubmission(db, { eventId: EV, submissionId: s[2], actorUid: 'root' })).rejects.toMatchObject({ reason: 'limit-reached' });

      expect((await (await activate(existing.uid, { acceptTerms: true, termsVersion: YOURDAY.termsVersion })).json()).participant.status).toBe('approved');
      expect((await db.collection('users').doc(existing.uid).get()).data()).toEqual(existingUserBefore);
      const exAuthAfter = await getAuth().getUser(existing.uid);
      expect(exAuthAfter.passwordHash).toBe(existingAuthBefore.passwordHash);
      expect(exAuthAfter.tokensValidAfterTime).toBe(existingAuthBefore.tokensValidAfterTime);

      expect((await activate('agent-x', { acceptTerms: true, termsVersion: YOURDAY.termsVersion })).status).toBe(404);
      await decideParticipant(db, { eventId: EV, uid: mia.uid, action: 'remove', actorUid: 'root' });
      expect((await inspect(mia.activationUrl)).status).toBe(410);

      const again = await (await post({ action: 'import', rows: rows.slice(0, 2) })).json();
      expect(again.results.map((r) => r.outcome)).toEqual(['already-participating', 'already-participating']);
      expect((await db.collection(COLL.participants).doc(`${EV}_${ava.uid}`).get()).data().status).toBe('approved');

      const fresh = await (await post({ action: 'import', rows: [{ firstName: 'Zed', lastName: 'Roster', email: 'zed.roster@example.test', officeName: 'Harcourts Demo', country: 'AU' }] })).json();
      const zed = fresh.results[0];
      const re = await (await post({ action: 'reissue', uid: zed.uid })).json();
      expect([404, 410]).toContain((await inspect(zed.activationUrl)).status);
      expect((await inspect(re.activationUrl)).status).toBe(200);
      const actions = (await all(COLL.audit)).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['roster.imported', 'participant.invited', 'participant.activated']));
    }, 60000);

    it('PASSWORD RECOVERY: the same answer whether or not an account exists; a branded link only to a real account; throttled; nothing sent', async () => {
      const saved = { s: process.env.PREMARKET_STAGING, o: process.env.YOURDAY_PUBLIC_ORIGIN, a: process.env.EMAIL_ALLOWLIST };
      process.env.PREMARKET_STAGING = '1';
      process.env.YOURDAY_PUBLIC_ORIGIN = 'http://localhost:3410';
      delete process.env.EMAIL_ALLOWLIST;
      try {
        const known = await getAuth().createUser({ email: 'known.agent@example.test', password: 'known-pass-123' });
        await participant(known.uid);
        await user(known.uid, { email: 'known.agent@example.test', firstName: 'Known' });
        // A real Premarket account that is not taking part in Your Day: the same answer, and nothing sent (the ordinary
        // Premarket reset is for them).
        const other = await getAuth().createUser({ email: 'other.agent@example.test', password: 'other-pass-123' });
        await user(other.uid, { email: 'other.agent@example.test', firstName: 'Other' });
        const passwordHashBefore = (await getAuth().getUser(known.uid)).passwordHash;
        const ask = async (email, ip = '203.0.113.7') => recoveryRoute(new Request('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ email }) }), ctx());
        const a = await ask('known.agent@example.test');
        const b = await ask('nobody.here@example.test');
        const c = await ask('other.agent@example.test', '203.0.113.8');
        expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
        expect(await a.json()).toEqual({ ok: true });
        expect(await b.json()).toEqual({ ok: true });
        expect(await c.json()).toEqual({ ok: true });
        expect((await oobCodes()).filter((x) => x.email === 'other.agent@example.test')).toHaveLength(0);
        expect((await ask('not-an-email')).status).toBe(400);
        let mail = await settled('stagingEmailOutbox', 1);
        expect(mail).toHaveLength(1);
        expect(JSON.stringify(mail[0].to)).toContain('known.agent@example.test');
        expect(mail[0]).toMatchObject({ subject: 'Reset your Your Day password', suppressed: true });
        const link = mail[0].html.match(/href="(http:\/\/localhost:3410\/yourday\/reset-password\?oobCode=[^"&]+)/)[1];
        const oobCode = new URL(link.replace(/&amp;/g, '&')).searchParams.get('oobCode');
        expect(await oobCodes()).toEqual(expect.arrayContaining([expect.objectContaining({ email: 'known.agent@example.test', requestType: 'PASSWORD_RESET', oobCode })]));
        expect((await oobCodes()).filter((c) => c.email === 'nobody.here@example.test')).toHaveLength(0);
        expect((await getAuth().getUser(known.uid)).passwordHash).toBe(passwordHashBefore);
        for (let i = 0; i < 4; i += 1) await ask('known.agent@example.test');
        mail = await settled('stagingEmailOutbox', 3);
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
      expect((await submitRoute(req('POST', 'anyone', {}), ctx())).status).toBe(404);
      expect((await meRoute(req('GET', 'anyone'), ctx())).status).toBe(404);
      expect((await adminSubsList(req('GET', 'root'), ctx())).status).toBe(404);
      expect((await adminSubRoute(req('POST', 'root', { action: 'approve' }), ctx({ submissionId: 'abcdefgh12' }))).status).toBe(404);
      expect((await officesRoute(req('GET', 'root'), ctx())).status).toBe(404);
      expect((await coachingAdminRoute(req('GET', 'root'), ctx())).status).toBe(404);
      expect((await qrRoute(req('GET'), ctx({ slug: 'prop1234567890' }))).status).toBe(404);
      expect((await rosterRoute(req('POST', 'anyone', { action: 'preview', rows: [] }), ctx())).status).toBe(404);
      expect((await invitationRoute(req('POST', null, { token: 'x' }), ctx())).status).toBe(404);
      expect((await activateRoute(req('POST', 'anyone', {}), ctx())).status).toBe(404);
      expect((await recoveryRoute(req('POST', null, { email: 'a@b.co' }), ctx())).status).toBe(404);
    } finally { process.env.EVENTS_ENABLED = '1'; }
  });
});
