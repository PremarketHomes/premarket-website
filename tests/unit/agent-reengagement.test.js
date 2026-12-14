import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFakeFirestore } from './helpers/fakeFirestore';

const APPROVED = 'approved.person@example.com';
vi.mock('../../src/app/api/services/hphWeeklyRecipient', async () => ({
  APPROVED_RECIPIENT_SHA256: (await import('node:crypto')).createHash('sha256').update('approved.person@example.com').digest('hex'),
}));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS' } }));
let authUsers = {};
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    getUser: async (uid) => {
      if (!authUsers[uid]) { const e = new Error('no user'); e.code = 'auth/user-not-found'; throw e; }
      return authUsers[uid];
    },
  }),
}));
const sendEmail = vi.fn();
vi.mock('../../src/app/api/services/resendService', async (importOriginal) => ({
  ...(await importOriginal()),
  sendEmail: (...a) => sendEmail(...a),
  resend: () => ({ emails: { get: async (id) => ({ data: { id, last_event: 'delivered' } }) } }),
}));
// The PDF stands in as the data it was drawn from, so tests can see exactly what a report would print.
vi.mock('../../src/app/api/services/reportService', async (importOriginal) => ({
  ...(await importOriginal()),
  generateReportPDF: async (report) => Buffer.from(JSON.stringify({ id: report.property.id, title: report.property.title || null, buyers: report.seriousBuyerDetails })),
}));
const pdfData = (m) => JSON.parse(String(m.attachments[0].content));
vi.mock('../../src/app/api/services/hphWeeklyHero', async (importOriginal) => ({
  ...(await importOriginal()),
  resolveHeroImages: async (featured) => featured.map((f) => ({ ...f, hero: f.imageUrls?.[0] ? { src: f.imageUrls[0], width: 600, height: null, kind: 'original' } : null })),
}));
let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));
vi.mock('../../src/app/api/middleware/auth', () => ({
  verifyAdmin: async (req) => {
    const uid = req.headers.get('x-test-uid');
    if (!uid) return { authenticated: false, error: 'Unauthorized', status: 401 };
    return uid === 'boss' ? { authenticated: true, uid } : { authenticated: false, error: 'Forbidden', status: 403 };
  },
}));

process.env.CRON_SECRET = 'test-cron-secret';
const svc = await import('../../src/app/api/services/agentReengagement');
const tpl = await import('../../src/app/api/services/agentReengagementEmail');
const { HPH_OFFICE_ID } = await import('../../src/app/api/services/hphWeeklyFigures');

const NOW = new Date('2026-12-14T00:00:00Z');
const MADE = new Date('2026-11-01T00:00:00Z');
const OP_AT = new Date('2026-11-10T00:00:00Z');

