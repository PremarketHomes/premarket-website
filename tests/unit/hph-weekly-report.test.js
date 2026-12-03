import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createFakeFirestore } from './helpers/fakeFirestore';

const APPROVED = 'approved.person@example.com';
vi.mock('../../src/app/api/services/hphWeeklyRecipient', async () => ({
  APPROVED_RECIPIENT_SHA256: (await import('node:crypto')).createHash('sha256').update('approved.person@example.com').digest('hex'),
}));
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
  verifyCron: (req) => (req.headers.get('authorization') === 'Bearer cron-secret' ? { authenticated: true } : { authenticated: false, error: 'Unauthorized', status: 401 }),
}));

const time = await import('../../src/app/api/services/hphWeeklyTime');
const figs = await import('../../src/app/api/services/hphWeeklyFigures');
const data = await import('../../src/app/api/services/hphWeeklyData');
const tpl = await import('../../src/app/api/services/hphWeeklyEmail');
const cfg = await import('../../src/app/api/services/hphWeeklyConfig');
const del = await import('../../src/app/api/services/hphWeeklyDelivery');
const recipientModule = await import('../../src/app/api/services/hphWeeklyRecipient');
const admin = await import('../../src/app/api/admin/hph-weekly-report/route');
const test = await import('../../src/app/api/admin/hph-weekly-report/test/route');
const preview = await import('../../src/app/api/admin/hph-weekly-report/preview/route');
const cron = await import('../../src/app/api/cron/hph-weekly-report/route');

const HPH = figs.HPH_OFFICE_ID;
const NOW = new Date('2026-12-02T22:00:00Z'); // Thursday 3 December 2026, 8:00am Brisbane
const H = 3600e3;
const D = 24 * H;
const ago = (ms) => new Date(NOW.getTime() - ms);
const noSleep = async () => {};

/* ── fixture: a small HPH office ── */
function seed({ config, pricing = { retailCampaignPrice: 199, retailCampaignPayer: 'agent_or_vendor' } } = {}) {
  const users = {
    ava: { firstName: 'Ava', lastName: 'Agent', officeId: HPH, agent: true },
    ben: { firstName: 'Ben', lastName: 'Broker', officeId: HPH, agent: true },
    cat: { firstName: 'Cat', lastName: 'Seller', officeId: HPH, agent: true },
    dan: { firstName: 'Dan', lastName: 'Fourth', officeId: HPH, agent: true },
    eve: { firstName: 'Eve', lastName: 'Fifth', officeId: HPH, agent: true },
    fay: { firstName: 'Fay', lastName: 'Sixth', officeId: HPH, agent: true },
    gus: { firstName: 'Gus', lastName: 'Seventh', officeId: HPH, agent: true },
    hal: { firstName: 'Hal', lastName: 'Eighth', officeId: HPH, agent: true },
    bea: { firstName: 'Bea', lastName: 'Bso', officeId: HPH },
    zed: { firstName: 'Zed', lastName: 'Elsewhere', officeId: 'other-office', agent: true },
  };
  const prop = (userId, created, address, extra = {}) => ({ userId, createdAt: created, formattedAddress: `${address}, Australia`, imageUrls: [], ...extra });
  const properties = {
    p1: prop('ava', ago(3 * D), '1 Alpha St, Robina QLD 4226', { price: '1,000,000', imageUrls: ['https://premarketvideos.b-cdn.net/p1.jpg'] }),
    p2: prop('ben', ago(20 * D), '2 Beta Rd, Varsity Lakes QLD 4227', { price: 900000, imageUrls: ['http://insecure.example/p2.jpg'] }),
    p3: prop('cat', ago(2 * D), '3 Gamma Ct, Burleigh Heads QLD 4220', { price: 'Offers over $1.2M' }),
    p4: prop('ava', ago(10 * D), '4 Delta Dr, Robina QLD 4226', { price: 800000 }),
    pStaff: prop('bea', ago(5 * D), '5 Staff St, Robina QLD 4226', { price: 700000 }),
    pAssigned: prop('bea', ago(12 * D), '6 Assigned Ave, Robina QLD 4226', { agentId: 'roster-1', agentName: 'Cat  Seller' }),
    pTest: prop('ava', ago(4 * D), '7 Test Tce, Melbourne VIC 3000'),
    pHidden: prop('ben', ago(4 * D), '8 Hidden Hwy, Robina QLD 4226', { hidden: true }),
    pPre: prop('ben', new Date('2026-10-01T00:00:00Z'), '9 Early Esp, Hope Island QLD 4212'),
    pHeld: prop('cat', ago(4 * D), '10 Held Rd, Robina QLD 4226'),
    pD: prop('dan', ago(30 * D), '11 Dee St, Mudgeeraba QLD 4213'),
    pE: prop('eve', ago(5 * D), '12 Eee St, Tugun QLD 4224'),
    pF: prop('fay', ago(25 * D), '13 Eff St, Elanora QLD 4221'),
    pG: prop('gus', ago(25 * D), '14 Gee St, Ashmore QLD 4214'),
    pH: prop('hal', ago(1 * D), '15 Aitch St, Miami QLD 4220'),
    pZ: prop('zed', ago(2 * D), '16 Zed St, Sydney NSW 2000'),
  };
  const offers = {};
  let n = 0;
  const add = (propertyId, createdAt, extra) => { offers[`o${(n += 1)}`] = { type: 'opinion', propertyId, createdAt, sessionId: `s${n}`, ...extra }; };
  const priced = (pid, amounts, start, stepMs = 20 * 60e3) => amounts.forEach((a, i) => add(pid, new Date(start.getTime() + i * stepMs), { offerAmount: a }));
  // p1: 8 price opinions this week (2 at the slider floor, 1 at the ceiling), 1 registration with a buyer's details, 1 excluded
  priced('p1', [750000, 750000, 900000, 950000, 1000000, 1050000, 1100000, 1250000], new Date(ago(2 * D).getTime() + 3 * 60e3));
  add('p1', ago(1 * D), { serious: true, buyerName: 'SECRET BUYER', buyerEmail: 'buyer@secret.test', buyerPhone: '0400 000 000' });
  add('p1', ago(1 * D), { offerAmount: 2000000, reportExclusion: { excluded: true, kind: 'test' } });
  priced('p2', [800000, 810000, 820000, 830000, 840000, 850000], ago(3 * D)); // 6 this week
  priced('p2', [860000, 870000, 880000], ago(15 * D)); // 3 earlier
  priced('p3', [1100000, 1150000, 1200000], ago(1 * D));
  priced('p4', [700000, 720000, 740000, 760000, 780000, 800000], ago(4 * D)); // 6 this week, same agent as p1
  priced('pStaff', [1, 2, 3, 4, 5].map((x) => 700000 + x * 1000), ago(2 * D));
  priced('pAssigned', [500000], ago(9 * D));
  priced('pTest', [1, 2, 3, 4, 5].map((x) => x * 100000), ago(2 * D));
  priced('pHidden', [1, 2, 3, 4, 5].map((x) => x * 100000), ago(2 * D));
  priced('pPre', [1, 2, 3, 4, 5].map((x) => x * 100000), new Date('2026-10-05T00:00:00Z'));
  priced('pHeld', [600000, 610000, 620000, 630000], ago(3 * D));
  priced('pD', [1, 2, 3].map((x) => x * 100000), ago(20 * D));
  priced('pE', [1, 2].map((x) => x * 100000), ago(4 * D));
  priced('pF', [1, 2].map((x) => x * 100000), ago(20 * D));
  priced('pG', [100000], ago(20 * D));
  priced('pH', [100000], ago(12 * H));
  priced('pZ', [1, 2, 3, 4, 5, 6].map((x) => x * 100000), ago(1 * D));
  const propertyViews = {};
  let v = 0;
  const views = (propertyId, count, start, stepMs, extra = {}) => { for (let i = 0; i < count; i += 1) propertyViews[`v${(v += 1)}`] = { propertyId, timestamp: new Date(start.getTime() + i * stepMs), ...extra }; };
  views('p1', 12, ago(2 * D), 30e3); // a surge: 12 views in 6 minutes
  views('p1', 28, ago(1.5 * D), 30 * 60e3);
  views('p1', 3, ago(1.5 * D), 60e3, { scannerSuspected: true }); // ignored
  views('p2', 60, ago(3 * D), 20 * 60e3);
  views('p2', 20, ago(16 * D), 20 * 60e3);
  views('p3', 15, ago(1.2 * D), 30 * 60e3);
  views('p4', 30, ago(4.2 * D), 20 * 60e3);
  for (const [pid, c] of [['pD', 30], ['pE', 20], ['pF', 25], ['pG', 10], ['pH', 5], ['pHeld', 10], ['pAssigned', 8]]) views(pid, c, ago(6 * D), 60 * 60e3);
  return createFakeFirestore({
    users,
    officeAdminInfo: { [HPH]: { bsoUids: ['bea'], officeAdminUids: [], ...pricing } },
    propertyCharges: { c1: { officeId: HPH, propertyId: 'pTest', testCampaign: true, status: 'excluded' }, c2: { officeId: HPH, propertyId: 'p1', status: 'pending', totalInc: 199 } },
    properties: Object.fromEntries(Object.entries(properties).map(([id, p]) => [id, { ...p, stats: { views: Object.values(propertyViews).filter((x) => x.propertyId === id && !x.scannerSuspected).length } }])),
    offers,
    propertyViews,
    settings: { invoicing: { cronEnabled: false, pricePerListing: 200 } },
    adminConfig: {
      founderNotifications: { enabled: true, recipients: ['founder@example.com'] },
      ...(config ? { hphWeeklyReport: config } : {}),
    },
  });
}
// Firestore transactions are serialisable; the in-memory fake is not, so concurrent tests serialise it the same way.
function serialiseTransactions(db) {
  let chain = Promise.resolve();
  const run = db.runTransaction;
  db.runTransaction = (fn) => { const p = chain.then(() => run(fn)); chain = p.catch(() => {}); return p; };
  return db;
}
const OPTS = { opinionHolds: { pHeld: 'checking' }, featuredHistory: [], leaderboardExclusions: {} };
async function figuresFor(db = seed(), opts = OPTS, now = NOW) {
  return figs.computeHphWeeklyFigures(await data.loadHphSnapshot(db, { now }), opts);
}

