import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createFakeFirestore } from './helpers/fakeFirestore';

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS' } }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUser: async () => ({}) }) }));
const sendEmail = vi.fn();
vi.mock('../../src/app/api/services/resendService', () => ({ sendEmail: (...a) => sendEmail(...a), sendPropertyReadyEmail: vi.fn() }));
let afterQueue = [];
vi.mock('next/server', async (orig) => ({ ...(await orig()), after: (fn) => { afterQueue.push(fn); } }));
let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));
vi.mock('../../src/app/api/middleware/auth', () => ({
  verifyAdmin: async (req) => {
    const uid = req.headers.get('x-test-uid');
    if (!uid) return { authenticated: false, error: 'Unauthorized', status: 401 };
    return uid === 'boss' ? { authenticated: true, uid } : { authenticated: false, error: 'Forbidden', status: 403 };
  },
}));

const svc = await import('../../src/app/api/services/founderNotificationService');
const cfg = await import('../../src/app/api/services/founderNotificationConfig');
const tpl = await import('../../src/app/api/services/founderCampaignEmail');

const ONE = 'founder.one@example.com';
const TWO = 'founder.two@example.com';
const NOW = new Date('2026-12-03T00:30:00Z'); // Thu 3 Dec 2026, 10:30 am Brisbane
const MIN = 60e3;
const at = (ms) => new Date(NOW.getTime() - ms);

function seed({ config = {}, charge = {}, property = {}, extra = {} } = {}) {
  return createFakeFirestore({
    adminConfig: { founderNotifications: { enabled: true, recipients: [ONE, TWO], enabledFrom: '2026-12-01T00:00:00.000Z', ...config } },
    officeAdminInfo: { hph: { name: 'Harcourts Property Hub', status: 'active' } },
    users: {
      ava: { firstName: 'Ava', lastName: 'Agent', officeId: 'hph' },
      bea: { firstName: 'Bea', lastName: 'Bso', officeId: 'hph' },
      ivan: { firstName: 'Ivan', lastName: 'Indie' },
    },
    properties: {
      p1: { userId: 'ava', formattedAddress: '12 Example Street, Robina QLD 4226', createdAt: at(10 * MIN), imageUrls: ['https://premarketvideos.b-cdn.net/photos/p1.jpg'], ...property },
    },
    propertyCharges: {
      p1: { status: 'pending', totalInc: 200, agentUserId: 'ava', agentName: 'Ava Agent', billingEntityKey: 'office:hph', createdAt: at(10 * MIN), ...charge },
    },
    offers: { o1: { propertyId: 'p1', buyerName: 'SECRET BUYER', buyerEmail: 'buyer@secret.test', offerAmount: 999999 } },
    ...extra,
  });
}
const sentTo = () => sendEmail.mock.calls.map(([m]) => m.to).sort();

beforeEach(() => { sendEmail.mockReset(); sendEmail.mockResolvedValue({ data: { id: 'x' } }); afterQueue = []; fakeDb = seed(); });

