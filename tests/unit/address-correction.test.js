import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

// Correcting a campaign's address in place (POST /api/properties/{id}/address) and the details edit no longer touching
// the address. Same campaign id, buyer link, opinions, photos and charge; audited; roles and office boundaries as for
// every other campaign edit; no charge, promotion, founder notification or email.

let store;
const snap = (c, id) => ({ exists: store[c]?.[id] !== undefined, id, data: () => (store[c]?.[id] ? structuredClone(store[c][id]) : undefined) });
function ref(c, id) {
  return {
    id,
    get: async () => snap(c, id),
    set: async (d, opts) => { (store[c] ||= {})[id] = opts?.merge ? { ...(store[c][id] || {}), ...d } : { ...d }; },
    update: async (p) => { if (!store[c]?.[id]) throw new Error('NOT_FOUND'); store[c][id] = { ...store[c][id], ...p }; },
  };
}
function col(c, filters = []) {
  return {
    doc: (id) => ref(c, id),
    where: (f, op, v) => col(c, [...filters, [f, op, v]]),
    add: async (d) => { const id = `auto${Object.keys(store[c] || {}).length + 1}`; (store[c] ||= {})[id] = { ...d }; return { id }; },
    get: async () => {
      const docs = Object.keys(store[c] || {}).map((id) => snap(c, id))
        .filter((s) => filters.every(([f, op, v]) => (op === 'in' ? v.includes(s.data()[f]) : s.data()[f] === v)));
      return { docs, empty: docs.length === 0, size: docs.length };
    },
  };
}
const fakeDb = { collection: (c) => col(c) };
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS' } }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUser: async (uid) => ({ uid, disabled: false }) }) }));
const recordPropertyCharge = vi.fn();
vi.mock('../../src/app/api/services/billingService', () => ({ recordPropertyCharge: (...a) => recordPropertyCharge(...a), buildTestCampaignExclusion: vi.fn(), buildPromoExclusion: vi.fn() }));
const sendCampaignLinkOnce = vi.fn();
vi.mock('../../src/app/api/services/agentNotificationService', () => ({ sendCampaignLinkOnce: (...a) => sendCampaignLinkOnce(...a) }));
const sendEmail = vi.fn();
vi.mock('../../src/app/api/services/resendService', () => ({ sendEmail: (...a) => sendEmail(...a) }));
vi.mock('../../src/app/api/middleware/auth', () => ({
  verifyAuth: async (req) => {
    const uid = req.headers.get('x-test-uid');
    return uid ? { authenticated: true, uid } : { authenticated: false, error: 'Unauthorized', status: 401 };
  },
}));

const { updateCampaignAddress, updateManagedDetails, sanitizePropertyInput } = await import('../../src/app/api/services/managedCampaignService');
const { POST: addressRoute } = await import('../../src/app/api/properties/[id]/address/route');
const { isBlockedPreviewWrite } = await import('../../src/app/api/services/environmentGuard');

const HPH = 'hph';
const OLD = '2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia';
const NEW = '7/2311 Gold Coast Highway, Mermaid Beach QLD 4218, Australia';
const LOC = { latitude: -28.0447, longitude: 153.4364 };
const agent = (first, extra = {}) => ({ firstName: first, lastName: 'T', email: `${first.toLowerCase()}@hph.test`, agent: true, roles: ['agent'], officeId: HPH, accountStatus: 'active', ...extra });
const campaign = (userId, extra = {}) => ({
  userId, formattedAddress: OLD, address: 'Mermaid Beach QLD Australia', location: { ...LOC }, postcode: '', showSuburbOnly: false,
  imageUrls: Array.from({ length: 40 }, (_, i) => `https://premarketvideos.b-cdn.net/p${i}.jpg`), stats: { views: 95, opinions: 9 },
  price: '1450000', title: 'Beachside', bedrooms: 3, bathrooms: 2, carSpaces: 1, listingStatus: 'premarket', visibility: true, ...extra,
});
const correction = (extra = {}) => ({ formattedAddress: NEW, unitNumber: '7', streetNumber: '2311', streetName: 'Gold Coast Highway', suburb: 'Mermaid Beach', state: 'QLD', postcode: '4218', addressSource: 'existing-edited', ...extra });

