import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createFakeFirestore } from './helpers/fakeFirestore';

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS' } }));
let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));
vi.mock('../../src/app/api/middleware/auth', () => ({
  verifyAuth: async (req) => {
    const uid = req.headers.get('x-test-uid');
    return uid ? { authenticated: true, uid } : { authenticated: false, error: 'Unauthorized', status: 401 };
  },
}));

const { PROMOTIONS, HPH_OFFICE_ID, PROMO_MESSAGES, isPromotionActive, hasEligiblePromotionForAgent, resolvePromotion, checkPromotionForAgent } =
  await import('../../src/app/api/services/promotions');

const OTHER = 'otherOffice';
const BEFORE_END = Date.parse('2026-11-20T10:00:00+10:00');
const AT_END = PROMOTIONS.HPHNOVEMBER.endsAtMs;
const seed = () => createFakeFirestore({
  officeAdminInfo: {
    [HPH_OFFICE_ID]: { status: 'active', officeAdminUids: ['admin1'], bsoUids: ['bso1'] },
    [OTHER]: { status: 'active', officeAdminUids: ['otherAdmin'] },
    paused: { status: 'suspended' },
  },
  users: {
    agentA: { officeId: HPH_OFFICE_ID, agent: true, firstName: 'Ann', lastName: 'Agent' },
    agentUsed: { officeId: HPH_OFFICE_ID, agent: true },
    agentOther: { officeId: OTHER, agent: true },
    agentPaused: { officeId: 'paused', agent: true },
    agentDisabled: { officeId: HPH_OFFICE_ID, agent: true, disabled: true },
    notAgent: { officeId: HPH_OFFICE_ID },
    bso1: { officeId: HPH_OFFICE_ID, roles: ['bso'] },
    admin1: { officeId: HPH_OFFICE_ID },
    otherAdmin: { officeId: OTHER },
  },
  promoRedemptions: { HPHNOVEMBER_agentUsed: { code: 'HPHNOVEMBER', agentUid: 'agentUsed' } },
});

beforeEach(() => { fakeDb = seed(); });
afterEach(() => { vi.useRealTimers(); });

describe('isPromotionActive — generic, for any promotion', () => {
  it('runs from the optional start (inclusive) to the end (exclusive)', () => {
    const p = { code: 'FUTURE', startsAtMs: 1000, endsAtMs: 2000 };
    expect(isPromotionActive(p, 999)).toBe(false);
    expect(isPromotionActive(p, 1000)).toBe(true);
    expect(isPromotionActive(p, 1999)).toBe(true);
    expect(isPromotionActive(p, 2000)).toBe(false);
    expect(isPromotionActive({ code: 'NOSTART', endsAtMs: 2000 }, 0)).toBe(true);
    expect(isPromotionActive({ code: 'BROKEN' }, 0)).toBe(false);
  });
  it('HPHNOVEMBER is no longer active (expired 30 Nov 2026 00:00 Queensland time)', () => {
    expect(isPromotionActive(PROMOTIONS.HPHNOVEMBER, AT_END - 1)).toBe(true);
    expect(isPromotionActive(PROMOTIONS.HPHNOVEMBER, AT_END)).toBe(false);
    expect(isPromotionActive(PROMOTIONS.HPHNOVEMBER, Date.now())).toBe(false);
  });
});

describe('hasEligiblePromotionForAgent — yes/no only', () => {
  it('after HPHNOVEMBER expired: no promotion is available to anyone', async () => {
    for (const ownerUid of ['agentA', 'agentUsed', 'agentOther']) {
      expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid, now: AT_END })).toBe(false);
    }
  });
  it('with nothing running it reads nothing at all', async () => {
    const spy = vi.spyOn(fakeDb, 'collection');
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'agentA', now: AT_END })).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });
  it('while running: only an eligible agent of an eligible, active office who has not used it', async () => {
    const now = BEFORE_END;
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'agentA', now })).toBe(true);
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'agentUsed', now })).toBe(false); // already redeemed
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'agentOther', now })).toBe(false); // other office
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'agentPaused', now })).toBe(false); // office not active
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'agentDisabled', now })).toBe(false); // unusable account
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'notAgent', now })).toBe(false); // not an agent
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'nobody', now })).toBe(false);
  });
  it('a FUTURE promotion makes the field appear by itself once it starts, and disappear when it ends', async () => {
    const promotions = { FUTUREPROMO: { code: 'FUTUREPROMO', officeIds: [OTHER], startsAtMs: 5_000_000, endsAtMs: 6_000_000, endsLabel: 'x', exclusionReason: 'x' } };
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'agentOther', now: 4_999_999, promotions })).toBe(false);
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'agentOther', now: 5_000_000, promotions })).toBe(true);
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'agentA', now: 5_000_000, promotions })).toBe(false); // not its office
    expect(await hasEligiblePromotionForAgent(fakeDb, { ownerUid: 'agentOther', now: 6_000_000, promotions })).toBe(false);
  });
});