describe('configuration', () => {
  it('normalises, de-duplicates and validates recipients; masks and keys them', () => {
    expect(cfg.normalizeRecipients([' Founder.One@Example.com ', 'founder.one@example.com', TWO])).toEqual([ONE, TWO]);
    expect(() => cfg.normalizeRecipients(['not-an-email'])).toThrow(/not a valid email/);
    expect(() => cfg.normalizeRecipients(Array.from({ length: 11 }, (_, i) => `a${i}@example.com`))).toThrow(/At most 10/);
    expect(cfg.maskEmail('founder.one@example.com')).toBe('f•••e@example.com');
    expect(cfg.maskEmail('ab@example.com')).toBe('a•••@example.com');
    expect(cfg.recipientKey(ONE)).toBe(cfg.recipientKey(' FOUNDER.ONE@example.com '));
    expect(cfg.recipientKey(ONE)).toMatch(/^[0-9a-f]{16}$/);
  });
  it('defaults to OFF with no recipients; switching on needs a recipient and stamps enabledFrom (never retrospective)', async () => {
    fakeDb = createFakeFirestore();
    expect(await cfg.getFounderNotificationConfig()).toMatchObject({ enabled: false, recipients: [], enabledFrom: null });
    await expect(cfg.updateFounderNotificationConfig({ enabled: true }, { adminUid: 'boss' })).rejects.toThrow(/at least one recipient/);
    const on = await cfg.updateFounderNotificationConfig({ enabled: true, recipients: [ONE] }, { adminUid: 'boss', now: NOW });
    expect(on).toMatchObject({ enabled: true, recipients: [ONE], enabledFrom: NOW.toISOString(), updatedByUid: 'boss' });
    const later = new Date(NOW.getTime() + 3600e3);
    const edit = await cfg.updateFounderNotificationConfig({ recipients: [ONE, TWO] }, { adminUid: 'boss', now: later });
    expect(edit.enabledFrom).toBe(NOW.toISOString()); // editing recipients does not move it
    await cfg.updateFounderNotificationConfig({ enabled: false }, { adminUid: 'boss', now: later });
    const back = await cfg.updateFounderNotificationConfig({ enabled: true }, { adminUid: 'boss', now: later });
    expect(back.enabledFrom).toBe(later.toISOString()); // switching back on starts a fresh window
  });
  it('lives in the server-only adminConfig collection, never in code or public settings', () => {
    expect(cfg.CONFIG_PATH).toEqual(['adminConfig', 'founderNotifications']);
    const rules = readFileSync('firestore.rules', 'utf8');
    expect(rules).not.toMatch(/match \/adminConfig/); // no rule = default deny
    for (const f of ['src/app/api/services/founderNotificationService.js', 'src/app/api/services/founderNotificationConfig.js', 'src/app/api/services/founderCampaignEmail.js', 'src/app/dashboard/admin/invoicing/components/FounderNotificationsPanel.js']) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/gmail\.com|hotmail\.com/i);
    }
  });
});

describe('what counts', () => {
  it('paid = billable charge; complimentary = promotion-waived; everything else is ignored', () => {
    expect(svc.classifyCharge({ status: 'pending' })).toBe('paid');
    expect(svc.classifyCharge({ status: 'queued' })).toBe('paid');
    expect(svc.classifyCharge({ status: 'invoiced' })).toBe('paid');
    expect(svc.classifyCharge({ status: 'excluded', promoCode: 'ANYPROMO' })).toBe('complimentary');
    expect(svc.classifyCharge({ status: 'excluded' })).toBeNull(); // manual exclusion
    expect(svc.classifyCharge({ status: 'excluded', testCampaign: true })).toBeNull();
    expect(svc.classifyCharge({ status: 'pending', testCampaign: true })).toBeNull();
    expect(svc.classifyCharge({ status: 'reversed' })).toBeNull();
  });
  it('drafts, demos, tests, hidden and archived listings are not genuine launches', () => {
    expect(svc.notGenuineReason({})).toBeNull();
    expect(svc.notGenuineReason(null)).toBe('property-missing');
    expect(svc.notGenuineReason({ isDemo: true })).toBe('demo');
    expect(svc.notGenuineReason({ status: 'draft' })).toBe('draft');
    expect(svc.notGenuineReason({ testCampaign: true })).toBe('test-campaign');
    expect(svc.notGenuineReason({ hidden: true })).toBe('hidden');
    expect(svc.notGenuineReason({ archived: true })).toBe('archived');
  });
  it('a thumbnail is used only from Premarket’s own https image hosts', () => {
    expect(svc.safeThumbnail({ imageUrls: ['http://premarketvideos.b-cdn.net/a.jpg', 'https://evil.example.com/a.jpg', 'https://premarketvideos.b-cdn.net/b.jpg'] })).toBe('https://premarketvideos.b-cdn.net/b.jpg');
    expect(svc.safeThumbnail({ imageUrls: ['javascript:alert(1)'] })).toBeNull();
    expect(svc.safeThumbnail({})).toBeNull();
  });
});