beforeEach(() => {
  recordPropertyCharge.mockClear(); sendCampaignLinkOnce.mockClear(); sendEmail.mockClear();
  store = {
    officeAdminInfo: {
      [HPH]: { name: 'HPH', status: 'active', officeAdminUids: ['jess'], bsoUids: ['peta', 'bailey'] },
      other: { name: 'Other', status: 'active', officeAdminUids: ['oscar'], bsoUids: ['otto'] },
    },
    teams: { mh: { name: 'MH Team', officeId: HPH, createdBy: 'mitch', managerUids: ['erika'] } },
    users: {
      jodi: agent('Jodi'),
      mitch: agent('Mitch', { teamId: 'mh' }),
      erika: agent('Erika', { teamId: 'mh' }),
      peta: agent('Peta'),            // HPH BSO, manages "managed"
      bailey: agent('Bailey'),        // HPH BSO, manages nothing here
      jess: agent('Jess', { agent: false, roles: [] }),   // HPH office admin
      oscar: agent('Oscar', { officeId: 'other' }),       // other office's admin
      otto: agent('Otto', { officeId: 'other' }),         // other office's BSO
      rand: agent('Rand'),                                 // HPH agent, unrelated
      luke: { firstName: 'Luke', superAdmin: true },
    },
    properties: {
      managed: campaign('jodi', { createdByUid: 'peta', createdByRole: 'bso', managedByUid: 'peta' }),
      own: campaign('jodi'),
      team: campaign('mitch'),
    },
    propLinks: { '6079182736': { propertyId: 'managed' } },
    propertyCharges: { managed: { status: 'pending', amount: 200, propertyAddress: OLD, agentId: 'jodi' } },
    emailLog: { e1: { kind: 'campaign_link', propertyId: 'managed' } },
    offers: { o1: { propertyId: 'managed', type: 'opinion', offerAmount: 1400000 } },
  };
});
const P = (id) => store.properties[id];
const audits = () => Object.values(store.officeCampaignAudit || {});
const post = (uid, id, body) => addressRoute(new Request(`http://x/api/properties/${id}/address`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(uid ? { 'x-test-uid': uid } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body),
}), { params: Promise.resolve({ id }) });

describe('Jodi Russell: unit-only correction in place', () => {
  it('adds unit 7 in front of 2311, fills the postcode, keeps the coordinates, logs it, touches nothing else', async () => {
    const before = structuredClone(store);
    const out = await updateCampaignAddress(fakeDb, { actorUid: 'peta', propertyId: 'managed', input: correction() });
    expect(out).toEqual({ propertyId: 'managed', role: 'bso', changed: true, locationChanged: false });
    expect(P('managed')).toMatchObject({
      formattedAddress: NEW, address: 'Mermaid Beach QLD Australia', unitNumber: '7', streetNumber: '2311', streetName: 'Gold Coast Highway',
      suburb: 'Mermaid Beach', state: 'QLD', postcode: '4218', location: LOC, locationSource: 'existing', updatedAt: 'TS',
    });
    // everything else on the campaign is exactly as it was: photos, engagement, price, owner, visibility, management
    for (const k of ['userId', 'imageUrls', 'stats', 'price', 'title', 'visibility', 'managedByUid', 'createdByUid', 'showSuburbOnly']) expect(P('managed')[k]).toEqual(before.properties.managed[k]);
    // same buyer link, charge, opinions and sent emails; no new charge or email
    expect(store.propLinks).toEqual(before.propLinks);
    expect(store.propertyCharges).toEqual(before.propertyCharges);
    expect(store.offers).toEqual(before.offers);
    expect(store.emailLog).toEqual(before.emailLog);
    expect(recordPropertyCharge).not.toHaveBeenCalled();
    expect(sendCampaignLinkOnce).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(store.adminConfig).toBeUndefined(); // founder notification settings untouched
    expect(audits()).toEqual([expect.objectContaining({
      action: 'campaign.addressCorrected', propertyId: 'managed', ownerUid: 'jodi', actorUid: 'peta', actorRole: 'bso', officeId: HPH, before: OLD, after: NEW, locationChanged: false,
    })]);
    expect(store.draftProperties.managed).toMatchObject({ formattedAddress: NEW, location: LOC });
    // other campaigns are never touched
    expect(P('own')).toEqual(before.properties.own);
    expect(P('team')).toEqual(before.properties.team);
  });
  it('saving the same address again changes nothing and logs nothing', async () => {
    await updateCampaignAddress(fakeDb, { actorUid: 'peta', propertyId: 'managed', input: correction() });
    const again = await updateCampaignAddress(fakeDb, { actorUid: 'peta', propertyId: 'managed', input: correction() });
    expect(again.changed).toBe(false);
    expect(audits()).toHaveLength(1);
  });
});