// No network in unit tests: every photo check while building the report answers from this stub.
const imageOk = () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
const fetchMock = vi.fn(async () => imageOk());

beforeEach(() => {
  sendEmail.mockReset();
  sendEmail.mockResolvedValue({ data: { id: 're_123' } });
  fakeDb = seed({ config: { enabled: true, recipient: APPROVED } });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => imageOk());
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.CRON_SECRET;
});

/* ───────────────────────── Brisbane time ───────────────────────── */
describe('Brisbane time', () => {
  const TZ = process.env.TZ;
  afterEach(() => { process.env.TZ = TZ; });

  it('finds Thursday 8am Brisbane whatever the server time zone', () => {
    for (const tz of ['UTC', 'America/New_York', 'Europe/London', 'Australia/Sydney', 'Pacific/Auckland']) {
      process.env.TZ = tz;
      expect(time.brisbaneParts(new Date('2026-12-02T22:00:00Z'))).toMatchObject({ weekday: 'Thu', hour: 8, minute: 0, dateKey: '2026-12-03' });
      expect(time.isDeliveryWindow(new Date('2026-12-02T21:59:59Z'))).toBe(false);
      expect(time.isDeliveryWindow(new Date('2026-12-02T22:00:00Z'))).toBe(true);
      expect(time.isDeliveryWindow(new Date('2026-12-02T22:59:59Z'))).toBe(true);
      expect(time.isDeliveryWindow(new Date('2026-12-02T23:00:00Z'))).toBe(false);
      expect(time.isDeliveryWindow(new Date('2026-12-03T22:00:00Z'))).toBe(false); // Friday 8am
      // Sydney/Melbourne daylight saving (Oct–Apr) does not move it: still 22:00 UTC on Wednesday, in January too
      expect(time.brisbaneParts(new Date('2027-01-06T22:00:00Z'))).toMatchObject({ weekday: 'Thu', hour: 8 });
      expect(time.brisbaneParts(new Date('2027-07-07T22:00:00Z'))).toMatchObject({ weekday: 'Thu', hour: 8 });
    }
  });

  it('every cron firing in vercel.json falls inside the delivery hour', () => {
    const crons = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')).crons;
    const job = crons.find((c) => c.path === '/api/cron/hph-weekly-report');
    expect(job.schedule).toBe('0,15,30,45 22 * * 3');
    const [mins, hour, , , dow] = job.schedule.split(' ');
    expect(dow).toBe('3');
    for (const m of mins.split(',')) {
      const fire = new Date(`2026-12-02T${hour}:${m.padStart(2, '0')}:00Z`); // a Wednesday in UTC
      expect(fire.getUTCDay()).toBe(3);
      expect(time.isDeliveryWindow(fire)).toBe(true);
    }
  });

  it('dates, edition numbers and the next delivery', () => {
    expect(time.longDate('2026-12-03')).toBe('3 December 2026');
    expect(time.editionNumber('2026-12-03')).toBe(2);
    expect(time.editionNumber('2026-12-10')).toBe(3);
    expect(time.nextDeliveryAt(new Date('2026-12-02T06:00:00Z')).toISOString()).toBe('2026-12-02T22:00:00.000Z');
    expect(time.nextDeliveryAt(new Date('2026-12-02T22:30:00Z')).toISOString()).toBe('2026-12-02T22:00:00.000Z');
    expect(time.nextDeliveryAt(new Date('2026-12-02T23:30:00Z')).toISOString()).toBe('2026-12-09T22:00:00.000Z');
    expect(time.nextDeliveryAt(new Date('2026-11-20T00:00:00Z')).toISOString()).toBe('2026-12-02T22:00:00.000Z'); // never before 3 Dec
  });
});