describe('Brisbane calendar', () => {
  it('day and month boundaries are midnight Brisbane (UTC+10, no daylight saving)', () => {
    const p = svc.brisbanePeriods(new Date('2026-11-30T14:00:00Z')); // 00:00 Tue 1 Dec Brisbane
    expect(new Date(p.dayStartMs).toISOString()).toBe('2026-11-30T14:00:00.000Z');
    expect(new Date(p.monthStartMs).toISOString()).toBe('2026-11-30T14:00:00.000Z');
    expect(p.monthLabel).toBe('December');
    const q = svc.brisbanePeriods(new Date('2026-11-30T13:59:59Z')); // 23:59:59 Mon 30 Nov Brisbane
    expect(new Date(q.dayStartMs).toISOString()).toBe('2026-11-29T14:00:00.000Z');
    expect(q.monthLabel).toBe('November');
  });
  it('today/month totals: paid revenue from the recorded charge, complimentary counted as launches only, tests/manual/reversed ignored', async () => {
    fakeDb = createFakeFirestore({
      propertyCharges: {
        a: { status: 'pending', totalInc: 200, createdAt: new Date('2026-12-02T14:05:00Z') }, // 00:05 Thu 3 Dec Brisbane → today
        b: { status: 'invoiced', totalInc: 199.5, createdAt: new Date('2026-12-02T13:55:00Z') }, // 23:55 Wed 2 Dec → month only
        c: { status: 'excluded', promoCode: 'ANYPROMO', totalInc: 200, createdAt: new Date('2026-12-03T00:00:00Z') }, // today, $0
        d: { status: 'pending', testCampaign: true, totalInc: 200, createdAt: new Date('2026-12-03T00:01:00Z') }, // test
        e: { status: 'excluded', totalInc: 200, createdAt: new Date('2026-12-03T00:02:00Z') }, // manual exclusion
        f: { status: 'reversed', totalInc: 200, createdAt: new Date('2026-12-03T00:03:00Z') }, // reversed
        g: { status: 'pending', totalInc: 200, createdAt: new Date('2026-11-30T13:59:59Z') }, // 23:59:59 30 Nov → last month
      },
    });
    const t = await svc.computeLaunchTotals(NOW);
    expect(t.today).toEqual({ paidCount: 1, revenue: 200, complimentary: 1, launches: 2 });
    expect(t.month).toEqual({ paidCount: 2, revenue: 399.5, complimentary: 1, launches: 3, label: 'December' });
  });
});

describe('notifyCampaignLaunch — paid campaign, both recipients, exactly once', () => {
  it('sends one email to each recipient with the recorded wholesale amount, and records both', async () => {
    const r = await svc.notifyCampaignLaunch('p1', { trigger: 'record-charge', now: NOW });
    expect(r.notified).toBe(true);
    expect(sentTo()).toEqual([ONE, TWO]);
    const [{ subject, html, text, idempotencyKey }] = sendEmail.mock.calls[0];
    expect(subject).toBe('💰 Cha-ching! Another $200 Premarket campaign launched!');
    for (const s of ['+$200.00', '12 Example Street, Robina QLD 4226', 'Ava Agent', 'Harcourts Property Hub', 'Thu 3 Dec 2026', tpl.CLOSING_LINE, 'https://premarket.homes/dashboard/property/p1', 'not cash received', 'premarketvideos.b-cdn.net/photos/p1.jpg']) {
      expect(html).toContain(s);
    }
    expect(text).toContain('Another property. Another campaign.');
    expect(idempotencyKey).toMatch(/^founder_campaign__p1__[0-9a-f]{16}$/);
    // no buyer data, no recipient address in the body
    for (const s of ['SECRET BUYER', 'buyer@secret.test', '999,999', ONE, TWO]) expect(html).not.toContain(s);
    const logs = fakeDb._all('emailLog');
    expect(logs).toHaveLength(2);
    expect(logs.every((l) => l.status === 'sent' && l.type === 'founder_campaign_launch' && l.kind === 'paid')).toBe(true);
    expect(JSON.stringify(logs)).not.toMatch(/founder\.(one|two)@/); // only masked addresses are stored
    expect(fakeDb._get('founderNotifications/p1')).toMatchObject({ propertyId: 'p1', kind: 'paid', trigger: 'record-charge' });
  });

  it('a different wholesale amount appears in the subject and figure (never hardcoded)', async () => {
    fakeDb = seed({ charge: { totalInc: 249.5 } });
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    expect(sendEmail.mock.calls[0][0].subject).toBe('💰 Cha-ching! Another $249.50 Premarket campaign launched!');
    expect(sendEmail.mock.calls[0][0].html).toContain('+$249.50');
  });

  it('repeat and concurrent calls (retries, double triggers, sweep + route) never send twice', async () => {
    const runTx = fakeDb.runTransaction; let chain = Promise.resolve();
    fakeDb.runTransaction = (fn) => { const next = chain.then(() => runTx(fn)); chain = next.catch(() => {}); return next; }; // Firestore transactions serialise
    await Promise.all([1, 2, 3, 4].map(() => svc.notifyCampaignLaunch('p1', { now: NOW })));
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    await svc.sweepFounderNotifications({ now: NOW });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sentTo()).toEqual([ONE, TWO]);
  });
});

