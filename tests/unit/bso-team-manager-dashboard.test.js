import { describe, it, expect, vi, beforeEach } from 'vitest';

// A BSO who is ALSO a manager of their team (teams/{id}.managerUids) manages that team's campaigns from their own
// Dashboard: GET /api/bso/campaigns lists them next to the campaigns the BSO manages or owns, once each, and every
// action is still authorised per request on the server (resolveCampaignRole). BSOs without a team role see exactly what
// they saw before. Never another team's campaigns, never for an invited account, and it ends the moment the manager
// listing (or team membership) ends. Nothing here is HPH-specific.

const DELETE = Symbol('delete');
let store;
const snap = (c, id) => ({ exists: store[c]?.[id] !== undefined, id, ref: ref(c, id), data: () => (store[c]?.[id] ? { ...store[c][id] } : undefined) });
const patch = (base, p) => { const o = { ...base }; for (const [k, v] of Object.entries(p)) { if (v === DELETE) delete o[k]; else o[k] = v; } return o; };
function ref(c, id) {
  return {
    id, _c: c,
    get: async () => snap(c, id),
    set: async (d) => { (store[c] ||= {})[id] = { ...d }; },
    update: async (p) => { store[c][id] = patch(store[c][id], p); },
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
const fakeDb = {
  collection: (c) => col(c),
  runTransaction: async (fn) => {
    const writes = [];
    const out = await fn({
      get: (x) => x.get(),
      update: (r, p) => writes.push(() => { store[r._c][r.id] = patch(store[r._c][r.id], p); }),
      set: (r, d) => writes.push(() => { (store[r._c] ||= {})[r.id] = { ...d }; }),
    });
    writes.forEach((w) => w());
    return out;
  },
};
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS', delete: () => DELETE, arrayRemove: (v) => v, arrayUnion: (v) => v } }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUser: async (uid) => ({ uid, disabled: false, emailVerified: true }) }) }));
vi.mock('../../src/app/api/services/resendService', () => ({ sendEmail: vi.fn(), sendPropertyReadyEmail: vi.fn() }));
vi.mock('../../src/app/api/services/agentNotificationService', () => ({ sendCampaignLinkOnce: vi.fn(async () => ({ sent: true })) }));
vi.mock('../../src/app/api/middleware/auth', () => ({
  verifyAuth: async (req) => {
    const uid = req.headers.get('x-test-uid');
    return uid ? { authenticated: true, uid } : { authenticated: false, error: 'Unauthorized', status: 401 };
  },
}));

const { listBsoCampaigns, resolveCampaignRole, getCampaignRole, updateManagedProperty, updateManagedDetails } = await import('../../src/app/api/services/managedCampaignService');
const { getPropertyReportAccess } = await import('../../src/app/api/services/propertyAccessService');
const bsoCampaignsRoute = (await import('../../src/app/api/bso/campaigns/route')).GET;

const OFF = 'office1';
const TEAM = 'mh';
const agent = (first, last, extra = {}) => ({ firstName: first, lastName: last, email: `${first.toLowerCase()}@office.test`, agent: true, roles: ['agent'], officeId: OFF, accountStatus: 'active', ...extra });
const prop = (userId, address, extra = {}) => ({ userId, formattedAddress: address, address: 'Suburb', visibility: true, archived: false, createdAt: '2026-11-10T00:00:00Z', stats: { views: 3 }, ...extra });

beforeEach(() => {
  process.env.MANAGED_CAMPAIGNS_ENABLED = '1';
  store = {
    officeAdminInfo: {
      [OFF]: { name: 'Office One', status: 'active', officeAdminUids: ['admin1'], bsoUids: ['alexis', 'erika', 'peta', 'gina'] },
      other: { name: 'Other Office', status: 'active', officeAdminUids: [], bsoUids: ['oscar'] },
    },
    teams: {
      [TEAM]: { name: 'Mitch Harrop Team', officeId: OFF, createdBy: 'bailey', managerUids: ['erika', 'alexis'] },
      t2: { name: 'Second Team', officeId: OFF, createdBy: 'gina', managerUids: ['gina'] },
      far: { name: 'Far Team', officeId: 'other', createdBy: 'oscar', managerUids: ['oscar'] },
    },
    users: {
      alexis: agent('Alexis', 'Munro', { teamId: TEAM }), // BSO + team manager
      erika: agent('Erika', 'Zatyko', { teamId: TEAM }), // BSO + team manager
      mitch: agent('Mitch', 'Harrop', { teamId: TEAM }),
      bailey: agent('Bailey', 'Thornley', { teamId: TEAM }),
      estelle: agent('Estelle', 'Aston', { teamId: TEAM }), // left: sign-in disabled, record kept
      peta: agent('Peta', 'Harris'), // BSO, no team role
      gina: agent('Gina', 'Second', { teamId: 't2' }), // BSO + manager of ANOTHER team
      hal: agent('Hal', 'Second', { teamId: 't2' }),
      admin1: agent('Ada', 'Admin', { agent: false, roles: [] }),
      oscar: agent('Oscar', 'Far', { officeId: 'other', teamId: 'far' }),
      olga: agent('Olga', 'Far', { officeId: 'other', teamId: 'far' }),
    },
    properties: {
      brighton: prop('mitch', '28 Brighton Cres, Robina', { managedByUid: 'alexis', createdByUid: 'estelle', createdByRole: 'agent' }),
      placid: prop('mitch', '4 Placid Ct, Varsity Lakes', { managedByUid: 'alexis', createdByUid: 'estelle', createdByRole: 'agent' }),
      byErika: prop('mitch', '7 Erika St', { managedByUid: 'erika', createdByUid: 'erika', createdByRole: 'bso' }),
      legacyRoster: prop('estelle', '9 Roster Rd', { agentId: 'r1', agentName: 'Mitch Harrop' }), // older shape, uploader's account
      baileyOwn: prop('bailey', '3 Bailey Ave'),
      byPetaForMitch: prop('mitch', '5 Peta Pl', { managedByUid: 'peta', createdByUid: 'peta', createdByRole: 'bso' }),
      petaOwn: prop('peta', '1 Peta Own'),
      petaManagedOther: prop('hal', '2 Hal Rd', { managedByUid: 'peta' }),
      t2Prop: prop('hal', '8 Second St'),
      hiddenTeam: prop('mitch', 'Hidden', { hidden: true }),
      farProp: prop('olga', '1 Far Away'),
    },
    offers: { o1: { propertyId: 'brighton', type: 'opinion', offerAmount: 1 }, o2: { propertyId: 'placid', type: 'opinion', serious: true } },
  };
});

const ids = (r) => r.campaigns.map((c) => c.id).sort();
const accessOf = (r) => Object.fromEntries(r.campaigns.map((c) => [c.id, c.access]));
const TEAM_IDS = ['baileyOwn', 'brighton', 'byErika', 'byPetaForMitch', 'legacyRoster', 'placid'];

describe('BSO Dashboard list', () => {
  it('a BSO with no team role sees exactly what they saw before: managed + owned, no team field', async () => {
    const r = await listBsoCampaigns(fakeDb, 'peta');
    expect(ids(r)).toEqual(['byPetaForMitch', 'petaManagedOther', 'petaOwn']);
    expect(accessOf(r)).toEqual({ byPetaForMitch: 'bso', petaManagedOther: 'bso', petaOwn: 'owner' });
    expect(r.team).toBeNull();
  });

  it('a BSO who manages their team also gets every campaign of that team, once each, strongest access first', async () => {
    const r = await listBsoCampaigns(fakeDb, 'erika');
    expect(ids(r)).toEqual(TEAM_IDS);
    expect(new Set(r.campaigns.map((c) => c.id)).size).toBe(r.campaigns.length); // no duplicates
    expect(accessOf(r)).toEqual({
      byErika: 'bso', // she manages it: stays 'bso', not repeated as a team campaign
      brighton: 'teamManager', placid: 'teamManager', legacyRoster: 'teamManager', baileyOwn: 'teamManager', byPetaForMitch: 'teamManager',
    });
    expect(r.team).toEqual({ id: TEAM, name: 'Mitch Harrop Team' });
    const brighton = r.campaigns.find((c) => c.id === 'brighton');
    expect(brighton).toMatchObject({ address: '28 Brighton Cres, Robina', views: 3, opinions: 1, createdByUid: 'estelle', managedByUid: 'alexis' });
    expect(brighton.sellingAgent.name).toBe('Mitch Harrop');
  });

  it('Alexis: the campaigns she manages as BSO, plus the rest of the team', async () => {
    const r = await listBsoCampaigns(fakeDb, 'alexis');
    expect(ids(r)).toEqual(TEAM_IDS);
    expect(accessOf(r)).toMatchObject({ brighton: 'bso', placid: 'bso', byErika: 'teamManager' });
  });

  it('never another team, another office, the BSO\'s non-team campaigns of others, or hidden campaigns', async () => {
    const r = await listBsoCampaigns(fakeDb, 'erika');
    for (const id of ['petaOwn', 'petaManagedOther', 't2Prop', 'farProp', 'hiddenTeam']) expect(ids(r)).not.toContain(id);
    const g = await listBsoCampaigns(fakeDb, 'gina'); // BSO + manager of another team
    expect(ids(g)).toEqual(['petaManagedOther', 't2Prop']);
    expect(accessOf(g)).toEqual({ petaManagedOther: 'teamManager', t2Prop: 'teamManager' });
  });

  it('nothing extra for an invited (not yet activated) BSO, or once they are no longer listed / no longer in the team', async () => {
    store.users.erika.accountStatus = 'invited';
    expect(ids(await listBsoCampaigns(fakeDb, 'erika'))).toEqual(['byErika']);
    store.users.erika.accountStatus = 'active';
    store.teams[TEAM].managerUids = ['alexis'];
    expect(ids(await listBsoCampaigns(fakeDb, 'erika'))).toEqual(['byErika']);
    store.teams[TEAM].managerUids = ['erika', 'alexis'];
    store.users.erika.teamId = 't2'; // moved team: the old listing alone grants nothing
    expect(ids(await listBsoCampaigns(fakeDb, 'erika'))).toEqual(['byErika']);
  });

  it('the route serves the same list (server-filtered) and refuses non-BSOs', async () => {
    const req = (uid) => new Request('http://x/api/bso/campaigns', { headers: uid ? { 'x-test-uid': uid } : {} });
    const res = await bsoCampaignsRoute(req('erika'));
    expect(res.status).toBe(200);
    expect((await res.json()).campaigns.map((c) => c.id).sort()).toEqual(TEAM_IDS);
    expect((await bsoCampaignsRoute(req('mitch'))).status).toBe(403);
    expect((await bsoCampaignsRoute(req(null))).status).toBe(401);
  });
});

describe('server-side authorisation for those campaigns (not just what the list shows)', () => {
  it('Go live / Hide / Archive and Edit work on any team campaign, through resolveCampaignRole', async () => {
    expect(await resolveCampaignRole(fakeDb, { actorUid: 'erika', property: store.properties.brighton })).toBe('teamManager');
    expect((await getCampaignRole(fakeDb, { actorUid: 'erika', propertyId: 'brighton' })).canEdit).toBe(true);
    await updateManagedProperty(fakeDb, { actorUid: 'erika', propertyId: 'brighton', action: 'hide' });
    expect(store.properties.brighton.visibility).toBe(false);
    await updateManagedProperty(fakeDb, { actorUid: 'erika', propertyId: 'brighton', action: 'show' });
    expect(store.properties.brighton.visibility).toBe(true);
    await updateManagedDetails(fakeDb, { actorUid: 'erika', propertyId: 'legacyRoster', input: { title: 'New title', price: '1250000' } });
    expect(store.properties.legacyRoster).toMatchObject({ title: 'New title', price: '1250000' });
    await updateManagedProperty(fakeDb, { actorUid: 'alexis', propertyId: 'byErika', action: 'archive' });
    expect(store.properties.byErika).toMatchObject({ archived: true, visibility: false });
  });

  it('reporting: team-manager report on team campaigns, BSO ("manager") report on the ones they manage', async () => {
    expect(await getPropertyReportAccess(fakeDb, { uid: 'erika', property: store.properties.brighton })).toBe('teamManager');
    expect(await getPropertyReportAccess(fakeDb, { uid: 'alexis', property: store.properties.brighton })).toBe('manager');
  });

  it('refused (404) for every campaign outside their team, and immediately after the manager listing is removed', async () => {
    for (const id of ['petaOwn', 't2Prop', 'farProp']) {
      await expect(updateManagedProperty(fakeDb, { actorUid: 'erika', propertyId: id, action: 'hide' }), id).rejects.toMatchObject({ status: 404 });
      expect(store.properties[id].visibility, id).toBe(true);
    }
    store.teams[TEAM].managerUids = ['alexis'];
    await expect(updateManagedProperty(fakeDb, { actorUid: 'erika', propertyId: 'brighton', action: 'hide' })).rejects.toMatchObject({ status: 404 });
    expect(await getPropertyReportAccess(fakeDb, { uid: 'erika', property: store.properties.brighton })).toBe('teamMember'); // ordinary teammate again
  });
});