describe('who may correct an address (same rules as other campaign edits)', () => {
  it.each([
    ['owner (selling agent)', 'jodi', 'own', 'owner'],
    ['managing BSO', 'peta', 'managed', 'bso'],
    ['office admin, office-managed campaign', 'jess', 'managed', 'officeAdmin'],
    ['team manager, team campaign', 'erika', 'team', 'teamManager'],
  ])('%s: allowed', async (_, uid, id, role) => {
    const r = await post(uid, id, correction());
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ success: true, role, changed: true });
    expect(P(id).formattedAddress).toBe(NEW);
  });
  it('super-admin: allowed on any campaign', async () => {
    const r = await post('luke', 'own', correction());
    expect(r.status).toBe(200);
    expect((await r.json()).role).toBe('superAdmin');
    expect(audits()[0]).toMatchObject({ actorRole: 'superAdmin', actorUid: 'luke' });
  });
  it.each([
    ['a BSO who does not manage it', 'bailey', 'managed', 404],
    ['the other office’s admin', 'oscar', 'managed', 404],
    ['the other office’s BSO', 'otto', 'managed', 404],
    ['an unrelated agent in the office', 'rand', 'managed', 404],
    ['a team manager, not their team’s campaign', 'erika', 'own', 404],
    ['office admin, agent’s own (unmanaged) campaign', 'jess', 'own', 403],
  ])('%s: refused, nothing written', async (_, uid, id, status) => {
    const r = await post(uid, id, correction());
    expect(r.status).toBe(status);
    expect(P(id).formattedAddress).toBe(OLD);
    expect(audits()).toHaveLength(0);
  });
  it('signed out: 401; unknown campaign: 404; bad JSON: 400', async () => {
    expect((await post(null, 'managed', correction())).status).toBe(401);
    expect((await post('luke', 'nope', correction())).status).toBe(404);
    expect((await post('jodi', 'own', 'not json')).status).toBe(400);
  });
  it('preview deployments on live data refuse it, like the other campaign write routes', () => {
    const env = { VERCEL_ENV: 'preview' };
    expect(isBlockedPreviewWrite({ method: 'POST', pathname: '/api/properties/abc/address' }, env)).toBe(true);
    expect(isBlockedPreviewWrite({ method: 'POST', pathname: '/api/properties/abc/address' }, { VERCEL_ENV: 'production' })).toBe(false);
  });
});

describe('validation: never a dropped or reversed unit', () => {
  it.each([
    ['reversed display address', { formattedAddress: '2311/7 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia' }],
    ['unit missing from the display address', { formattedAddress: OLD }],
    ['wrong postcode in the display address', { postcode: '4217' }],
    ['bad postcode', { postcode: '42', formattedAddress: '7/2311 Gold Coast Highway, Mermaid Beach QLD 42, Australia' }],
    ['bad state', { state: 'XX' }],
    ['no street number', { streetNumber: '' }],
    ['no display address', { formattedAddress: '' }],
  ])('%s: refused (400), nothing written', async (_, extra) => {
    const r = await post('jodi', 'own', correction(extra));
    expect(r.status).toBe(400);
    expect(P('own').formattedAddress).toBe(OLD);
    expect(audits()).toHaveLength(0);
  });
});

describe('coordinates', () => {
  it('a different building takes its newly confirmed coordinates', async () => {
    const moved = { latitude: -28.03, longitude: 153.43 };
    const out = await updateCampaignAddress(fakeDb, { actorUid: 'jodi', propertyId: 'own', input: correction({ formattedAddress: '7/2313 Gold Coast Highway, Mermaid Beach QLD 4218, Australia', streetNumber: '2313', location: moved, locationSource: 'geocoded' }) });
    expect(out.locationChanged).toBe(true);
    expect(P('own')).toMatchObject({ location: moved, locationSource: 'geocoded' });
  });
  it('a different building without confirmed coordinates never keeps the old ones (map hidden instead)', async () => {
    await updateCampaignAddress(fakeDb, { actorUid: 'jodi', propertyId: 'own', input: correction({ formattedAddress: '7/2313 Gold Coast Highway, Mermaid Beach QLD 4218, Australia', streetNumber: '2313' }) });
    expect(P('own')).toMatchObject({ location: null, locationSource: 'none' });
  });
  it('a unit-only change ignores any coordinates sent: the building’s stay', async () => {
    await updateCampaignAddress(fakeDb, { actorUid: 'jodi', propertyId: 'own', input: correction({ location: { latitude: 1, longitude: 2 } }) });
    expect(P('own').location).toEqual(LOC);
  });
  it('multiple apartments in the same building: each keeps the building’s coordinates', async () => {
    store.properties.own2 = campaign('jodi');
    await updateCampaignAddress(fakeDb, { actorUid: 'jodi', propertyId: 'own', input: correction() });
    await updateCampaignAddress(fakeDb, { actorUid: 'jodi', propertyId: 'own2', input: correction({ unitNumber: '3B', formattedAddress: '3B/2311 Gold Coast Highway, Mermaid Beach QLD 4218, Australia' }) });
    expect(P('own').formattedAddress).toBe(NEW);
    expect(P('own2').formattedAddress).toBe('3B/2311 Gold Coast Highway, Mermaid Beach QLD 4218, Australia');
    expect(P('own').location).toEqual(LOC);
    expect(P('own2').location).toEqual(LOC);
  });
});