describe('complimentary campaigns', () => {
  it('its own subject, clearly complimentary, $0 revenue', async () => {
    fakeDb = seed({ charge: { status: 'excluded', promoCode: 'SPRINGFREE', totalInc: 200 } });
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    const { subject, html } = sendEmail.mock.calls[0][0];
    expect(subject).toBe('🚀 Another Premarket campaign launched!');
    expect(html).toContain('COMPLIMENTARY');
    expect(html).toContain('$0.00');
    expect(html).toContain('SPRINGFREE');
    expect(html).not.toContain('+$200.00');
    expect(fakeDb._get('founderNotifications/p1').kind).toBe('complimentary');
  });
});

describe('every creation role, platform-wide', () => {
  it('agent’s own campaign: no "Created by" line', async () => {
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    expect(sendEmail.mock.calls[0][0].html).not.toContain('Created by');
  });
  it('BSO / office admin creating for an agent: "Created by" names them', async () => {
    fakeDb = seed({ property: { createdByUid: 'bea', createdByRole: 'bso', managedByUid: 'bea' } });
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    expect(sendEmail.mock.calls[0][0].html).toContain('Bea Bso (BSO)');
    fakeDb = seed({ property: { createdByUid: 'bea', createdByRole: 'officeAdmin' } });
    sendEmail.mockClear();
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    expect(sendEmail.mock.calls[0][0].html).toContain('Bea Bso (office admin)');
  });
  it('independent agent (no office): labelled as an independent agent', async () => {
    fakeDb = seed({ property: { userId: 'ivan' }, charge: { agentUserId: 'ivan', agentName: 'Ivan Indie', billingEntityKey: 'agent:ivan' } });
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    const { html } = sendEmail.mock.calls[0][0];
    expect(html).toContain('Independent agent');
    expect(html).toContain('Ivan Indie');
  });
});