// A small HPH office. Rank order by price opinions since launch:
//   insider 30 (Premarket super-admin) · a1 20 · a2 18 (roster listing uploaded by the BSO) · a3 16 (10 on a SOLD
//   campaign, 6 on a live one) · a4 15 (unsubscribed) · a5 14 (only campaign archived) · a6 12 (+50 on a TEST campaign)
//   · a7 11 · a8 10 · a9 9 · a10 8 · a11 7 · a12 6 · a13 5 · a14 4 · a15 3 · a16 has views but no opinion.
function seed({ agents = null, config = { recipient: APPROVED } } = {}) {
  const users = {};
  const properties = {};
  const offers = {};
  const propertyViews = {};
  const propertyCharges = {};
  authUsers = {};
  const person = (uid, first, last, extra = {}) => {
    users[uid] = { officeId: HPH_OFFICE_ID, firstName: first, lastName: last, agent: true, email: `${uid}@example.com`, accountStatus: 'active', ...extra };
    authUsers[uid] = { uid, email: `${uid}@example.com`, emailVerified: true, disabled: false };
  };
  let n = 0;
  const campaign = (id, owner, opinions, { views = 100, status = 'live', agentName = null, test = false, serious = 0, amount = 1000000 } = {}) => {
    properties[id] = {
      userId: owner, formattedAddress: `${id.toUpperCase()} Example St, Robina QLD 4226, Australia`, price: '$1,000,000', createdAt: MADE,
      visibility: status === 'live', ...(status === 'sold' ? { archived: true, archivedReason: 'sold' } : {}), ...(status === 'archived' ? { archived: true } : {}),
      ...(agentName ? { agentId: `roster-${id}`, agentName } : {}), stats: { views }, imageUrls: [`https://premarketvideos.b-cdn.net/${id}.jpg`],
    };
    for (let i = 0; i < opinions; i++) offers[`o${n++}`] = { type: 'opinion', propertyId: id, offerAmount: amount + i * 1000, createdAt: OP_AT };
    for (let i = 0; i < serious; i++) offers[`o${n++}`] = { type: 'opinion', propertyId: id, serious: true, buyerName: 'Secret Buyer', buyerEmail: 'secret.buyer@example.com', createdAt: OP_AT };
    for (let i = 0; i < 3; i++) propertyViews[`v${n++}`] = { propertyId: id, timestamp: OP_AT };
    if (test) propertyCharges[id] = { officeId: HPH_OFFICE_ID, propertyId: id, testCampaign: true, status: 'excluded' }; // propertyCharges/{propertyId}
  };
  person('insider', 'Phil', 'Insider', { superAdmin: true });
  campaign('p-insider', 'insider', 30);
  users.bso = { officeId: HPH_OFFICE_ID, firstName: 'Bea', lastName: 'Office', email: 'bso@example.com', accountStatus: 'active' };
  authUsers.bso = { uid: 'bso', email: 'bso@example.com', disabled: false };
  const counts = agents || { a1: 20, a2: 18, a3: 16, a4: 15, a5: 14, a6: 12, a7: 11, a8: 10, a9: 9, a10: 8, a11: 7, a12: 6, a13: 5, a14: 4, a15: 3, a16: 0 };
  for (const [uid, c] of Object.entries(counts)) {
    person(uid, `Agent${uid.slice(1)}`, 'Smith');
    if (uid === 'a2') campaign('p-a2', 'bso', c, { agentName: 'Agent2 Smith', serious: 1 });
    else if (uid === 'a3') { campaign('p-a3-sold', 'a3', 10, { status: 'sold' }); campaign('p-a3-live', 'a3', c - 10); }
    else if (uid === 'a5') campaign('p-a5', 'a5', c, { status: 'archived' });
    else if (uid === 'a6') { campaign('p-a6', 'a6', c); campaign('p-a6-test', 'a6', 50, { test: true }); }
    else campaign(`p-${uid}`, uid, c);
  }
  if (users.a4) users.a4.unsubscribed = true;
  return createFakeFirestore({
    users, properties, offers, propertyViews, propertyCharges,
    officeAdminInfo: { [HPH_OFFICE_ID]: { bsoUids: ['bso'] } },
    adminConfig: { hphWeeklyReport: config },
  });
}

const ROUTES = {
  '': () => import('../../src/app/api/admin/agent-reengagement/route.js'),
  '/test': () => import('../../src/app/api/admin/agent-reengagement/test/route.js'),
  '/send': () => import('../../src/app/api/admin/agent-reengagement/send/route.js'),
};
const call = async (route, method, uid, body, query = '') => {
  const mod = await ROUTES[route]();
  const init = { method, headers: { ...(uid ? { 'x-test-uid': uid } : {}), 'Content-Type': 'application/json' } };
  if (body) init.body = JSON.stringify(body);
  return mod[method](new Request(`http://localhost/x${query}`, init));
};
const prepare = () => svc.prepareBatch({ adminUid: 'boss', now: NOW });

beforeEach(() => {
  sendEmail.mockReset();
  sendEmail.mockImplementation(async ({ to }) => ({ data: { id: `msg-${String(to).split('@')[0]}` } }));
  fakeDb = seed();
});

