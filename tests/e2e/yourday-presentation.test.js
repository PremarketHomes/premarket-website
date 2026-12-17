/**
 * Your Day 2027 private presentation phase, END-TO-END against the local Firestore + Auth EMULATORS: personal
 * presentation links, the page/route access decision, the separate public-launch confirmation, founder alerts (off,
 * private, on) and that nothing agent-facing or email-sending works while the event is private. Only the signed-in user
 * (verifyAuth / verifyAdmin) is faked. Refuses to run unless the emulators are on localhost.
 *
 *   npx firebase emulators:exec --only firestore,auth --project demo-premarket-e2e 'npx vitest run tests/e2e/yourday-presentation.test.js'
 */
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';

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
const { getAuth } = await import('firebase-admin/auth');
const { getApps } = await import('firebase-admin/app');
const { YOURDAY_ID: EV } = await import('../../src/app/utils/events/yourday');
const { COLL } = await import('../../src/app/api/services/events/eventStore');
const P = await import('../../src/app/api/services/events/eventPresentation');
const alerts = await import('../../src/app/api/services/events/eventFounderAlerts');
const { sendEventEmailOnce } = await import('../../src/app/api/services/events/eventEmails');
const { applyToEvent } = await import('../../src/app/api/services/events/eventParticipants');
const { updateEventSettings } = await import('../../src/app/api/services/events/eventAdmin');
const { PATCH: eventPatchRoute } = await import('../../src/app/api/admin/events/[eventId]/route');
const presentationRoute = await import('../../src/app/api/admin/events/[eventId]/presentation/route');
const notificationsRoute = await import('../../src/app/api/admin/events/[eventId]/notifications/route');
const { GET: accessRoute } = await import('../../src/app/yourday/access/[token]/route');
const { GET: publicRoute } = await import('../../src/app/api/events/[eventId]/public/route');
const { GET: meRoute } = await import('../../src/app/api/events/[eventId]/me/route');
const { POST: applyRoute } = await import('../../src/app/api/events/[eventId]/apply/route');
const { POST: submitRoute } = await import('../../src/app/api/events/[eventId]/submissions/route');
const { POST: rosterRoute } = await import('../../src/app/api/admin/events/[eventId]/roster/route');
const { POST: leadershipInviteRoute } = await import('../../src/app/api/admin/events/[eventId]/leadership/route');
const { POST: recoveryRoute } = await import('../../src/app/api/events/[eventId]/password-recovery/route');
const { GET: cronRoute } = await import('../../src/app/api/cron/events-maintenance/route');