/* ───────────────────────── figures ───────────────────────── */
describe('figures', () => {
  it('reads only HPH data and never selects buyer identity', async () => {
    const snap = await data.loadHphSnapshot(seed(), { now: NOW });
    const json = JSON.stringify(snap);
    expect(json).not.toMatch(/SECRET BUYER|buyer@secret\.test|0400 000 000|sessionId|"s\d+"/);
    expect(snap.properties.map((p) => p.id)).not.toContain('pZ'); // another office
    expect(snap.views.length).toBe(Object.values(seed()._all('propertyViews')).filter((x) => x.propertyId !== 'pZ' && !x.scannerSuspected).length);
  });

  it('totals, exclusions and holds follow the approved counting rules', async () => {
    const f = await figuresFor();
    expect(f.totals).toEqual({
      priceOpinions: 14 + 9 + 4 + 3 + 2 + 2 + 1 + 1, // test, hidden, staff, pre-launch and held opinions, the excluded one and registrations: not counted
      views: f.totals.views, registrations: 1, seriousBuyers: 1, agentsOnBoard: 8, agentsWithCampaigns: 8, campaigns: 11, newAgentsThisWeek: 2,
    });
    expect(f.week).toMatchObject({ priceOpinions: 8 + 6 + 3 + 6 + 2 + 1, newCampaigns: 5, registrations: 1, newSeriousBuyers: 1 }); // p1, p3, pE, pH, pHeld
    expect(Object.fromEntries(f.leftOut.map((x) => [x.id, x.reason]))).toEqual({
      pStaff: 'owned by HPH staff', pTest: 'test campaign', pHidden: 'hidden', pPre: 'created before HPH launched on Premarket',
    });
    expect(f.held).toEqual([expect.objectContaining({ id: 'pHeld', reason: 'checking' })]);
  });

  it('ranks the leaderboard by price opinions, then conversion, then views, combining campaigns', async () => {
    const f = await figuresFor();
    expect(f.leaderboard.map((g) => [g.rank, g.agent, g.priceOpinions])).toEqual([
      [1, 'Ava Agent', 14], [2, 'Ben Broker', 9], [3, 'Cat Seller', 4], [4, 'Dan Fourth', 3],
      [5, 'Eve Fifth', 2], [6, 'Fay Sixth', 2], [7, 'Hal Eighth', 1], [8, 'Gus Seventh', 1],
    ]);
    const ava = f.leaderboard[0];
    expect(ava.campaigns).toEqual(['1 Alpha St, Robina', '4 Delta Dr, Robina']);
    expect(ava.conversionPct).toBe(Math.round((1000 * 14) / ava.views) / 10);
    expect(f.leaderboard.find((g) => g.agent === 'Cat Seller').campaigns).toContain('6 Assigned Ave, Robina'); // roster-assigned listing
    expect(f.leaderboard.filter((g) => g.newThisWeek).map((g) => g.agent)).toEqual(['Eve Fifth', 'Hal Eighth']);
  });

  it('picks the two strongest campaigns of the week from different agents, with verified facts', async () => {
    const f = await figuresFor();
    expect(f.featured.map((c) => c.id)).toEqual(['p1', 'p2']); // p4 qualifies but Ava is already featured
    const [a, b] = f.featured;
    expect(a).toMatchObject({ agent: 'Ava Agent', firstName: 'Ava', views: 40, priceOpinions: 8, weekPriceOpinions: 8, registrations: 1, listedPrice: 1000000, imageUrl: 'https://premarketvideos.b-cdn.net/p1.jpg' });
    expect(a.medianOpinion).toBe(975000);
    expect(a.limits).toMatchObject({ sliderMin: 750000, sliderMax: 1250000, atFloor: 2, atCeiling: 1, medianAffectedByLimits: false });
    expect(a.surge).toMatchObject({ firstOpinionMinutes: 3 });
    expect(b).toMatchObject({ agent: 'Ben Broker', priceOpinions: 9, weekPriceOpinions: 6, listedPrice: 900000, imageUrl: null, medianOpinion: 840000 });
    expect(f.flags).toEqual([]);
  });

  it('never features a campaign twice, and flags (never invents) a thin week', async () => {
    let f = await figuresFor(seed(), { ...OPTS, featuredHistory: ['p1'] });
    expect(f.featured.map((c) => c.id)).toEqual(['p4', 'p2']); // Ava's other campaign is now eligible
    f = await figuresFor(seed(), { ...OPTS, featuredHistory: ['p1', 'p4'] });
    expect(f.featured.map((c) => c.id)).toEqual(['p2']);
    expect(f.flags.map((x) => x.code)).toEqual(['insufficient-case-studies']);
    f = await figuresFor(seed(), { ...OPTS, featuredHistory: ['p1', 'p2', 'p4'] });
    expect(f.featured).toEqual([]);
    expect(f.flags[0].message).toMatch(/no case study/);
  });

  // Extra serious registrations on top of the fixture (p1 already has one, from buyer@secret.test, 1 day ago).
  const withRegistrations = (list) => {
    const db = seed();
    list.forEach((r, i) => db._store.set(`offers/r${i + 1}`, { type: 'opinion', serious: true, buyerName: 'SECRET BUYER', ...r }));
    return db;
  };

  it('counts serious buyers with the app’s definition, each buyer once, and never with their identity', async () => {
    const db = withRegistrations([
      { propertyId: 'p1', createdAt: ago(2 * H), buyerEmail: ' Buyer@Secret.TEST ' }, // the same buyer again, same campaign
      { propertyId: 'p2', createdAt: ago(3 * H), buyerPhone: '+61 400 000 000' }, // the same buyer (same mobile), another campaign
      { propertyId: 'p2', createdAt: ago(10 * D), userId: 'acct-1', buyerEmail: 'two@secret.test' }, // a second buyer, before this week...
      { propertyId: 'p3', createdAt: ago(1 * H), userId: 'acct-1' }, // ...who registers again this week (same account): not new
      { propertyId: 'p3', createdAt: ago(5 * H), offerAmount: 1180000, sessionId: 'old', buyerEmail: 'three@secret.test' }, // an older combined record: still a serious buyer (and a price opinion)
      { propertyId: 'p3', createdAt: ago(4 * H), buyerEmail: 'four@secret.test', reportExclusion: { excluded: true, kind: 'test' } }, // excluded by Premarket
      { propertyId: 'pTest', createdAt: ago(4 * H), buyerEmail: 'five@secret.test' }, // a test campaign
      { propertyId: 'pHeld', createdAt: ago(4 * H), buyerEmail: 'six@secret.test' }, // a held campaign
      { propertyId: 'p4', createdAt: ago(6 * H) }, // no contact details at all: can't be matched, so its own buyer
    ]);
    const snap = await data.loadHphSnapshot(db, { now: NOW });
    expect(JSON.stringify(snap)).not.toMatch(/SECRET BUYER|secret\.test|0400 000 000|\+61 400|acct-1|"old"/);
    expect(new Set(snap.opinions.filter((o) => o.serious).map((o) => o.buyerRef)).size).toBe(7); // 10 serious records, 7 buyers
    const f = figs.computeHphWeeklyFigures(snap, OPTS);
    // since launch (test, held and excluded left out): 7 registrations from 4 buyers (buyer@secret ×3, acct-1 ×2, three@,
    // the unmatched one)
    expect(f.totals).toMatchObject({ registrations: 7, seriousBuyers: 4 });
    // this week: 6 registrations; new buyers = buyer@secret, three@, the unmatched one (acct-1 first registered 10 days ago)
    expect(f.week).toMatchObject({ registrations: 6, newSeriousBuyers: 3 });
    const p = (id) => figs.computeHphWeeklyFigures(snap, { ...OPTS, featuredHistory: [], minCaseStudyOpinions: 1 }).featured.find((c) => c.id === id);
    expect(p('p1')).toMatchObject({ registrations: 2, seriousBuyers: 1, weekRegistrations: 2, weekSeriousBuyers: 1 });
    expect(f.totals.priceOpinions).toBe(36 + 1); // the older combined record's price counts as a price opinion, as in the app
    const out = JSON.stringify(f);
    expect(out).not.toMatch(/SECRET BUYER|secret\.test|acct-1|buyerRef|"b\d+"/);
    expect(buyerRefsOf(['u:a', 'e:x'], ['e:x'], ['p:1'], [], ['p:1', 'u:b'], ['u:b'])).toEqual(['b1', 'b1', 'b2', 'b3', 'b2', 'b2']);
  });
  const buyerRefsOf = (...lists) => data.buyerRefs(lists);

  it('reads a buyer’s account, email and phone only as matching keys', () => {
    expect(data.buyerIdentifiers({ userId: ' u1 ', buyerEmail: ' A@B.com ', buyerPhone: '(04) 1234-5678' })).toEqual(['u:u1', 'e:a@b.com', 'p:412345678']);
    expect(data.buyerIdentifiers({ buyerPhone: '+61 412 345 678' })).toEqual(['p:412345678']);
    expect(data.buyerIdentifiers({ buyerPhone: '1234', buyerName: 'X' })).toEqual([]); // too short to match; names are never used
  });

  it('features the campaigns that identified serious buyers first, then the most price opinions, conversion and speed', async () => {
    // p2 (Ben, 6 price opinions this week) gets two serious buyers this week; p1 (Ava, 8) has one
    let f = await figuresFor(withRegistrations([
      { propertyId: 'p2', createdAt: ago(2 * H), buyerEmail: 'a@x.test' },
      { propertyId: 'p2', createdAt: ago(3 * H), buyerEmail: 'b@x.test' },
    ]));
    expect(f.featured.map((c) => [c.id, c.weekSeriousBuyers, c.weekPriceOpinions])).toEqual([['p2', 2, 6], ['p1', 1, 8]]);
    expect(f.featuredSeriousBuyers).toBe(3);
    // one each: price opinions decide (p1 has 8, p2 has 6)
    f = await figuresFor(withRegistrations([{ propertyId: 'p2', createdAt: ago(2 * H), buyerEmail: 'a@x.test' }]));
    expect(f.featured.map((c) => c.id)).toEqual(['p1', 'p2']);
    // the same buyer on both campaigns counts once between them
    f = await figuresFor(withRegistrations([{ propertyId: 'p2', createdAt: ago(2 * H), buyerEmail: 'buyer@secret.test' }]));
    expect(f.featuredSeriousBuyers).toBe(1);
    // a registration from before this week doesn't help this week's selection, and still needs 5 price opinions this week
    f = await figuresFor(withRegistrations([
      { propertyId: 'p2', createdAt: ago(9 * D), buyerEmail: 'a@x.test' },
      { propertyId: 'p3', createdAt: ago(2 * H), buyerEmail: 'c@x.test' }, // p3 has only 3 price opinions
    ]));
    expect(f.featured.map((c) => c.id)).toEqual(['p1', 'p2']);
  });

  it('withholds a median that the slider limits could move, and any median below 3 opinions', () => {
    const p = { price: 1000000 };
    expect(figs.sliderLimits(p, [750000, 750000, 750000, 900000, 1000000]).medianAffectedByLimits).toBe(true);
    expect(figs.sliderLimits(p, [750000, 750000, 900000, 950000, 1000000]).medianAffectedByLimits).toBe(false);
    expect(figs.sliderLimits(p, [750000, 800000]).medianAffectedByLimits).toBe(false); // no median at all below 3
    expect(figs.median([1, 2, 3, 4])).toBe(2.5);
  });

  it('only treats a clean single number as the listed price', () => {
    expect(figs.singlePrice({ price: '1,250,000' })).toBe(1250000);
    expect(figs.singlePrice({ price: '$1,250,000' })).toBe(1250000);
    expect(figs.singlePrice({ price: 1250000 })).toBe(1250000);
    expect(figs.singlePrice({ price: 'Offers over $1.2M' })).toBeNull();
    expect(figs.singlePrice({ price: '1.2M' })).toBeNull();
    expect(figs.singlePrice({ price: 1250000, showPriceRange: true })).toBeNull();
    expect(figs.singlePrice({ price: 1250000, toPrice: 1300000 })).toBeNull();
    expect(figs.singlePrice({ price: 0 })).toBeNull();
    expect(figs.shortAddress('68 Azzurra Dr, Varsity Lakes QLD 4227, Australia')).toBe('68 Azzurra Dr, Varsity Lakes');
  });
});