describe('selection: who gets the email', () => {
  it('ranks by genuine price opinions credited to the selling agent, leaves out the right people, and fills down to 10', async () => {
    const batch = await prepare();
    expect(batch.selected.map((r) => r.uid)).toEqual(['a1', 'a2', 'a3', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11', 'a12']);
    expect(Object.fromEntries(batch.excluded.map((e) => [e.agent, e.reason]))).toEqual({
      'Phil Insider': 'premarket-team', 'Agent4 Smith': 'unsubscribed', 'Agent5 Smith': 'no-active-campaign',
    });
    expect(batch.reserve.map((r) => r.agent)).toEqual(['Agent13 Smith', 'Agent14 Smith', 'Agent15 Smith']);
    expect(batch.checks.mismatches).toEqual([]);
    expect(batch.listHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('credits a roster listing to its selling agent (never the BSO who uploaded it) and emails that agent', async () => {
    const a2 = (await prepare()).selected.find((r) => r.uid === 'a2');
    expect(a2.campaign.id).toBe('p-a2');
    expect(a2.email).toBe('a2@example.com');
    expect(a2.campaign.figures).toMatchObject({ priceOpinions: 18, registered: 1, views: 100 });
  });

  it('never uses a sold, archived or test campaign, and test-campaign opinions never count', async () => {
    const batch = await prepare();
    const a3 = batch.selected.find((r) => r.uid === 'a3');
    expect(a3.campaign.id).toBe('p-a3-live');
    expect(a3.agentPriceOpinions).toBe(16);
    const a6 = batch.selected.find((r) => r.uid === 'a6');
    expect(a6.campaign.id).toBe('p-a6');
    expect(a6.agentPriceOpinions).toBe(12);
  });

  it('never pads the list: with three qualifying agents, three are selected', async () => {
    fakeDb = seed({ agents: { a1: 5, a7: 2, a8: 1, a9: 0 } });
    const batch = await prepare();
    expect(batch.selected.map((r) => r.uid)).toEqual(['a1', 'a7', 'a8']);
    expect(batch.reserve).toEqual([]);
  });

  it('leaves out an agent whose account email is not their sign-in email, and anyone the super-admin removes', async () => {
    authUsers.a1.email = 'someone.else@example.com';
    const batch = await svc.prepareBatch({ adminUid: 'boss', now: NOW, removed: { a2: 'On leave' } });
    expect(batch.excluded.find((e) => e.uid === 'a1').reason).toBe('email-not-sign-in-address');
    expect(batch.excluded.find((e) => e.uid === 'a2')).toMatchObject({ reason: 'removed-by-admin', note: 'On leave' });
    expect(batch.selected.map((r) => r.uid)).toEqual(['a3', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11', 'a12', 'a13', 'a14']);
  });

  it('only includes agents who may receive a commercial email: every opt-out respected, verified sign-in email', async () => {
    await fakeDb.collection('users').doc('a7').update({ marketingUnsubscribed: true });
    authUsers.a8.emailVerified = false;
    await fakeDb.collection('users').doc('a9').update({ accountStatus: 'suspended' });
    const batch = await prepare();
    const reason = (uid) => batch.excluded.find((e) => e.uid === uid)?.reason;
    expect([reason('a4'), reason('a7'), reason('a8'), reason('a9')]).toEqual(['unsubscribed', 'marketing-unsubscribed', 'email-not-verified', 'account-suspended']);
    expect(batch.selected.map((r) => r.uid)).toEqual(['a1', 'a2', 'a3', 'a6', 'a10', 'a11', 'a12', 'a13', 'a14', 'a15']);
  });

  it('preparing writes only the batch record and sends nothing; only a super-admin can prepare', async () => {
    expect((await call('', 'POST', null, {})).status).toBe(401);
    expect((await call('', 'POST', 'agentUser', {})).status).toBe(403);
    const res = await call('', 'POST', 'boss', {});
    expect(res.status).toBe(200);
    expect(fakeDb._all(svc.BATCHES)).toHaveLength(1);
    expect(fakeDb._all(svc.SENDS)).toHaveLength(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('figures and tiles: nothing misleading', () => {
  const prop = { price: '$1,000,000' };
  it('shows a median only from 3+ price opinions that the slider limits could not have moved', () => {
    expect(svc.campaignFigures(prop, [{ offerAmount: 900000 }, { offerAmount: 950000 }]).medianOpinion).toBeNull();
    expect(svc.campaignFigures(prop, [{ offerAmount: 900000 }, { offerAmount: 950000 }, { offerAmount: 1000000 }]).medianOpinion).toBe(950000);
    const floor = svc.campaignFigures(prop, [{ offerAmount: 750000 }, { offerAmount: 750000 }, { offerAmount: 900000 }]);
    expect(floor).toMatchObject({ medianOpinion: null, medianWithheld: 'slider-limits', atSliderFloor: 2 });
  });

  it('never counts excluded opinions or held campaigns, and counts registered buyers without a price', () => {
    const f = svc.campaignFigures(prop, [{ offerAmount: 900000 }, { offerAmount: 900000, excluded: true }, { serious: true }]);
    expect(f).toMatchObject({ priceOpinions: 1, registered: 1 });
    expect(svc.campaignFigures(prop, [{ offerAmount: 900000 }], { held: true }).priceOpinions).toBe(0);
  });

  it('shows three tiles when there is no registered buyer (nothing stands in for it), four when there is', () => {
    const three = tpl.reengagementTiles({ views: 155, priceOpinions: 15, registered: 0, medianOpinion: 1180000 });
    expect(three.map((t) => [t.key, t.value])).toEqual([['views', '155'], ['priceOpinions', '15'], ['median', '$1.18M']]);
    expect(tpl.reengagementTiles({ views: 281, priceOpinions: 28, registered: 1, medianOpinion: 705000 }).map((t) => t.key))
      .toEqual(['views', 'priceOpinions', 'registered', 'median']);
    expect(tpl.reengagementTiles({ views: 50, priceOpinions: 2, registered: 0, medianOpinion: null }).map((t) => t.key))
      .toEqual(['views', 'priceOpinions']);
    const html = tpl.buildReengagementEmail({ firstName: 'G', address: 'A', figures: { views: 155, priceOpinions: 15, registered: 0, medianOpinion: 1180000 }, asAt: NOW.toISOString(), ctaUrl: 'https://x', recipientEmail: 'g@example.com', unsubscribeUrl: 'https://u' }).html;
    expect(html).not.toMatch(/view-to-opinion|conversion|opinion rate/i);
    expect(html.match(/class="re-tile"/g)).toHaveLength(3);
    expect(html).toContain('max-width:480px'); // the third tile spans the full width beneath the other two
    expect(tpl.compactMoney(705000)).toBe('$705K');
    expect(tpl.compactMoney(1525000)).toBe('$1.525M');
    expect(tpl.compactMoney(1500000)).toBe('$1.5M');
  });

  it('calls a median from fewer than 10 price opinions an early indication', () => {
    const note = (n) => tpl.reengagementTiles({ views: 100, priceOpinions: n, registered: 0, medianOpinion: 760000 }).find((t) => t.key === 'median').note;
    expect(note(3)).toBe('Early indication · 3 opinions');
    expect(note(9)).toBe('Early indication · 9 opinions');
    expect(note(10)).toBe('From 10 price opinions');
  });
});

describe('the email', () => {
  const base = {
    firstName: 'Jodi', address: '7/2311 Gold Coast Highway, Mermaid Beach', figures: { views: 281, priceOpinions: 28, registered: 1, medianOpinion: 705000 },
    asAt: '2026-12-14T22:00:00Z', ctaUrl: 'https://premarket.homes/dashboard/add', recipientEmail: 'jodi@example.com', launchedAt: '2026-11-30T01:00:00Z',
    unsubscribeUrl: 'https://premarket.homes/api/email-link/unsubscribe?t=abc.def',
  };
  it('uses the approved subject and wording, word for word', () => {
    const e = tpl.buildReengagementEmail(base);
    expect(e.subject).toBe("Here's your Premarket report for 7/2311 Gold Coast Highway, Mermaid Beach");
    for (const s of [
      'Morning Jodi,',
      "Check out the results you've generated using Premarket for",
      "We've attached your latest Premarket report, ready to use in your next vendor conversation.",
      "Whether you're aligning price expectations, preparing for a reserve meeting or discussing your next marketing strategy, you've now got genuine buyer feedback to support your recommendations.",
      "You're not just giving your vendor your professional opinion — you're backing it up with real buyer feedback.",
      'Imagine walking into your next listing presentation or vendor meeting armed with this level of market intelligence.',
      "Have another property in mind? Let's put your buyer database to work again!",
      'Launch your next Premarket campaign',
      'Thanks for being part of the Premarket journey.',
      'Premarket Homes',
    ]) { expect(e.html).toContain(s.replace(/&/g, '&amp;')); expect(e.text).toContain(s); }
    expect(e.html).toContain('Luke &amp; Phil');
    expect(e.html).toContain('<strong class="t-ink" style="color:#0f172a;">7/2311 Gold Coast Highway, Mermaid Beach</strong>!');
    expect(e.html).toContain('href="https://premarket.homes/dashboard/add"');
    // The footer's Unsubscribe is the marketing-only link, never the account-wide one.
    expect(e.html).toContain('href="https://premarket.homes/api/email-link/unsubscribe?t=abc.def"');
    expect(e.html).not.toContain('/unsubscribe?email=');
    expect(e.html).toContain('Unsubscribing from Premarket updates won&#39;t stop emails about your campaigns.');
    expect(e.text).toContain('Unsubscribe from Premarket updates: https://premarket.homes/api/email-link/unsubscribe?t=abc.def');
    expect(e.html).toContain('$705K');
    expect(e.html).not.toContain('[TEST]');
  });

  it('a test copy is labelled and names the intended agent by masked email', () => {
    const e = tpl.buildReengagementEmail({ ...base, recipientEmail: APPROVED, test: { agent: 'Jodi Russell', maskedEmail: 'j***@example.com' } });
    expect(e.subject.startsWith('[TEST] ')).toBe(true);
    expect(e.html).toContain('TEST COPY, sent only to you.');
    expect(e.html).toContain('Jodi Russell (j***@example.com)');
  });
});

describe('test copies: approved inbox only', () => {
  it('sends ONE labelled copy with the agent’s personalisation and an anonymised report to the approved inbox, and nothing to the agent', async () => {
    const batch = await prepare();
    const res = await call('/test', 'POST', 'boss', { batchId: batch.batchId, uid: 'a2', requestId: 'req-abcdef01' });
    const out = await res.json();
    expect(res.status).toBe(200);
    expect(out.accepted).toBe(true);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [m] = sendEmail.mock.calls[0];
    expect(m.to).toBe(APPROVED);
    expect(m).not.toHaveProperty('cc'); expect(m).not.toHaveProperty('bcc');
    expect(m.subject).toBe("[TEST] Here's your Premarket report for P-A2 Example St, Robina");
    expect(m.html).toContain('Morning Agent2,');
    expect(m.attachments).toHaveLength(1);
    expect(m.attachments[0].filename).toBe('TEST-Premarket-Report-P-A2-Example-St-Robina.pdf');
    // The test copy's report: same campaign, labelled, registered buyer anonymised.
    const pdf = pdfData(m);
    expect(pdf.id).toBe('p-a2');
    expect(pdf.title).toMatch(/^TEST COPY · /);
    expect(pdf.buyers).toHaveLength(1);
    expect(pdf.buyers[0]).toMatchObject({ name: 'Registered buyer 1 (anonymised in this test copy)', email: 'Contact details hidden in test copy', phone: null });
    expect(String(m.attachments[0].content)).not.toMatch(/Secret Buyer|secret\.buyer@/);
    expect(m.replyTo).toBe('knockknock@premarket.homes');
    // The test copy's unsubscribe links are inert.
    expect(m.headers['List-Unsubscribe']).toBe('<https://premarket.homes/api/email-link/unsubscribe?t=test>, <mailto:knockknock@premarket.homes?subject=Unsubscribe>');
    expect(m.html).toContain('href="https://premarket.homes/api/email-link/unsubscribe?t=test"');
    expect(m.html).not.toContain('Secret Buyer'); expect(m.html).not.toContain('secret.buyer@');
    expect(fakeDb._all(svc.SENDS)).toHaveLength(0);
    expect(fakeDb._get(`${svc.BATCHES}/${batch.batchId}`).lastTest).toMatchObject({ uid: 'a2', accepted: true, checks: { propertyMatches: true, sellingAgentMatches: true } });
  });

  it('refuses when no approved recipient is saved, and enforces a short cooldown', async () => {
    fakeDb = seed({ config: { recipient: 'someone@example.com' } });
    const batch = await prepare();
    expect((await call('/test', 'POST', 'boss', { batchId: batch.batchId, uid: 'a1', requestId: 'req-abcdef01' })).status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();

    fakeDb = seed();
    const b2 = await prepare();
    await svc.sendTest({ batchId: b2.batchId, uid: 'a1', adminUid: 'boss', requestId: 'req-00000001', now: NOW });
    await expect(svc.sendTest({ batchId: b2.batchId, uid: 'a1', adminUid: 'boss', requestId: 'req-00000002', now: new Date(NOW.getTime() + 5000) })).rejects.toThrow(/Wait a few seconds/);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe('live sends: approval, one per agent, re-checked at send time', () => {
  const live = (batch, uid, extra = {}) => svc.sendToAgent({ batchId: batch.batchId, uid, adminUid: 'boss', confirm: svc.confirmPhrase(batch), listHash: batch.listHash, now: NOW, ...extra });

  it('needs the typed confirmation and the hash of the reviewed list', async () => {
    const batch = await prepare();
    await expect(live(batch, 'a1', { listHash: 'x'.repeat(64) })).rejects.toThrow(/not the list you reviewed/);
    await expect(live(batch, 'a1', { confirm: 'SEND' })).rejects.toThrow(/to confirm/);
    expect((await call('/send', 'POST', 'agentUser', { batchId: batch.batchId, uid: 'a1' })).status).toBe(403);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(svc.confirmPhrase(batch)).toBe('SEND 10 EMAILS');
  });

  it('sends to the agent only, records the audit trail, and never sends the same agent twice', async () => {
    const batch = await prepare();
    expect(await live(batch, 'a2')).toEqual({ sent: true, providerId: 'msg-a2' });
    const [m] = sendEmail.mock.calls[0];
    expect(m.to).toBe('a2@example.com');
    expect(m).not.toHaveProperty('cc'); expect(m).not.toHaveProperty('bcc');
    expect(m.idempotencyKey).toBe('hph-top10-2026-12__a2');
    expect(m.html).toMatch(/href="https:\/\/premarket\.homes\/api\/email-link\/reengage\?t=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{32}"/);
    // The agent's own, normal report: same campaign, real registered buyer, no TEST label.
    expect(m.attachments[0].filename).toBe('Premarket-Report-P-A2-Example-St-Robina.pdf');
    const pdf = pdfData(m);
    expect(pdf.id).toBe('p-a2');
    expect(pdf.title).toBeNull();
    expect(pdf.buyers[0]).toMatchObject({ name: 'Secret Buyer', email: 'secret.buyer@example.com' });
    expect(m.subject).not.toContain('TEST'); expect(m.html).not.toContain('TEST COPY');
    // Marketing-only unsubscribe, signed for this agent, in the footer and the header (with one-click).
    const unsub = svc.marketingUnsubscribeUrl('a2');
    expect(m.html).toContain(`href="${unsub}"`);
    expect(m.headers).toEqual({ 'List-Unsubscribe': `<${unsub}>, <mailto:knockknock@premarket.homes?subject=Unsubscribe>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
    const rec = fakeDb._get(`${svc.SENDS}/hph-top10-2026-12__a2`);
    expect(rec).toMatchObject({
      status: 'sent', recipientUid: 'a2', recipientEmail: 'a2@example.com', propertyId: 'p-a2', providerId: 'msg-a2',
      baselineCampaignCount: 1, baselineCampaignIds: ['p-a2'], clickCount: 0, figures: { priceOpinions: 18, registered: 1 },
      consent: { basis: svc.CONSENT_BASIS }, unsubscribe: 'marketing-only',
    });
    expect(rec.reportSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(rec.reportGeneratedAt).toBeTruthy();

    expect(await live(batch, 'a2')).toEqual({ sent: false, reason: 'sent' });
    const fresh = await prepare(); // a fresh list for the same campaign key still can't reach a2 again
    expect(await live(fresh, 'a2')).toEqual({ sent: false, reason: 'sent' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('skips an agent who unsubscribed (either way) after review, or whose campaign has since sold', async () => {
    const batch = await prepare();
    await fakeDb.collection('users').doc('a1').update({ unsubscribed: true });
    expect(await live(batch, 'a1')).toEqual({ sent: false, reason: 'unsubscribed' });
    await fakeDb.collection('users').doc('a2').update({ marketingUnsubscribed: true });
    expect(await live(batch, 'a2')).toEqual({ sent: false, reason: 'marketing-unsubscribed' });
    await fakeDb.collection('properties').doc('p-a7').update({ archived: true, archivedReason: 'sold' });
    expect(await live(batch, 'a7')).toEqual({ sent: false, reason: 'campaign-sold-or-archived' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('refuses a batch more than 48 hours old', async () => {
    const batch = await prepare();
    await expect(live(batch, 'a1', { now: new Date(NOW.getTime() + 49 * 3600e3) })).rejects.toThrow(/more than 48 hours/);
  });
});

describe('marketing-only unsubscribe', () => {
  const route = () => import('../../src/app/api/email-link/unsubscribe/route.js');
  const req = (method, t, body) => new Request(`https://premarket.homes/api/email-link/unsubscribe?t=${encodeURIComponent(t)}`, { method, ...(body ? { body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } } : {}) });

  it('opening the link only asks to confirm; confirming opts out of marketing and nothing else', async () => {
    const { GET, POST } = await route();
    const t = svc.marketingUnsubscribeToken('a1');
    const page = await GET(req('GET', t));
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<form method="post"');
    expect(fakeDb._get('users/a1').marketingUnsubscribed).toBeUndefined(); // a scanner opening the link changes nothing

    const done = await POST(req('POST', t, 'List-Unsubscribe=One-Click')); // the page's button, or a mail app's one-click
    expect(done.status).toBe(200);
    expect(await done.text()).toContain('You’ll still receive emails about your own Premarket campaigns'.replace('You’ll', 'You will'));
    const u = fakeDb._get('users/a1');
    expect(u).toMatchObject({ marketingUnsubscribed: true, marketingUnsubscribedSource: 'agent-reengagement-email' });
    expect(u.unsubscribed).toBeUndefined(); // the account-wide flag is untouched
    const { checkRecipientEligibility } = await import('../../src/app/api/services/notificationService');
    expect(await checkRecipientEligibility('a1', u)).toEqual({ ok: true }); // operational emails continue
    expect((await svc.commercialEligibility('a1', u)).reason).toBe('marketing-unsubscribed'); // this email does not
  });

  it('a test-copy link or an altered link changes nothing', async () => {
    const { POST } = await route();
    expect((await POST(req('POST', 'test'))).status).toBe(200);
    const forged = `${Buffer.from('a1').toString('base64url')}.${svc.marketingUnsubscribeToken('a2').split('.')[1]}`;
    const bad = await POST(req('POST', forged));
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain('knockknock@premarket.homes');
    expect(fakeDb._get('users/a1').marketingUnsubscribed).toBeUndefined();
    expect(svc.readLinkToken(svc.marketingUnsubscribeToken('a1'))).toBeNull(); // a click token and an unsubscribe token are not interchangeable
  });
});

describe('measurement: clicks and repeat campaigns', () => {
  it('signs the button link; a tampered link records nothing; the page always opens', async () => {
    const id = 'hph-top10-2026-12__a1';
    const t = svc.linkToken(id);
    expect(svc.readLinkToken(t)).toBe(id);
    expect(svc.readLinkToken(t.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')))).toBeNull();
    expect(svc.readLinkToken(`${Buffer.from('hph-top10-2026-12__a9').toString('base64url')}.${t.split('.')[1]}`)).toBeNull();

    const batch = await prepare();
    await svc.sendToAgent({ batchId: batch.batchId, uid: 'a1', adminUid: 'boss', confirm: svc.confirmPhrase(batch), listHash: batch.listHash, now: NOW });
    const keysBefore = Object.keys(fakeDb._get(`${svc.SENDS}/${id}`));
    const { GET, HEAD } = await import('../../src/app/api/email-link/reengage/route.js');
    const hit = (token, ua) => GET(new Request(`https://premarket.homes/api/email-link/reengage?t=${token}`, { headers: { 'user-agent': ua } }));
    for (const [token, ua] of [[t, 'Mozilla/5.0 (iPhone)'], [t, 'Microsoft Office SafeLinks scanner'], ['garbage', 'Mozilla/5.0'], [t, 'Mozilla/5.0 (Macintosh)']]) {
      const res = await hit(token, ua);
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('https://premarket.homes/dashboard/add');
    }
    expect((await HEAD()).status).toBe(302);
    const rec = fakeDb._get(`${svc.SENDS}/${id}`);
    expect(rec).toMatchObject({ clickCount: 2, scannerOpens: 1 });
    // A click adds two times and nothing else: no IP address, user agent or device.
    expect(Object.keys(rec).filter((k) => !keysBefore.includes(k)).sort()).toEqual(['firstClickAt', 'lastClickAt']);
  });

  it('counts new non-test campaigns each recipient launched within 7 and 14 days of their email', async () => {
    const batch = await prepare();
    await svc.sendToAgent({ batchId: batch.batchId, uid: 'a1', adminUid: 'boss', confirm: svc.confirmPhrase(batch), listHash: batch.listHash, now: NOW });
    await svc.sendToAgent({ batchId: batch.batchId, uid: 'a7', adminUid: 'boss', confirm: svc.confirmPhrase(batch), listHash: batch.listHash, now: NOW });
    const day = (d) => new Date(NOW.getTime() + d * 86400e3);
    await fakeDb.collection('properties').doc('new-1').set({ userId: 'a1', createdAt: day(3) });
    await fakeDb.collection('properties').doc('new-2').set({ userId: 'a1', createdAt: day(10) });
    await fakeDb.collection('properties').doc('new-test').set({ userId: 'a1', createdAt: day(2) });
    await fakeDb.collection('propertyCharges').doc('new-test').set({ propertyId: 'new-test', testCampaign: true, status: 'excluded' });
    await fakeDb.collection('properties').doc('new-3').set({ userId: 'a7', createdAt: day(20) });
    const out = await svc.batchResults({ batchId: batch.batchId, refreshDelivery: true, now: day(21) });
    const a1 = out.rows.find((r) => r.agent === 'Agent1 Smith');
    expect(a1).toMatchObject({ launched7: 1, launched14: 2, launchedSince: 2, delivery: { lastEvent: 'delivered' } });
    expect(out.rows.find((r) => r.agent === 'Agent7 Smith')).toMatchObject({ launched7: 0, launched14: 0, launchedSince: 1 });
    expect(out.summary).toMatchObject({ sent: 2, delivered: 2, agentsLaunchedWithin7Days: 1, agentsLaunchedWithin14Days: 1, additionalCampaignsWithin14Days: 2, additionalCampaignsSinceSent: 3 });
  });
});