describe('existing validation is unchanged', () => {
  it('the expired code is still refused, before and inside creation (same messages as before)', async () => {
    expect(() => resolvePromotion('HPHNOVEMBER', AT_END)).toThrow(PROMO_MESSAGES.expired(PROMOTIONS.HPHNOVEMBER));
    await expect(checkPromotionForAgent(fakeDb, { code: 'hphnovember', ownerUid: 'agentA', now: AT_END })).rejects.toMatchObject({ reason: 'expired', status: 400 });
    await expect(checkPromotionForAgent(fakeDb, { code: 'HPHNOVEMBER', ownerUid: 'agentUsed', now: BEFORE_END })).rejects.toMatchObject({ reason: 'already-redeemed', status: 409 });
    await expect(checkPromotionForAgent(fakeDb, { code: 'HPHNOVEMBER', ownerUid: 'agentOther', now: BEFORE_END })).rejects.toMatchObject({ reason: 'not-eligible', status: 403 });
    const ok = await checkPromotionForAgent(fakeDb, { code: 'HPHNOVEMBER', ownerUid: 'agentA', now: BEFORE_END });
    expect(ok.promo.code).toBe('HPHNOVEMBER');
  });
  it('the retrospective (super-admin) path still evaluates eligibility at the campaign creation time', async () => {
    // retroPromotion calls checkPromotionForAgent with now = the campaign's createdAt (unchanged behaviour)
    await expect(checkPromotionForAgent(fakeDb, { code: 'HPHNOVEMBER', ownerUid: 'agentA', now: AT_END - 1 })).resolves.toBeTruthy();
  });
});

describe('GET /api/promo/availability', () => {
  const get = async (uid, ownerUid) => {
    const { GET } = await import('../../src/app/api/promo/availability/route.js');
    const url = `http://localhost/api/promo/availability${ownerUid ? `?ownerUid=${ownerUid}` : ''}`;
    return GET(new Request(url, { headers: uid ? { 'x-test-uid': uid } : {} }));
  };

  it('requires sign-in', async () => {
    expect((await get(null)).status).toBe(401);
  });

  it('now (HPHNOVEMBER expired): { available: false } for agents, BSOs and office admins alike; never cached', async () => {
    for (const [uid, owner] of [['agentA'], ['bso1', 'agentA'], ['admin1', 'agentA'], ['admin1', 'agentUsed']]) {
      const res = await get(uid, owner);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ available: false });
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('while a promotion runs: true for an eligible agent, false once used; only a boolean, never a code', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(BEFORE_END));
    const res = await get('bso1', 'agentA');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ available: true });
    expect(text).not.toMatch(/HPHNOVEMBER|NOVEMBER|code|ends/i);
    expect(await (await get('admin1', 'agentUsed')).json()).toEqual({ available: false });
    expect(await (await get('agentA')).json()).toEqual({ available: true }); // an agent for themself
  });

  it('never confirms anything about agents outside the caller’s office (same 404 as /api/promo/check)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(BEFORE_END));
    const res = await get('otherAdmin', 'agentA');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Agent not found' });
    expect((await get('agentUsed', 'agentA')).status).toBe(404); // an agent can't ask about a colleague
  });
});

describe('Add Property page wiring', () => {
  const add = readFileSync('src/app/dashboard/add/page.js', 'utf8');
  it('shows the promo field only while a promotion is available to the selling agent (agent, BSO, office admin)', () => {
    expect(add).toContain("import { usePromoAvailability } from '../../hooks/usePromoAvailability';");
    expect(add).toContain('userUid: user?.uid, ownerUid, needsOwner: isBsoCreator, ready: assignableLoaded || assignableFailed,');
    expect(add).toContain('{!testCampaign && promoAvailable && (');
    expect(add).toContain("useEffect(() => { if (!promoAvailable) { setPromo(PROMO_IDLE); setPromoInput(''); ownPromoRequestId.current = null; } }, [promoAvailable]);");
  });
  it('never hardcodes a promotion: no code name appears on the page', () => {
    expect(add).not.toMatch(/HPHNOVEMBER/);
    expect(readFileSync('src/app/hooks/usePromoAvailability.js', 'utf8')).not.toMatch(/HPHNOVEMBER/);
    expect(readFileSync('src/app/api/promo/availability/route.js', 'utf8')).not.toMatch(/HPHNOVEMBER/);
  });
  it('the paid-campaign fee notice is untouched (shows the office price, e.g. $199 for HPH, whenever no code is applied)', () => {
    expect(add).toContain("step === STEPS.TERMS && !promoApplied && !retailFailed && retail.state === 'retail'");
  });
});