/* ───────────────────────── the email ───────────────────────── */
describe('email', () => {
  const imgs = (html) => [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);

  it('has the approved subject and structure, and no promotion or confidence wording', async () => {
    const f = await figuresFor();
    const e = tpl.buildHphWeeklyEmail(f, { dateKey: '2026-12-03' });
    expect(e.subject).toBe('THE POWER OF PREMARKET | HPH Weekly Update | 3 December 2026');
    expect(tpl.buildHphWeeklyEmail(f, { dateKey: '2026-12-03', test: true }).subject).toBe('[TEST] THE POWER OF PREMARKET | HPH Weekly Update | 3 December 2026');
    for (const s of ['EDITION 2', 'THE WEEKLY HPH LEADERBOARD', 'THE LEADERBOARD · SINCE LAUNCH', 'A BIG SHOUTOUT TO EVERYONE GETTING STARTED!',
      'CASE STUDY 1 · ROBINA', 'CASE STUDY 2 · VARSITY LAKES', 'PRICE INSIGHT', 'THE PLAYBOOK', 'ONGOING CAMPAIGN PRICE', 'Ready to put your database to work?']) {
      expect(e.html).toContain(s);
    }
    expect(e.html).toContain('Dave believes so strongly in what Premarket can deliver for Harcourts Property Hub that the office is subsidizing the ongoing cost to just $199 per campaign, payable by either the agent or vendor.');
    for (const body of [e.html, e.text]) {
      expect(body).not.toMatch(/confidence/i);
      expect(body).not.toMatch(/HPHNOVEMBER|complimentary|free campaign|free premarket|free one|campaign ends|11:59pm|promo code|promotion|⏳/i);
      expect(body).toMatch(/email AND (by )?SMS/i);
      expect(body).not.toMatch(/SECRET BUYER|buyer@secret\.test/);
    }
    expect(e.html).not.toContain('INTERNAL NOTE');
  });

  it('names only the Top 6 agents', async () => {
    const e = tpl.buildHphWeeklyEmail(await figuresFor(), { dateKey: '2026-12-03' });
    for (const name of ['Ava Agent', 'Ben Broker', 'Cat Seller', 'Dan Fourth', 'Eve Fifth', 'Fay Sixth']) expect(e.html).toContain(name);
    for (const body of [e.html, e.text]) expect(body).not.toMatch(/Gus|Hal |Hal<|Seventh|Eighth/);
    expect(e.html).toContain('2 more agents launched their first Premarket campaign this week');
  });

  it('is email-safe: tables and inline CSS, absolute https images with sizes and alt text, under Gmail’s clipping size', async () => {
    const e = tpl.buildHphWeeklyEmail(await figuresFor(), { dateKey: '2026-12-03' });
    expect(Buffer.byteLength(e.html)).toBeLessThan(102 * 1024);
    expect(e.html).not.toMatch(/display:\s*(flex|grid)|position:\s*(absolute|fixed|relative)|<script|<link\b|javascript:/i);
    const tags = imgs(e.html);
    expect(tags.length).toBe(3); // 2 logos + the one https listing photo (the http one is never used)
    for (const t of tags) {
      expect(t).toMatch(/src="https:\/\/[^"]+"/);
      expect(t).toMatch(/\bwidth="\d+"/);
      expect(t).toMatch(/\balt="[^"]+"/);
    }
    // Stripping <style> (some forwards do) must leave every essential rule in place
    const forwarded = e.html.replace(/<style[\s\S]*?<\/style>/g, '');
    expect(forwarded).toContain('max-width:600px');
    expect(forwarded).toMatch(/class="pricebig" style="[^"]*font-size:22px/);
  });

  it('keeps the leaderboard readable when forwarded, and the email as sent unchanged', async () => {
    const e = tpl.buildHphWeeklyEmail(await figuresFor(), { dateKey: '2026-12-03' });
    const css = e.html.match(/<style>([\s\S]*?)<\/style>/)[1];
    // Some forwarding editors (Outlook on the web's roosterjs) copy plain stylesheet rules inline but skip media
    // queries, so a plain .lb* rule would carry the old fixed widths into the forwarded copy.
    let plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (let i = plain.indexOf('@media'); i !== -1; i = plain.indexOf('@media')) {
      let depth = 0; let j = plain.indexOf('{', i);
      for (; j < plain.length; j++) { if (plain[j] === '{') depth++; if (plain[j] === '}' && --depth === 0) break; }
      plain = plain.slice(0, i) + plain.slice(j + 1);
    }
    expect(plain).not.toMatch(/\.lb/);
    // ...while the media queries put the original widths and spacing back in the email as sent (desktop and phone)
    const [desktop, phone] = [css.match(/min-width:621px\)\{([\s\S]*?)\n {2}\}/)[1], css.match(/max-width:620px\)\{([\s\S]*?)\n {2}\}/)[1]];
    for (const block of [desktop, phone]) {
      for (const w of [52, 70, 58, 64]) expect(block).toContain(`.lbw${w}{width:${w}px!important;}`);
      expect(block).toContain('.lbth{padding-left:6px!important;padding-right:6px!important;letter-spacing:1.2px!important;}');
    }
    expect(desktop).toContain('.lbpad{padding-left:32px!important;padding-right:32px!important;}');
    expect(phone).toContain('.lbpad{padding-left:18px!important;padding-right:18px!important;}');
    expect(phone).toContain('.lbaddr{display:none!important;}');

    // A forwarded copy: no stylesheet, no classes, no Outlook-only comments
    const fwd = e.html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/ class="[^"]*"/g, '');
    const board = fwd.slice(fwd.indexOf('>RANK</th>') - 400, fwd.indexOf('Ranked by anonymous price opinions'));
    const ths = [...board.matchAll(/<th\b[^>]*>/g)].map((m) => m[0]);
    expect(ths).toHaveLength(5);
    // rank keeps its fixed width (the badge is fixed); the agent column has none; the number columns are percentages,
    // in the attribute and the style, so they shrink to their contents on a phone and the agent column takes the rest
    expect(ths[0]).toMatch(/width="52"[^>]*style="width:52px;/);
    expect(ths[1]).not.toMatch(/width/);
    ['15%', '13%', '14%'].forEach((w, i) => expect(ths[i + 2]).toMatch(new RegExp(`width="${w}"[^>]*style="width:${w};`)));
    expect(board).not.toMatch(/width="(70|58|64)"/);
    for (const t of ths) expect(t).toContain('white-space:nowrap;');
    // names and suburbs only break between words, whatever word-break the forwarding app applies
    const agentCells = [...board.matchAll(/<td align="left" valign="middle" style="[^"]*">\s*<div style="([^"]*)">([^<]+)/g)];
    expect(agentCells.map((m) => m[2].trim())).toEqual(['Ava Agent', 'Ben Broker', 'Cat Seller', 'Dan Fourth', 'Eve Fifth', 'Fay Sixth']);
    for (const m of agentCells) expect(m[0]).toMatch(/word-break:normal;overflow-wrap:break-word;word-wrap:break-word;">\s*<div style="[^"]*word-break:normal;overflow-wrap:break-word;/);
    // numbers never wrap; the rows sit 12px from the card edge (Outlook for Windows gets the original 32px)
    expect((board.match(/<td align="right" valign="middle" style="[^"]*white-space:nowrap;/g) || []).length).toBe(18);
    expect(fwd).toMatch(/<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:0 12px;">\s*<table role="presentation" width="100%"[^>]*>\s*<tr><th/);
    expect(e.html).toMatch(/<!--\[if mso\]><tr><td bgcolor="#ffffff" style="background:#ffffff;padding:0 32px;"><!\[endif\]-->/);
  });

  it('opens each case study with a full-width 16:9 hero, sized for Outlook, scaled on phones, readable when images are blocked', async () => {
    const f = await figuresFor();
    const hero = 'https://premarket.homes/api/email-image/hero?src=x&sig=y';
    f.featured[0].hero = { src: hero, width: 600, height: 338, kind: 'hero' };
    f.featured[1].hero = null; // no photo could be fetched: shown without one, nothing broken
    const e = tpl.buildHphWeeklyEmail(f, { dateKey: '2026-12-03' });
    const tags = imgs(e.html);
    expect(tags.length).toBe(3); // 2 logos + 1 hero
    const h = tags.find((t) => t.includes('/api/email-image/hero'));
    expect(h).toMatch(/\bwidth="600" height="338"/);
    expect(h).toContain('style="display:block;width:100%;max-width:600px;height:auto;');
    expect(h).toContain(`alt="Listing photo: ${f.featured[0].shortAddress}"`);
    expect(h).toMatch(/color:#ffffff/); // alt text on the navy cell
    expect(e.html).toMatch(/<td align="center" bgcolor="#001f49" style="padding:0;background:#001f49;[^"]*"><img src="https:\/\/premarket\.homes\/api\/email-image\/hero/);
    // the hero sits above the case study's statistics
    const i1 = e.html.indexOf(hero.replace(/&/g, '&amp;')); // attribute-escaped in the HTML
    expect(i1).toBeGreaterThan(-1);
    expect(i1).toBeLessThan(e.html.indexOf('Anonymous price opinions'));
    // the case study without a photo still renders in full
    expect(e.html).toContain(f.featured[1].shortAddress);
    expect(e.html.split('Anonymous price opinions').length - 1).toBe(2);
    // the original photo as uploaded (fallback) keeps its own proportions: no forced height
    f.featured[0].hero = { src: 'https://premarketvideos.b-cdn.net/p1.jpg', width: 600, height: null, kind: 'original' };
    const o = imgs(tpl.buildHphWeeklyEmail(f, { dateKey: '2026-12-03' }).html).find((t) => t.includes('p1.jpg'));
    expect(o).toMatch(/\bwidth="600"/);
    expect(o).not.toMatch(/\bheight="/);
  });

  it('keeps both logos as hosted https PNGs at their original proportions, with alt text', async () => {
    const e = tpl.buildHphWeeklyEmail(await figuresFor(), { dateKey: '2026-12-03' });
    const tags = imgs(e.html).filter((t) => /logo|brand/.test(t));
    expect(tags).toHaveLength(2);
    expect(tags[0]).toContain('src="https://premarket.homes/brand/premarket-on-dark.png" width="150" height="27" alt="Premarket"');
    expect(tags[1]).toContain('src="https://premarket.homes/offices/hph/logo-white.png" width="98" height="44" alt="Harcourts Property Hub"');
    // source files: 900x163 and 390x174, so the displayed sizes keep their proportions to within a pixel
    expect(Math.abs(150 * 163 / 900 - 27)).toBeLessThan(1);
    expect(Math.abs(98 * 174 / 390 - 44)).toBeLessThan(1);
    for (const t of tags) expect(t).toMatch(/-ms-interpolation-mode:bicubic;.*color:#ffffff/);
  });

  it('shows the price comparison exactly like the vendor report and discloses slider limits', async () => {
    const e = tpl.buildHphWeeklyEmail(await figuresFor(), { dateKey: '2026-12-03' });
    expect(e.html).toContain('$1,000,000');
    expect(e.html).toContain('$975,000');
    // (975,000 − 1,000,000) / 1,000,000 = −2.5%: the vendor report's Math.round gives −2%, so the email does too
    expect(e.html).toContain('−2%');
    expect(e.html).toContain('2 of the 8 opinions were at $750,000, the lowest price the buyer slider allows');
    expect(e.html).toContain('1 of the 8 opinions were at $1,250,000, the highest price');
    expect(e.html).not.toContain('Opinions ranged from $750,000'); // a range is meaningless when opinions sit at the limits
  });

  it('uses distinct, fact-backed headings and no gendered pronouns', async () => {
    const f = await figuresFor();
    const e = tpl.buildHphWeeklyEmail(f, { dateKey: '2026-12-03' });
    const heads = [...e.html.matchAll(/<h2 class="h2"[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1]).filter((h) => /BUYERS/.test(h));
    expect(heads).toHaveLength(2);
    expect(new Set(heads.map((h) => h.replace(/^\w+/, ''))).size).toBe(2);
    expect(e.html).toMatch(/AVA’S BUYERS RESPONDED IN MINUTES\./);
    expect(e.text).not.toMatch(/\b(he|she|his|her|him)\b/i);
  });

  it('flags a thin week at the top instead of inventing a case study', async () => {
    const f = await figuresFor(seed(), { ...OPTS, featuredHistory: ['p1', 'p4'] });
    const e = tpl.buildHphWeeklyEmail(f, { dateKey: '2026-12-03' });
    expect(e.html).toContain('INTERNAL NOTE · REMOVE BEFORE FORWARDING');
    expect(e.html).toContain('one case study instead of two');
    expect(e.html).not.toContain('CASE STUDY 2');
    expect(e.html).not.toContain('two case studies:');
  });

  it('shows serious buyers in the headline stats, the 7-day line and each case study that has any, never a zero and never who', async () => {
    const f = await figuresFor(); // 1 serious buyer since launch, new this week, on p1 (case study 1); p2 has none
    const e = tpl.buildHphWeeklyEmail(f, { dateKey: '2026-12-03' });
    const tiles = e.html.split('Serious buyer identified').length - 1;
    expect(tiles).toBe(2); // the headline tile and p1's tile; none for p2
    const head = e.html.slice(0, e.html.indexOf('THE LEADERBOARD'));
    expect(head).toMatch(/>1<\/td>\s*<td valign="middle"[^>]*>\s*<div[^>]*>Serious buyer identified<\/div>/);
    expect(head).toContain('A potential buyer who registered their interest through an HPH Premarket campaign since launch, on top of the price feedback.');
    expect(head).toMatch(/· <strong style="color:#22c58b;">1 new serious buyer<\/strong><\/p>/);
    const cs1 = e.html.slice(e.html.indexOf('CASE STUDY 1'), e.html.indexOf('CASE STUDY 2'));
    const cs2 = e.html.slice(e.html.indexOf('CASE STUDY 2'), e.html.indexOf('THE PLAYBOOK'));
    expect(cs1).toContain('A potential buyer who registered their interest through Ava’s Premarket campaign, on top of the price feedback. Buyer details are never shown in this report.');
    expect(cs2).not.toMatch(/serious buyer/i); // no "0 serious buyers"
    expect(e.html).toContain('<strong style="color:#ffffff;">1 serious buyer</strong> between them.');
    expect(e.html).toContain('Each buyer is counted once, however many registrations they made.');
    expect(e.html).toContain('by serious buyers identified in those 7 days, then price opinions, conversion and speed of response.');
    expect(e.previewText).toMatch(/^36 price opinions, 1 serious buyer and \d+ buyer views since launch/);
    expect(e.text).toContain('SERIOUS BUYER IDENTIFIED SINCE LAUNCH: 1.');
    expect(e.text).toMatch(/In the last 7 days: .* · 1 new serious buyer\n/);
    expect(e.text).toContain('• 1 serious buyer identified: A potential buyer who registered their interest through Ava’s Premarket campaign');
    for (const body of [e.html, e.text]) expect(body).not.toMatch(/SECRET BUYER|buyer@secret\.test|0400 000 000|No price given/);
    // forward-safe: the number never wraps and the words only break between words, all inline
    const fwd = e.html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/ class="[^"]*"/g, '');
    const numCells = [...fwd.matchAll(/<td width="1%" valign="middle" style="([^"]*)">1<\/td>\s*<td valign="middle" style="([^"]*)">/g)];
    expect(numCells).toHaveLength(2);
    for (const [, num, words] of numCells) {
      expect(num).toContain('white-space:nowrap;');
      expect(words).toBe('word-break:normal;overflow-wrap:break-word;word-wrap:break-word;');
    }
    // with no serious buyers at all, nothing about them appears (and the rest is as before)
    const none = await figuresFor(seed(), { ...OPTS }); // remove the one registration
    none.totals.seriousBuyers = 0; none.week.newSeriousBuyers = 0; none.featuredSeriousBuyers = 0;
    none.featured.forEach((c) => { c.seriousBuyers = 0; });
    const n = tpl.buildHphWeeklyEmail(none, { dateKey: '2026-12-03' });
    expect(n.html.slice(0, n.html.indexOf('Results from Premarket'))).not.toMatch(/serious buyer/i); // only the footer's definition
    expect(n.html).toMatch(/<strong style="color:#ffffff;">\d+ anonymous price opinions<\/strong> and <strong style="color:#ffffff;">\d+ property views<\/strong> between them\./);
  });

  it('marks a test email as a preview of the next edition, and only a test', async () => {
    const f = await figuresFor();
    const t = tpl.buildHphWeeklyEmail(f, { dateKey: '2026-12-10', test: true });
    expect(t.html).toContain('INTERNAL NOTE · REMOVE BEFORE FORWARDING');
    expect(t.html).toContain('Test email: a preview of the 10 December 2026 edition, built from live data at 8:00am AEST, Thursday 3 December 2026.');
    expect(t.html).toContain('campaigns featured in an edition already sent are never repeated');
    expect(t.text).toMatch(/^INTERNAL NOTE \(remove before forwarding\)\n• Test email: a preview of the 10 December 2026 edition/);
    expect(t.flags[0].code).toBe('test-preview');
    const sent = tpl.buildHphWeeklyEmail(f, { dateKey: '2026-12-10' });
    expect(sent.html).not.toContain('INTERNAL NOTE');
    expect(sent.flags.map((x) => x.code)).not.toContain('test-preview');
  });

  it('leaves the price section out (and says so) if HPH pricing is not the approved $199 agent-or-vendor setup', async () => {
    const f = await figuresFor(seed({ pricing: { retailCampaignPrice: 349, retailCampaignPayer: 'vendor' } }));
    const e = tpl.buildHphWeeklyEmail(f, { dateKey: '2026-12-03' });
    expect(e.html).not.toContain('ONGOING CAMPAIGN PRICE');
    expect(e.html).not.toContain('$349');
    expect(e.flags.map((x) => x.code)).toContain('pricing-unavailable');
    expect(e.html).toContain('INTERNAL NOTE');
  });
});

/* ───────────────────────── configuration ───────────────────────── */
describe('configuration', () => {
  it('accepts only the approved recipient', async () => {
    expect(recipientModule.APPROVED_RECIPIENT_SHA256).toBe(createHash('sha256').update(APPROVED).digest('hex'));
    expect(cfg.isApprovedRecipient(' Approved.Person@Example.com ')).toBe(true);
    expect(cfg.isApprovedRecipient('agent@example.com')).toBe(false);
    expect(cfg.isApprovedRecipient('')).toBe(false);
    fakeDb = seed();
    await expect(cfg.updateHphWeeklyConfig({ recipient: 'agent@example.com' }, { adminUid: 'boss' })).rejects.toThrow(/approved address/);
    await expect(cfg.updateHphWeeklyConfig({ enabled: true }, { adminUid: 'boss' })).rejects.toThrow(/approved recipient/);
    await cfg.updateHphWeeklyConfig({ recipient: APPROVED.toUpperCase() }, { adminUid: 'boss', now: NOW });
    await cfg.updateHphWeeklyConfig({ enabled: true }, { adminUid: 'boss', now: NOW });
    expect(fakeDb._get('adminConfig/hphWeeklyReport')).toMatchObject({ enabled: true, recipient: APPROVED, enabledFrom: NOW.toISOString() });
    expect(cfg.publicConfig(await cfg.getHphWeeklyConfig())).toMatchObject({ recipient: 'a•••n@example.com', recipientApproved: true });
  });

  it('carries edition 1’s featured campaigns and opinion hold by default', () => {
    const o = cfg.reportOptions({ featuredHistory: ['x'], opinionHolds: { y: 'r' } });
    expect(o.featuredHistory).toEqual(['m_4f5dde97f19d3f585db914ca', 'm_917c8c4a963f3fb7346a994c', 'x']);
    expect(Object.keys(o.opinionHolds)).toEqual(['m_a0b504c1b7a40821fcda6c48', 'y']);
  });
});

/* ───────────────────────── delivery ───────────────────────── */
describe('scheduled delivery', () => {
  const untouched = ['users', 'properties', 'offers', 'propertyViews', 'propertyCharges', 'officeAdminInfo', 'settings'];
  const state = () => Object.fromEntries(untouched.map((c) => [c, JSON.stringify(fakeDb._all(c))]));

  it('does nothing outside Thursday 8–9am Brisbane, before 3 December, or while switched off', async () => {
    for (const at of ['2026-12-02T21:45:00Z', '2026-12-02T23:00:00Z', '2026-12-03T22:00:00Z', '2026-12-02T06:00:00Z']) {
      expect(await del.runScheduledDelivery({ now: new Date(at), sleep: noSleep })).toMatchObject({ status: 'skipped', reason: 'outside-delivery-window' });
    }
    expect(await del.runScheduledDelivery({ now: new Date('2026-11-25T22:00:00Z'), sleep: noSleep })).toMatchObject({ status: 'skipped', reason: 'before-first-delivery' });
    fakeDb = seed({ config: { enabled: false, recipient: APPROVED } });
    expect(await del.runScheduledDelivery({ now: NOW, sleep: noSleep })).toMatchObject({ status: 'skipped', reason: 'disabled' });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(fakeDb._all('emailLog')).toEqual([]);
  });

  it('refuses any recipient but the approved address, even if one is written straight into the database', async () => {
    fakeDb = seed({ config: { enabled: true, recipient: 'all-agents@example.com' } });
    expect(await del.runScheduledDelivery({ now: NOW, sleep: noSleep })).toMatchObject({ status: 'blocked', reason: 'recipient-not-approved' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('sends once to the approved address, logs it, and touches nothing else', async () => {
    const before = state();
    const r = await del.runScheduledDelivery({ now: NOW, sleep: noSleep });
    expect(r).toMatchObject({ status: 'sent', providerId: 're_123', attempts: 1, dateKey: '2026-12-03' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [m] = sendEmail.mock.calls[0];
    expect(m).toMatchObject({ to: APPROVED, subject: 'THE POWER OF PREMARKET | HPH Weekly Update | 3 December 2026', idempotencyKey: 'hph_weekly__2026-12-03' });
    expect(typeof m.to).toBe('string');
    expect(m.attachments).toBeUndefined();
    expect(m.html).toContain('<table');
    expect(fakeDb._get('emailLog/hph_weekly__2026-12-03')).toMatchObject({ type: 'hph_weekly_report', status: 'sent', providerId: 're_123', attempts: 1, recipient: 'a•••n@example.com' });
    const rep = fakeDb._get('hphWeeklyReports/2026-12-03');
    expect(rep).toMatchObject({ status: 'sent', subject: m.subject, featuredIds: expect.any(Array) });
    expect(JSON.stringify(rep)).not.toMatch(/SECRET BUYER|buyer@secret|approved\.person/);
    expect(fakeDb._get('adminConfig/hphWeeklyReport').featuredHistory).toEqual(rep.featuredIds);
    expect(fakeDb._get('adminConfig/founderNotifications')).toEqual({ enabled: true, recipients: ['founder@example.com'] });
    expect(state()).toEqual(before);
    // the photo checks only read images; without a signing key the original listing photo is used
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toMatch(/^https:\/\//);
      expect(init?.method || 'GET').toBe('GET');
    }
    expect(rep.figures.featured.map((c) => c.photo)).toEqual(['original', 'none']);
    // the stored edition records its serious-buyer counts (counts only)
    expect(rep.figures.totals).toMatchObject({ registrations: 1, seriousBuyers: 1 });
    expect(rep.figures.week).toMatchObject({ newSeriousBuyers: 1 });
    expect(rep.figures.featured.map((c) => [c.seriousBuyers, c.weekSeriousBuyers])).toEqual([[1, 1], [0, 0]]);
    // the later runs in the same hour do nothing
    for (const at of ['2026-12-02T22:15:00Z', '2026-12-02T22:30:00Z', '2026-12-02T22:45:00Z']) {
      expect(await del.runScheduledDelivery({ now: new Date(at), sleep: noSleep })).toMatchObject({ status: 'skipped', reason: 'sent' });
    }
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('never double-sends when two runs overlap', async () => {
    serialiseTransactions(fakeDb);
    const rs = await Promise.all([del.runScheduledDelivery({ now: NOW, sleep: noSleep }), del.runScheduledDelivery({ now: NOW, sleep: noSleep })]);
    expect(rs.map((r) => r.status).sort()).toEqual(['sent', 'skipped']);
    expect(rs.find((r) => r.status === 'skipped').reason).toBe('in-progress');
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('retries a failed send at the next run with the identical email and idempotency key', async () => {
    sendEmail.mockRejectedValue(new Error('Resend rejected the email (internal_server_error, HTTP 500): boom for approved.person@example.com'));
    const r1 = await del.runScheduledDelivery({ now: NOW, sleep: noSleep });
    expect(r1).toMatchObject({ status: 'failed', phase: 'send', attempts: 1 });
    expect(sendEmail).toHaveBeenCalledTimes(2); // one quick retry inside the run
    const log = fakeDb._get('emailLog/hph_weekly__2026-12-03');
    expect(log).toMatchObject({ status: 'failed', uncertain: true });
    expect(log.lastError).not.toContain('approved.person');
    // data changes between runs; the retry must still send exactly what the first attempt rendered
    await fakeDb.collection('offers').doc('late').set({ type: 'opinion', propertyId: 'p3', offerAmount: 1300000, createdAt: ago(60e3) });
    sendEmail.mockReset();
    sendEmail.mockResolvedValue({ data: { id: 're_456' } });
    const r2 = await del.runScheduledDelivery({ now: new Date('2026-12-02T22:15:00Z'), sleep: noSleep });
    expect(r2).toMatchObject({ status: 'sent', providerId: 're_456', attempts: 2 });
    const first = fakeDb._get('hphWeeklyReports/2026-12-03');
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ html: first.html, subject: first.subject, idempotencyKey: 'hph_weekly__2026-12-03' });
  });

  it('does not hammer a definite rejection, and parks the week for review after 5 attempts', async () => {
    sendEmail.mockRejectedValue(new Error('Resend rejected the email (validation_error, HTTP 422): bad'));
    const runs = ['22:00', '22:15', '22:30', '22:45', '22:50', '22:55'].map((t) => new Date(`2026-12-02T${t}:00Z`));
    const out = [];
    for (const at of runs) out.push(await del.runScheduledDelivery({ now: at, sleep: noSleep }));
    expect(out.slice(0, 5).map((r) => r.status)).toEqual(['failed', 'failed', 'failed', 'failed', 'failed']);
    expect(out[5]).toMatchObject({ status: 'skipped', reason: 'needs-review' });
    expect(sendEmail).toHaveBeenCalledTimes(5); // no in-run retry for a 422
    expect(fakeDb._get('emailLog/hph_weekly__2026-12-03')).toMatchObject({ status: 'needs-review', reason: 'max-attempts', uncertain: false });
  });

  it('recovers from a transient error inside the same run', async () => {
    sendEmail.mockRejectedValueOnce(new Error('fetch failed')).mockResolvedValueOnce({ data: { id: 're_789' } });
    expect(await del.runScheduledDelivery({ now: NOW, sleep: noSleep })).toMatchObject({ status: 'sent', providerId: 're_789', attempts: 1 });
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('records a build failure as failed without claiming anything was sent', async () => {
    const real = fakeDb.collection;
    fakeDb.collection = (c) => (c === 'properties' ? { where: () => ({ select: () => ({ get: async () => { throw new Error('UNAVAILABLE'); } }) }) } : real(c));
    expect(await del.runScheduledDelivery({ now: NOW, sleep: noSleep })).toMatchObject({ status: 'failed', phase: 'build' });
    expect(fakeDb._get('emailLog/hph_weekly__2026-12-03')).toMatchObject({ status: 'failed', uncertain: false });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('treats a preview-deployment suppression as skipped, not sent', async () => {
    sendEmail.mockResolvedValue({ data: null, error: null, suppressed: true });
    expect(await del.runScheduledDelivery({ now: NOW, sleep: noSleep })).toMatchObject({ status: 'skipped', reason: 'suppressed-by-environment' });
    expect(fakeDb._get('adminConfig/hphWeeklyReport').featuredHistory).toBeUndefined();
  });
});

describe('test send and preview', () => {
  it('sends one [TEST] copy to the approved address only, outside the weekly log', async () => {
    const at = new Date('2026-12-02T07:00:00Z');
    const r = await del.sendTestReport({ adminUid: 'boss', requestId: 'req-12345678', now: at });
    expect(r).toMatchObject({ accepted: true, providerId: 're_123', recipient: 'a•••n@example.com' });
    const [m] = sendEmail.mock.calls[0];
    expect(m).toMatchObject({ to: APPROVED, subject: '[TEST] THE POWER OF PREMARKET | HPH Weekly Update | 3 December 2026', idempotencyKey: 'hph_weekly_test__req-12345678' });
    expect(fakeDb._all('emailLog')).toEqual([]);
    expect(fakeDb._all('hphWeeklyReports')).toEqual([]);
    expect(fakeDb._get('adminConfig/hphWeeklyReport').featuredHistory).toBeUndefined();
    await expect(del.sendTestReport({ adminUid: 'boss', requestId: 'req-87654321', now: new Date(at.getTime() + 10e3) })).rejects.toMatchObject({ status: 429 });
    await expect(del.sendTestReport({ adminUid: 'boss', requestId: 'x' })).rejects.toMatchObject({ status: 400 });
    fakeDb = seed({ config: { enabled: false, recipient: 'someone@else.example' } });
    await expect(del.sendTestReport({ adminUid: 'boss', requestId: 'req-12345678' })).rejects.toMatchObject({ status: 400 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('preview sends and writes nothing', async () => {
    const before = JSON.stringify([...fakeDb._store.entries()]);
    const p = await del.previewReport({ now: new Date('2026-12-02T07:00:00Z') });
    expect(p.subject).toBe('THE POWER OF PREMARKET | HPH Weekly Update | 3 December 2026');
    expect(p.figures.featured.map((c) => c.id)).toEqual(['p1', 'p2']);
    expect(JSON.stringify([...fakeDb._store.entries()])).toBe(before);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

/* ───────────────────────── routes ───────────────────────── */
describe('routes', () => {
  const req = (url, { uid, method = 'GET', body, auth } = {}) => new Request(`http://localhost${url}`, {
    method, headers: { ...(uid ? { 'x-test-uid': uid } : {}), ...(auth ? { authorization: auth } : {}), 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
  });

  it('admin routes are super-admin only and never return the address', async () => {
    for (const [fn, url, method] of [[admin.GET, '/api/admin/hph-weekly-report', 'GET'], [admin.PUT, '/api/admin/hph-weekly-report', 'PUT'], [test.POST, '/api/admin/hph-weekly-report/test', 'POST'], [preview.GET, '/api/admin/hph-weekly-report/preview', 'GET']]) {
      expect((await fn(req(url, { method, body: method === 'GET' ? undefined : {} }))).status).toBe(401);
      expect((await fn(req(url, { uid: 'agent', method, body: method === 'GET' ? undefined : {} }))).status).toBe(403);
    }
    const res = await admin.GET(req('/api/admin/hph-weekly-report', { uid: 'boss' }));
    const out = await res.json();
    expect(res.status).toBe(200);
    expect(out).toMatchObject({ enabled: true, recipient: 'a•••n@example.com', recipientApproved: true, firstDeliveryDate: '2026-12-03' });
    expect(JSON.stringify(out)).not.toContain(APPROVED);
    const bad = await admin.PUT(req('/api/admin/hph-weekly-report', { uid: 'boss', method: 'PUT', body: { recipient: 'agents@example.com' } }));
    expect(bad.status).toBe(400);
    const off = await admin.PUT(req('/api/admin/hph-weekly-report', { uid: 'boss', method: 'PUT', body: { enabled: false } }));
    expect((await off.json()).enabled).toBe(false);
  });

  it('the cron route needs the cron secret and does nothing outside the delivery hour', async () => {
    expect((await cron.GET(req('/api/cron/hph-weekly-report'))).status).toBe(401);
    vi.useFakeTimers({ now: new Date('2026-12-02T10:00:00Z'), toFake: ['Date'] });
    try {
      const res = await cron.GET(req('/api/cron/hph-weekly-report', { auth: 'Bearer cron-secret' }));
      expect(await res.json()).toMatchObject({ success: true, status: 'skipped', reason: 'outside-delivery-window' });
    } finally { vi.useRealTimers(); }
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

/* ───────────────────────── hero photos in the delivered report ───────────────────────── */
describe('hero photos in the delivered report', () => {
  it('stores and sends the signed 16:9 hero when it is available, and the same email on a retry', async () => {
    process.env.CRON_SECRET = 'unit-test-secret';
    const r = await del.runScheduledDelivery({ now: NOW, sleep: noSleep });
    expect(r).toMatchObject({ status: 'sent' });
    const [m] = sendEmail.mock.calls[0];
    expect(m.html).toContain('https://premarket.homes/api/email-image/hero?src=https%3A%2F%2Fpremarketvideos.b-cdn.net%2Fp1.jpg&amp;sig=');
    expect(m.html).toMatch(/hero\?src=[^"]+" width="600" height="338"/);
    const rep = fakeDb._get('hphWeeklyReports/2026-12-03');
    expect(rep.html).toBe(m.html);
    expect(rep.figures.featured.map((c) => c.photo)).toEqual(['hero', 'none']);
    // the hero was warmed through the route while building (GET), before anything was sent
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('https://premarket.homes/api/email-image/hero?'))).toBe(true);
  });

  it('still sends a complete report when no photo can be fetched at all', async () => {
    process.env.CRON_SECRET = 'unit-test-secret';
    fetchMock.mockImplementation(async () => { throw new Error('network down'); });
    const r = await del.runScheduledDelivery({ now: NOW, sleep: noSleep });
    expect(r).toMatchObject({ status: 'sent', attempts: 1 });
    const [m] = sendEmail.mock.calls[0];
    expect([...m.html.matchAll(/<img\b[^>]*>/g)]).toHaveLength(2); // the logos only
    expect(m.html.split('Anonymous price opinions').length - 1).toBe(2);
    expect(fakeDb._get('hphWeeklyReports/2026-12-03').figures.featured.map((c) => c.photo)).toEqual(['none', 'none']);
  });

  it('the preview shows the hero too, and still writes nothing', async () => {
    process.env.CRON_SECRET = 'unit-test-secret';
    const before = JSON.stringify([...fakeDb._store.entries()]);
    const p = await del.previewReport({ now: new Date('2026-12-02T07:00:00Z') });
    expect(p.html).toContain('/api/email-image/hero?src=');
    expect(JSON.stringify([...fakeDb._store.entries()])).toBe(before);
    expect(fakeDb._get('hphWeeklyReports/2026-12-03')).toBeUndefined();
  });
});