describe('never notified', () => {
  const cases = [
    ['notifications switched off', { config: { enabled: false } }, 'disabled'],
    ['no recipients', { config: { recipients: [] } }, 'disabled'],
    ['created before notifications were switched on (historical)', { property: { createdAt: new Date('2026-11-30T23:59:00Z') } }, 'before-enabled'],
    ['older than 48 hours', { config: { enabledFrom: '2026-11-01T00:00:00.000Z' }, property: { createdAt: at(49 * 3600e3) } }, 'too-old'],
    ['test campaign charge', { charge: { status: 'excluded', testCampaign: true } }, 'test-campaign'],
    ['manually excluded charge', { charge: { status: 'excluded' } }, 'not-notifiable-excluded'],
    ['reversed charge', { charge: { status: 'reversed' } }, 'not-notifiable-reversed'],
    ['demo listing', { property: { isDemo: true } }, 'demo'],
    ['draft listing', { property: { status: 'draft' } }, 'draft'],
  ];
  it.each(cases)('%s', async (_name, opts, reason) => {
    fakeDb = seed(opts);
    const r = await svc.notifyCampaignLaunch('p1', { now: NOW });
    expect(r.notified).toBe(false);
    expect(r.reason).toBe(reason);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(fakeDb._all('emailLog')).toHaveLength(0);
  });
  it('no charge recorded yet (the hourly sweep picks it up once it is)', async () => {
    fakeDb = seed(); await fakeDb.collection('propertyCharges').doc('p1').delete();
    expect((await svc.notifyCampaignLaunch('p1', { now: NOW })).reason).toBe('no-charge-yet');
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('failures and safe retries, per recipient', () => {
  it('a definite rejection for one recipient never re-sends to the other; a later retry sends only the failed one', async () => {
    sendEmail.mockImplementation(async ({ to }) => { if (to === TWO) throw new Error(`Resend rejected the email (validation_error, HTTP 422): bad recipient ${to}`); return { data: { id: 'ok' } }; });
    const first = await svc.notifyCampaignLaunch('p1', { now: NOW });
    expect(first.results.map((x) => x.status).sort()).toEqual(['failed', 'sent']);
    const failedLog = fakeDb._all('emailLog').find((l) => l.status === 'failed');
    expect(failedLog.lastError).not.toContain(TWO); // the address is masked in stored errors
    expect(failedLog.uncertain).toBe(false);

    sendEmail.mockReset(); sendEmail.mockResolvedValue({ data: { id: 'ok' } });
    await svc.sweepFounderNotifications({ now: new Date(NOW.getTime() + 3600e3) });
    expect(sentTo()).toEqual([TWO]);
    expect(fakeDb._all('emailLog').every((l) => l.status === 'sent')).toBe(true);
  });

  it('an uncertain failure (timeout) is retried under the SAME idempotency key, so Resend cannot deliver it twice', async () => {
    sendEmail.mockRejectedValueOnce(new Error('socket hang up')).mockResolvedValue({ data: { id: 'ok' } });
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    const keysFirst = sendEmail.mock.calls.map(([m]) => m.idempotencyKey);
    const uncertain = fakeDb._all('emailLog').find((l) => l.status === 'failed');
    expect(uncertain.uncertain).toBe(true);
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    const retryKey = sendEmail.mock.calls.at(-1)[0].idempotencyKey;
    expect(keysFirst).toContain(retryKey);
  });

  it('after the maximum attempts a send is parked for review (never retried forever)', async () => {
    sendEmail.mockRejectedValue(new Error('Resend rejected the email (rate_limit, HTTP 429): slow down'));
    for (let i = 0; i < 7; i++) await svc.notifyCampaignLaunch('p1', { now: NOW });
    const logs = fakeDb._all('emailLog');
    expect(logs.every((l) => l.status === 'needs-review')).toBe(true);
    expect(sendEmail.mock.calls.length).toBe(10); // 5 attempts × 2 recipients
  });

  it('a campaign’s recipients are frozen at its first notification: one added later gets nothing for it; one removed is skipped', async () => {
    sendEmail.mockImplementation(async ({ to }) => { if (to === TWO) throw new Error('Resend rejected the email (x, HTTP 500): down'); return {}; });
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    await fakeDb.collection('adminConfig').doc('founderNotifications').update({ recipients: [ONE, 'new.person@example.com'] }); // TWO removed, one added
    sendEmail.mockReset(); sendEmail.mockResolvedValue({});
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(fakeDb._all('emailLog').map((l) => l.status).sort()).toEqual(['sent', 'skipped']);
  });

  it('activity for super-admins shows masked recipients and scrubbed errors, with a problem count', async () => {
    sendEmail.mockImplementation(async ({ to }) => { if (to === ONE) throw new Error(`Resend rejected the email (x, HTTP 422): ${to} refused token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature_part`); return {}; });
    await svc.notifyCampaignLaunch('p1', { now: NOW });
    const a = await svc.getFounderNotificationActivity();
    expect(a.problemCount).toBe(1);
    expect(JSON.stringify(a)).not.toMatch(/founder\.one@|eyJ/);
    expect(a.recent.map((r) => r.recipient).sort()).toEqual([cfg.maskEmail(ONE), cfg.maskEmail(TWO)].sort());
  });
});

describe('triggers', () => {
  it('scheduleFounderNotification runs after the response (Next.js after); a throwing send never escapes', async () => {
    sendEmail.mockRejectedValue(new Error('boom'));
    svc.scheduleFounderNotification('p1', 'record-charge');
    expect(sendEmail).not.toHaveBeenCalled(); // nothing during the request
    expect(afterQueue).toHaveLength(1);
    await expect(afterQueue[0]()).resolves.not.toThrow();
  });
  it('the three web creation routes schedule it after success; the managed route skips test campaigns; the hourly cron sweeps', () => {
    const rc = readFileSync('src/app/api/properties/[id]/record-charge/route.js', 'utf8');
    expect(rc).toContain("scheduleFounderNotification(propertyDoc.id, 'record-charge');");
    expect(readFileSync('src/app/api/properties/promo-create/route.js', 'utf8')).toContain("scheduleFounderNotification(result.propertyId, 'promo-create');");
    expect(readFileSync('src/app/api/properties/managed/route.js', 'utf8')).toContain("if (!result.testCampaign) scheduleFounderNotification(result.propertyId, 'managed');");
    expect(readFileSync('src/app/api/cron/reconcile-property-charges/route.js', 'utf8')).toContain('await sweepFounderNotifications()');
  });
  it('the sweep only looks at the last 24h since switch-on (no retrospective sends)', async () => {
    fakeDb = seed({ extra: {} });
    await fakeDb.collection('properties').doc('old').set({ userId: 'ava', createdAt: new Date('2026-11-20T00:00:00Z') });
    await fakeDb.collection('propertyCharges').doc('old').set({ status: 'pending', totalInc: 200, createdAt: new Date('2026-11-20T00:00:00Z') });
    const r = await svc.sweepFounderNotifications({ now: NOW });
    expect(r.swept).toBe(1); // only p1
    expect(sendEmail.mock.calls.every(([m]) => m.idempotencyKey.includes('__p1__'))).toBe(true);
  });
  it('switched off: the sweep does nothing at all', async () => {
    fakeDb = seed({ config: { enabled: false } });
    expect(await svc.sweepFounderNotifications({ now: NOW })).toEqual({ swept: 0, skipped: 'disabled' });
  });
});

describe('GET/PUT /api/admin/founder-notifications (super-admin only)', () => {
  const call = async (method, uid, body) => {
    const mod = await import('../../src/app/api/admin/founder-notifications/route.js');
    const req = new Request('http://localhost/api/admin/founder-notifications', { method, headers: { ...(uid ? { 'x-test-uid': uid } : {}), 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return mod[method](req);
  };
  it('refuses anyone who is not a super-admin (incl. agents, BSOs, office admins)', async () => {
    expect((await call('GET', null)).status).toBe(401);
    expect((await call('GET', 'officeAdminUser')).status).toBe(403);
    expect((await call('PUT', 'bsoUser', { enabled: false })).status).toBe(403);
  });
  it('super-admin can read and change it; never cached; invalid input is refused', async () => {
    const res = await call('GET', 'boss');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ enabled: true, recipients: [ONE, TWO], maxRecipients: 10 });
    expect((await call('PUT', 'boss', { recipients: ['nope'] })).status).toBe(400);
    expect((await call('PUT', 'boss', { enabled: 'yes' })).status).toBe(400);
    const off = await call('PUT', 'boss', { enabled: false });
    expect((await off.json()).enabled).toBe(false);
  });
});