describe('details edits (managed) never touch the address or coordinates', () => {
  const details = (extra = {}) => ({ price: '1500000', title: 'New title', bedrooms: 4, bathrooms: 2, carSpaces: 2, propertyType: 2, imageUrls: P('managed').imageUrls, ...extra });
  it('an edit without the address keeps the address and coordinates (previously coordinates were wiped)', async () => {
    await updateManagedDetails(fakeDb, { actorUid: 'peta', propertyId: 'managed', input: details() });
    expect(P('managed')).toMatchObject({ title: 'New title', price: '1500000', formattedAddress: OLD, address: 'Mermaid Beach QLD Australia', location: LOC });
  });
  it('a page opened before this change: same address passes; a changed address is refused, not silently dropped', async () => {
    await updateManagedDetails(fakeDb, { actorUid: 'peta', propertyId: 'managed', input: details({ address: 'Mermaid Beach QLD Australia', formattedAddress: OLD, location: null }) });
    expect(P('managed').location).toEqual(LOC);
    await expect(updateManagedDetails(fakeDb, { actorUid: 'peta', propertyId: 'managed', input: details({ formattedAddress: NEW }) })).rejects.toMatchObject({ status: 409 });
    expect(P('managed').formattedAddress).toBe(OLD);
  });
});

describe('campaign creation input (managed and promo paths)', () => {
  const base = { address: 'Mermaid Beach QLD Australia', price: '1450000', imageUrls: [] };
  it('no parts sent (older clients, the mobile app): exactly as before', () => {
    const f = sanitizePropertyInput({ ...base, formattedAddress: OLD });
    expect(f.formattedAddress).toBe(OLD);
    expect(f).not.toHaveProperty('unitNumber');
    expect(f).not.toHaveProperty('postcode');
  });
  it('parts sent: validated, stored (postcode filled) and checked against the display address', () => {
    const f = sanitizePropertyInput({ ...base, ...correction({ addressSource: 'google', locationSource: 'google-place' }), location: LOC });
    expect(f).toMatchObject({ formattedAddress: NEW, unitNumber: '7', streetNumber: '2311', postcode: '4218', state: 'QLD', addressSource: 'google', locationSource: 'google-place' });
    expect(() => sanitizePropertyInput({ ...base, ...correction({ formattedAddress: '2311/7 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia' }) })).toThrow(/doesn’t match/);
    expect(() => sanitizePropertyInput({ ...base, ...correction({ postcode: 'abcd' }) })).toThrow(/postcode/);
  });
  it('the creation services keep the postcode instead of blanking it', () => {
    for (const f of ['src/app/api/services/managedCampaignService.js', 'src/app/api/services/promoCampaignService.js']) {
      const src = readFileSync(f, 'utf8');
      expect(src).toContain("postcode: fields.postcode || ''");
      expect(src).not.toMatch(/postcode: '',/);
    }
  });
});

describe('the address route never reaches billing, notifications or email', () => {
  it('imports only auth, the database and the campaign service', () => {
    const src = readFileSync('src/app/api/properties/[id]/address/route.js', 'utf8');
    const imports = src.split('\n').filter((l) => l.startsWith('import ')).join('\n');
    expect(imports).not.toMatch(/billing|charge|founder|resend|sendEmail|notification|xero|promo/i);
    expect(src.split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n')).not.toMatch(/billing|charge|founder|sendEmail|xero|promo/i);
    const svc = readFileSync('src/app/api/services/managedCampaignService.js', 'utf8');
    const fn = svc.slice(svc.indexOf('export async function updateCampaignAddress'), svc.indexOf('return { propertyId, role, changed: true'));
    expect(fn).not.toMatch(/recordPropertyCharge|sendCampaignLinkOnce|propertyCharges|emailLog|founder|promotion/i);
  });
});