const PROJECT = getApps()[0]?.options?.projectId || 'premarket-homes';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const req = (method, uid, body, url = 'http://localhost/x', headers = {}) => new Request(url, { method, headers: { 'content-type': 'application/json', ...(uid ? { 'x-test-uid': uid } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
const ctx = (params = {}) => ({ params: Promise.resolve({ eventId: EV, ...params }) });
const all = async (c, f = (q) => q) => (await f(db.collection(c)).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const setStatus = (status) => db.collection(COLL.events).doc(EV).set({ status }, { merge: true });
const cookieReq = (token, url = 'http://localhost/api/events/yourday-2027/public') => {
  const r = new Request(url, { headers: token ? { cookie: `${P.PRESENTATION_COOKIE}=${token}` } : {} });
  // Route handlers read cookies through NextRequest; give the plain Request the same accessor.
  r.cookies = { get: (n) => (token && n === P.PRESENTATION_COOKIE ? { value: token } : undefined) };
  return r;
};

async function clear() {
  const r = await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  if (!r.ok) throw new Error('could not clear emulator');
  if (AUTH_HOST) await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
}
async function superAdmin(uid, email) {
  await getAuth().createUser({ uid, email, password: 'founder-pass-123' }).catch(() => {});
  await db.collection('users').doc(uid).set({ superAdmin: true, email, firstName: uid === 'luke' ? 'Luke' : 'Phil', lastName: 'Founder' });
}
async function agent(uid) {
  await getAuth().createUser({ uid, email: `${uid}@harcourts.example`, password: 'agent-pass-123' }).catch(() => {});
  await db.collection('users').doc(uid).set({ email: `${uid}@harcourts.example`, firstName: 'Ava', lastName: 'Agent', role: 'agent' });
}
async function settledCount(collection, want) {
  let rows = [];
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 150));
    rows = await all(collection);
    if (rows.length >= want) break;
  }
  return rows;
}
async function asStaging(fn) {
  const saved = { s: process.env.PREMARKET_STAGING, a: process.env.EMAIL_ALLOWLIST };
  process.env.PREMARKET_STAGING = '1';
  delete process.env.EMAIL_ALLOWLIST;
  try { return await fn(); } finally {
    if (saved.s === undefined) delete process.env.PREMARKET_STAGING; else process.env.PREMARKET_STAGING = saved.s;
    if (saved.a !== undefined) process.env.EMAIL_ALLOWLIST = saved.a;
  }
}

describe.skipIf(!ON)('Your Day private presentation (Firestore + Auth emulators)', () => {
  beforeAll(() => { process.env.EVENTS_ENABLED = '1'; });
  beforeEach(async () => { await clear(); await superAdmin('luke', 'luke@premarket.example'); await superAdmin('phil', 'phil@premarket.example'); });
  afterAll(async () => { await clear(); });

  it('LINKS: created once (only a hash stored), open the event only while it is a presentation, revocable, expiring', async () => {
    await updateEventSettings(db, { eventId: EV, actorUid: 'luke', patch: { status: 'preview' } });
    const res = await presentationRoute.POST(req('POST', 'luke', { action: 'create', label: 'Harcourts leadership', organisation: 'Harcourts', days: 30 }), ctx());
    expect(res.status).toBe(201);
    const { url, link } = await res.json();
    const token = url.split('/access/')[1];
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(link).toMatchObject({ label: 'Harcourts leadership', status: 'active', openCount: 0 });
    // Only the hash is stored: no document contains the token.
    const docs = await all(P.PRESENTATION_COLL);
    expect(docs.map((d) => d.id)).toEqual([crypto.createHash('sha256').update(token).digest('hex')]);
    expect(JSON.stringify(docs)).not.toContain(token);
    // The list never shows a token or hash.
    const listed = await (await presentationRoute.GET(req('GET', 'luke'), ctx())).json();
    expect(JSON.stringify(listed)).not.toContain(token);
    expect(JSON.stringify(listed)).not.toContain(docs[0].id);
    // Not a super admin: refused.
    await db.collection('users').doc('ava').set({ role: 'agent' });
    expect((await presentationRoute.POST(req('POST', 'ava', { action: 'create', label: 'x' }), ctx())).status).toBe(403);

    // Without a link: the public route is a 404; with it: allowed (private).
    expect((await publicRoute(cookieReq(null), ctx())).status).toBe(404);
    expect((await publicRoute(cookieReq('A'.repeat(43)), ctx())).status).toBe(404);
    expect((await publicRoute(cookieReq(token), ctx())).status).toBe(200);
    // Opening the link: a 303 to /yourday with an httpOnly cookie; the open is recorded.
    const opened = await accessRoute(new Request(`https://premarket.example${url.replace(/^https?:\/\/[^/]+/, '')}`), { params: Promise.resolve({ token }) });
    expect(opened.status).toBe(303);
    expect(opened.headers.get('location')).toBe('https://premarket.example/yourday');
    const setCookie = opened.headers.get('set-cookie');
    expect(setCookie).toMatch(/yd_presentation=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(opened.headers.get('referrer-policy')).toBe('no-referrer');
    expect((await all(P.PRESENTATION_COLL))[0].openCount).toBe(1);
    // A wrong token: a neutral page, no cookie.
    const bad = await accessRoute(new Request('https://premarket.example/yourday/access/x'), { params: Promise.resolve({ token: 'B'.repeat(43) }) });
    expect(bad.status).toBe(404);
    expect(bad.headers.get('set-cookie')).toBeNull();

    // Hidden (draft): nobody, link holders included; the link itself opens nothing.
    await setStatus('draft');
    expect((await publicRoute(cookieReq(token), ctx())).status).toBe(404);
    expect((await accessRoute(new Request('https://premarket.example/a'), { params: Promise.resolve({ token }) })).status).toBe(404);
    await setStatus('preview');
    expect((await publicRoute(cookieReq(token), ctx())).status).toBe(200);

    // Revoked: stops at once (cookie or link).
    expect((await presentationRoute.POST(req('POST', 'luke', { action: 'revoke', linkId: link.linkId }), ctx())).status).toBe(200);
    expect((await publicRoute(cookieReq(token), ctx())).status).toBe(404);
    expect((await accessRoute(new Request('https://premarket.example/a'), { params: Promise.resolve({ token }) })).status).toBe(404);

    // Expired: no access.
    const { path } = await P.createPresentationLink(db, { eventId: EV, label: 'Short', days: 1, actorUid: 'luke' });
    const t2 = path.split('/access/')[1];
    expect(await P.findPresentationLink(db, EV, t2)).not.toBeNull();
    expect(await P.findPresentationLink(db, EV, t2, Date.now() + 2 * 864e5)).toBeNull();
    expect((await P.presentationAccess(db, { eventId: EV, status: 'preview', cookieToken: t2, nowMs: Date.now() + 2 * 864e5 })).allowed).toBe(false);
    // Bounds: 1 to 90 days, a name required.
    await expect(P.createPresentationLink(db, { eventId: EV, label: 'x', days: 91, actorUid: 'luke' })).rejects.toThrow(/1 to 90 days/);
    await expect(P.createPresentationLink(db, { eventId: EV, label: ' ', actorUid: 'luke' })).rejects.toThrow(/who the link is for/);
    // Public: everyone, no link needed. Archived: nobody.
    expect((await P.presentationAccess(db, { eventId: EV, status: 'open', cookieToken: null })).allowed).toBe(true);
    expect((await P.presentationAccess(db, { eventId: EV, status: 'archived', cookieToken: t2 })).allowed).toBe(false);
    const actions = (await all(COLL.audit)).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['presentation.link.create', 'presentation.link.revoke']));
  }, 60000);

  it('LAUNCH: leaving the presentation for a public status needs its own confirmation; nothing else can open the event', async () => {
    // A missing event document is 'draft'.
    await expect(updateEventSettings(db, { eventId: EV, actorUid: 'luke', patch: { status: 'open' } })).rejects.toMatchObject({ status: 409, reason: 'confirm-public-launch' });
    await updateEventSettings(db, { eventId: EV, actorUid: 'luke', patch: { status: 'preview' } });
    for (const status of ['open', 'paused', 'closed']) {
      const r = await eventPatchRoute(req('PATCH', 'luke', { status }), ctx());
      expect(r.status).toBe(409);
      expect((await r.json()).reason).toBe('confirm-public-launch');
    }
    // Other settings still save while private, and never change the status.
    expect((await eventPatchRoute(req('PATCH', 'luke', { sponsorship: { availableNow: 10 } }), ctx())).status).toBe(200);
    expect((await db.collection(COLL.events).doc(EV).get()).data().status).toBe('preview');
    // The 100 places exist (the pool never grows).
    expect((await all('sponsorshipPlaces', (q) => q.where('eventId', '==', EV))).length).toBe(100);
    // Not a super admin: refused even with the confirmation.
    await db.collection('users').doc('ava').set({ role: 'agent' });
    expect((await eventPatchRoute(req('PATCH', 'ava', { status: 'open', confirmPublicLaunch: true }), ctx())).status).toBe(403);
    // With it: opened, and audited as a public launch.
    const ok = await eventPatchRoute(req('PATCH', 'luke', { status: 'open', confirmPublicLaunch: true }), ctx());
    expect(ok.status).toBe(200);
    expect((await ok.json()).event.status).toBe('open');
    const launch = (await all(COLL.audit)).find((a) => a.detail?.publicLaunch);
    expect(launch.detail.publicLaunch).toEqual({ from: 'preview', to: 'open' });
    // Public → public needs nothing more.
    expect((await eventPatchRoute(req('PATCH', 'luke', { status: 'paused' }), ctx())).status).toBe(200);
    // Archived is not a way round it: archived → public needs the confirmation too.
    await setStatus('archived');
    for (const status of ['open', 'paused', 'closed']) {
      expect((await (await eventPatchRoute(req('PATCH', 'luke', { status }), ctx())).json()).reason).toBe('confirm-public-launch');
    }
    expect((await db.collection(COLL.events).doc(EV).get()).data().status).toBe('archived');
  }, 60000);

  it('PRIVATE: no agent registration, roster activation, leadership account, password email or event email; /me hides the event', async () => {
    await updateEventSettings(db, { eventId: EV, actorUid: 'luke', patch: { status: 'preview', notifications: { applicationReceived: true, activationInvitation: true, leadershipInvitation: true } } });
    await agent('ava');
    await asStaging(async () => {
      // Registration: refused while private.
      const ap = await applyRoute(req('POST', 'ava', { officeName: 'Harcourts Example', officeCity: 'Brisbane', country: 'AU', acceptTerms: true }), ctx());
      expect([403, 409]).toContain(ap.status);
      expect(await all(COLL.participants)).toHaveLength(0);
      // The agent's dashboard data: a 404; the sidebar entry: hidden.
      expect((await meRoute(req('GET', 'ava', null, 'http://localhost/api/events/yourday-2027/me'), ctx())).status).toBe(404);
      expect(await (await meRoute(req('GET', 'ava', null, 'http://localhost/api/events/yourday-2027/me?view=nav'), ctx())).json()).toEqual({ show: false });
      // A property submission: refused before anything is fetched.
      const sub = await submitRoute(req('POST', 'ava', { url: 'https://agency.example.com/listing/1', confirmAuthorised: true }), ctx());
      expect(sub.status).toBeGreaterThanOrEqual(400);
      expect(await all(COLL.submissions)).toHaveLength(0);
      // Roster: a dry run is allowed (preparation), an import is not.
      const roster = { action: 'import', rows: [{ email: 'zed@harcourts.example', firstName: 'Zed', lastName: 'Agent', country: 'AU', officeName: 'Harcourts Example' }] };
      const dry = await rosterRoute(req('POST', 'luke', { ...roster, action: 'preview' }), ctx());
      expect(dry.status).toBe(200);
      const real = await rosterRoute(req('POST', 'luke', roster), ctx());
      expect(real.status).toBe(409);
      expect((await real.json()).reason).toBe('presentation-only');
      // Leadership accounts: not created while private.
      const lead = await leadershipInviteRoute(req('POST', 'luke', { action: 'invite', email: 'leader@harcourts.example', countries: ['AU'] }), ctx());
      expect(lead.status).toBe(409);
      expect((await getAuth().getUsers([{ email: 'leader@harcourts.example' }])).users).toHaveLength(0);
      // Password recovery: the same neutral answer, and nothing sent.
      const rec = await recoveryRoute(new Request('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' }, body: JSON.stringify({ email: 'ava@harcourts.example' }) }), ctx());
      expect(rec.status).toBe(200);
      // An event email, even one switched on: not sent while private.
      expect(await sendEventEmailOnce({ eventId: EV, type: 'applicationReceived', uid: 'ava', key: 'x' })).toEqual({ sent: false, reason: 'event-not-public' });
      await new Promise((r) => setTimeout(r, 1500));
      expect(await all('stagingEmailOutbox')).toHaveLength(0);
      expect((await all('emailLog')).filter((l) => l.status === 'sent')).toHaveLength(0);
    });
    // The hourly maintenance does nothing while private.
    const cron = await (await cronRoute(req('GET'))).json();
    expect(cron.results[0]).toMatchObject({ eventId: EV, skipped: 'preview' });
  }, 60000);

  it('FOUNDER ALERTS: off by default; super admins only; never while private; once per alert and recipient once public', async () => {
    await updateEventSettings(db, { eventId: EV, actorUid: 'luke', patch: { status: 'preview' } });
    const get = async () => (await notificationsRoute.GET(req('GET', 'luke'), ctx())).json();
    const s0 = await get();
    expect(s0).toMatchObject({ enabled: false, recipientUids: [], eventStatus: 'preview', sending: false });
    expect(s0.superAdmins.map((u) => u.uid).sort()).toEqual(['luke', 'phil']);
    expect(JSON.stringify(s0)).not.toContain('luke@premarket.example'); // masked
    // Only super admins can receive them; switching on needs a recipient.
    await agent('ava');
    expect((await notificationsRoute.POST(req('POST', 'luke', { action: 'save', enabled: true, recipientUids: ['ava'] }), ctx())).status).toBe(400);
    expect((await notificationsRoute.POST(req('POST', 'luke', { action: 'save', enabled: true, recipientUids: [] }), ctx())).status).toBe(400);
    expect((await notificationsRoute.POST(req('POST', 'ava', { action: 'save', enabled: false, recipientUids: [] }), ctx())).status).toBe(403);
    const saved = await (await notificationsRoute.POST(req('POST', 'luke', { action: 'save', enabled: true, recipientUids: ['luke', 'phil'] }), ctx())).json();
    expect(saved).toMatchObject({ enabled: true, recipientUids: ['luke', 'phil'], sending: false });

    await asStaging(async () => {
      // Private: nothing, whatever the switch says.
      expect(await alerts.sendFounderAlert(db, { eventId: EV, kind: 'application', key: 'ava', data: { agentName: 'Ava Agent' } })).toEqual({ sent: 0, reason: 'event-not-public' });
      expect(await alerts.checkPlaceThresholds(db, { eventId: EV })).toEqual([]);
      expect(await all('stagingEmailOutbox')).toHaveLength(0);

      // Opened (with the confirmation): the activation alert goes to both, with a console link.
      await eventPatchRoute(req('PATCH', 'luke', { status: 'open', confirmPublicLaunch: true }), ctx());
      let mail = await settledCount('stagingEmailOutbox', 2);
      expect(mail).toHaveLength(2);
      expect(mail.map((m) => JSON.stringify(m.to)).sort().join()).toMatch(/luke@premarket\.example.*phil@premarket\.example/);
      expect(mail[0].subject).toBe('Harcourts Your Day 2027 is now open');
      expect(mail[0].html).toContain('/dashboard/admin/events/yourday-2027?tab=overview');

      // An application: one alert per recipient, never twice for the same application.
      await alerts.sendFounderAlert(db, { eventId: EV, kind: 'application', key: 'ava', data: { agentName: 'Ava Agent', officeName: 'Harcourts Example' } });
      await alerts.sendFounderAlert(db, { eventId: EV, kind: 'application', key: 'ava', data: { agentName: 'Ava Agent', officeName: 'Harcourts Example' } });
      mail = await settledCount('stagingEmailOutbox', 4);
      const apps = mail.filter((m) => /new agent application/.test(m.subject));
      expect(apps).toHaveLength(2);
      expect(apps[0].html).toContain('tab=applications');
      // A recipient who is no longer a super admin gets nothing.
      await db.collection('users').doc('phil').update({ superAdmin: false });
      await alerts.sendFounderAlert(db, { eventId: EV, kind: 'submission', key: 'sub1', data: { submissionId: 'sub1', address: '1 Example St', agentName: 'Ava Agent' } });
      mail = await settledCount('stagingEmailOutbox', 5);
      const subMail = mail.filter((m) => /submitted/.test(m.subject));
      expect(subMail).toHaveLength(1);
      expect(JSON.stringify(subMail[0].to)).toContain('luke@premarket.example');
      expect(subMail[0].html).toContain('tab=submissions&amp;submission=sub1');
      // Switched off: nothing.
      await notificationsRoute.POST(req('POST', 'luke', { action: 'save', enabled: false, recipientUids: ['luke'] }), ctx());
      expect(await alerts.sendFounderAlert(db, { eventId: EV, kind: 'campaign', key: 'p1', data: {} })).toEqual({ sent: 0, reason: 'off' });
    });
    // Every alert was claimed once in emailLog (the platform's send-once record).
    const logs = (await all('emailLog')).filter((l) => l.kind === 'event-founder-alert');
    expect(new Set(logs.map((l) => l.id)).size).toBe(logs.length);
    expect(logs.every((l) => l.status === 'sent')).toBe(true);
  }, 60000);

  it('ALERT CONTENT: thresholds and links (pure)', () => {
    const c = alerts.alertContent('threshold', { threshold: 100, cap: 100, used: 100, reserved: 3, redeemed: 97 }, { eventId: EV, eventName: 'Harcourts Your Day 2027' });
    expect(c.subject).toBe('Harcourts Your Day 2027: all 100 sponsored places are in use');
    expect(c.url).toMatch(/\/dashboard\/admin\/events\/yourday-2027\?tab=overview$/);
    const n = alerts.alertContent('needs_info', { submissionId: 'abc', address: '2 Example St' }, { eventId: EV, eventName: 'X' });
    expect(n.url).toMatch(/tab=submissions&submission=abc$/);
    expect(alerts.PLACE_THRESHOLDS).toEqual([50, 75, 90, 100]);
  });
});
