import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFakeFirestore } from './helpers/fakeFirestore';

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS' } }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUser: async () => ({}) }) }));
const sendEmail = vi.fn();
vi.mock('../../src/app/api/services/resendService', () => ({ sendEmail: (...a) => sendEmail(...a), sendPropertyReadyEmail: vi.fn() }));
let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));
vi.mock('../../src/app/api/middleware/auth', () => ({
  verifyAdmin: async (req) => {
    const uid = req.headers.get('x-test-uid');
    if (!uid) return { authenticated: false, error: 'Unauthorized', status: 401 };
    return uid === 'boss' ? { authenticated: true, uid } : { authenticated: false, error: 'Forbidden', status: 403 };
  },
}));

const { sendFounderTestEmail, TEST_COOLDOWN_MS } = await import('../../src/app/api/services/founderTestEmail');
const cfg = await import('../../src/app/api/services/founderNotificationConfig');

const ONE = 'founder.one@example.com';
const TWO = 'founder.two@example.com';
const NOW = new Date('2026-11-30T01:00:00Z');
const seed = (config = {}) => createFakeFirestore({
  adminConfig: { founderNotifications: { enabled: true, recipients: [ONE, TWO], enabledFrom: '2026-11-30T00:00:00.000Z', ...config } },
  propertyCharges: { real: { status: 'pending', totalInc: 200, createdAt: new Date('2026-11-30T00:30:00Z') } },
});
const post = async (uid, body) => {
  const { POST } = await import('../../src/app/api/admin/founder-notifications/test/route.js');
  return POST(new Request('http://localhost/x', { method: 'POST', headers: { ...(uid ? { 'x-test-uid': uid } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }));
};

beforeEach(() => { sendEmail.mockReset(); sendEmail.mockImplementation(async ({ to }) => ({ data: { id: `msg-${to.split('@')[0]}` } })); fakeDb = seed(); });

describe('founder TEST email', () => {
  it('only a super-admin can send it', async () => {
    expect((await post(null, { requestId: 'req-abcdef01' })).status).toBe(401);
    expect((await post('agentUser', { requestId: 'req-abcdef01' })).status).toBe(403);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('sends exactly ONE clearly labelled TEST email per recipient, with fictional details only', async () => {
    const res = await post('boss', { requestId: 'req-abcdef01' });
    const out = await res.json();
    expect(res.status).toBe(200);
    expect(out.success).toBe(true);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail.mock.calls.map(([m]) => m.to).sort()).toEqual([ONE, TWO]);
    for (const [m] of sendEmail.mock.calls) {
      expect(m.subject).toBe('[TEST] 💰 Cha-ching! Another $200 Premarket campaign launched!');
      expect(m.html).toContain('TEST EMAIL');
      expect(m.html).toContain('No campaign, charge, invoice or revenue was recorded');
      expect(m.html).toContain('TEST ONLY — 1 Sample Street');
      expect(m.html).toContain('(sample figures)');
      expect(m.text).toContain('TEST EMAIL');
      expect(m.idempotencyKey).toBe(`founder_test__req-abcdef01__${cfg.recipientKey(m.to)}`);
      expect(m.html).not.toContain(ONE); expect(m.html).not.toContain(TWO);
    }
    expect(out.results.map((r) => [r.recipient, r.accepted, r.providerId]).sort()).toEqual([[cfg.maskEmail(ONE), true, 'msg-founder.one'], [cfg.maskEmail(TWO), true, 'msg-founder.two']].sort());
  });

  it('creates no campaign, charge, invoice, founderNotifications or emailLog record; only lastTest (masked) on the config', async () => {
    const before = JSON.stringify(fakeDb._all('propertyCharges'));
    await sendFounderTestEmail({ adminUid: 'boss', requestId: 'req-abcdef01', now: NOW });
    for (const col of ['emailLog', 'founderNotifications', 'properties', 'invoiceRuns', 'invoiceRunItems']) expect(fakeDb._all(col)).toHaveLength(0);
    expect(JSON.stringify(fakeDb._all('propertyCharges'))).toBe(before);
    const conf = fakeDb._get('adminConfig/founderNotifications');
    expect(conf.recipients).toEqual([ONE, TWO]); expect(conf.enabled).toBe(true); // untouched
    expect(conf.lastTest).toMatchObject({ at: NOW.toISOString(), byUid: 'boss', requestId: 'req-abcdef01' });
    expect(JSON.stringify(conf.lastTest)).not.toMatch(/founder\.(one|two)@/);
  });

  it('a double-click / retry of the SAME request reuses the same idempotency keys (provider dedupes); a NEW request within a minute is refused', async () => {
    await sendFounderTestEmail({ adminUid: 'boss', requestId: 'req-abcdef01', now: NOW });
    const keys = sendEmail.mock.calls.map(([m]) => m.idempotencyKey).sort();
    await sendFounderTestEmail({ adminUid: 'boss', requestId: 'req-abcdef01', now: new Date(NOW.getTime() + 5e3) });
    expect(sendEmail.mock.calls.slice(2).map(([m]) => m.idempotencyKey).sort()).toEqual(keys);
    await expect(sendFounderTestEmail({ adminUid: 'boss', requestId: 'req-zzzzzz99', now: new Date(NOW.getTime() + 10e3) })).rejects.toMatchObject({ status: 429 });
    // the cooldown runs from the most recent send (the retry at +5s)
    await expect(sendFounderTestEmail({ adminUid: 'boss', requestId: 'req-zzzzzz99', now: new Date(NOW.getTime() + 5e3 + TEST_COOLDOWN_MS + 1) })).resolves.toBeTruthy();
  });

  it('a failure for one recipient is reported (address scrubbed) while the other is accepted', async () => {
    sendEmail.mockImplementation(async ({ to }) => { if (to === TWO) throw new Error(`Resend rejected the email (validation_error, HTTP 422): ${to} is invalid`); return { data: { id: 'ok-1' } }; });
    const r = await sendFounderTestEmail({ adminUid: 'boss', requestId: 'req-abcdef02', now: NOW });
    const bad = r.results.find((x) => !x.accepted);
    expect(r.results.filter((x) => x.accepted)).toHaveLength(1);
    expect(bad.error).toContain('422');
    expect(bad.error).not.toContain(TWO);
  });

  it('on a preview deployment (email suppressed) it is reported as not accepted', async () => {
    sendEmail.mockResolvedValue({ data: null, error: null, suppressed: true });
    const r = await sendFounderTestEmail({ adminUid: 'boss', requestId: 'req-abcdef03', now: NOW });
    expect(r.results.every((x) => x.accepted === false && x.suppressed === true)).toBe(true);
  });

  it('refuses without saved recipients or with an invalid request id', async () => {
    fakeDb = seed({ recipients: [] });
    expect((await post('boss', { requestId: 'req-abcdef01' })).status).toBe(400);
    fakeDb = seed();
    expect((await post('boss', { requestId: 'x' })).status).toBe(400);
    expect((await post('boss', {})).status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('saving the settings afterwards keeps the last test result', async () => {
    await sendFounderTestEmail({ adminUid: 'boss', requestId: 'req-abcdef01', now: NOW });
    await cfg.updateFounderNotificationConfig({ recipients: [ONE, TWO] }, { adminUid: 'boss', now: NOW });
    expect((await cfg.getFounderNotificationConfig()).lastTest).toMatchObject({ requestId: 'req-abcdef01' });
  });
});
