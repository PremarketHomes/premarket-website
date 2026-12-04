import { describe, it, expect, vi, beforeEach } from 'vitest';

// Buyer contact details (the "New buyer interest" email) never reach a disabled account. When the campaign owner is
// disabled the email goes to someone ALREADY authorised to see the registration in Premarket: the managing BSO, else a
// manager of the campaign's team (activated, verified, live checks). Nobody: suppressed + an admin alert with no buyer
// information. Office-agnostic: nothing here is HPH-specific.

const DELETE = Symbol('delete');
let store;
const auth = { disabled: new Set(), missing: new Set(), unverified: new Set(), failing: false };
const snap = (c, id) => ({ exists: store[c]?.[id] !== undefined, id, data: () => (store[c]?.[id] ? { ...store[c][id] } : undefined) });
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
const authApi = {
  getUser: async (uid) => {
    if (auth.failing) throw Object.assign(new Error('unavailable'), { code: 'auth/internal-error' });
    if (auth.missing.has(uid)) throw Object.assign(new Error('no user'), { code: 'auth/user-not-found' });
    return { uid, disabled: auth.disabled.has(uid), emailVerified: !auth.unverified.has(uid) };
  },
  getUserByEmail: async (email) => {
    if (auth.failing) throw Object.assign(new Error('unavailable'), { code: 'auth/internal-error' });
    const uid = Object.keys(store.users).find((k) => store.users[k].email === email);
    if (!uid || auth.missing.has(uid)) throw Object.assign(new Error('no user'), { code: 'auth/user-not-found' });
    return { uid, disabled: auth.disabled.has(uid) };
  },
};
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS', delete: () => DELETE } }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => authApi }));
const mockSend = vi.fn(async () => ({ id: 'mock' }));
vi.mock('../../src/app/api/services/resendService', () => ({ sendNewBuyerInterestEmail: (...a) => mockSend(...a) }));

const { resolveBuyerContactRecipient, contactEligibility, disabledAccountForEmail } = await import('../../src/app/api/services/buyerContactRecipients');
const { POST: notifyInterest } = await import('../../src/app/api/offers/notify-interest/route');

const OFF = 'office1';
const agent = (first, last, extra = {}) => ({ firstName: first, lastName: last, email: `${first.toLowerCase()}@office.test`, agent: true, roles: ['agent'], officeId: OFF, accountStatus: 'active', ...extra });

beforeEach(() => {
  mockSend.mockClear();
  auth.disabled = new Set(); auth.missing = new Set(); auth.unverified = new Set(); auth.failing = false;
  store = {
    officeAdminInfo: {
      [OFF]: { name: 'Office One', status: 'active', officeAdminUids: ['admin1'], bsoUids: ['alexis', 'erika', 'peta'] },
      other: { name: 'Other', status: 'active', officeAdminUids: [], bsoUids: ['oscar'] },
    },
    teams: {
      mh: { name: 'MH Team', officeId: OFF, managerUids: ['erika', 'alexis'] },
      t2: { name: 'Second', officeId: OFF, managerUids: ['gina'] },
    },
    users: {
      estelle: agent('Estelle', 'Aston', { teamId: 'mh' }),
      mitch: agent('Mitch', 'Harrop', { teamId: 'mh' }),
      alexis: agent('Alexis', 'Munro', { teamId: 'mh' }),
      erika: agent('Erika', 'Zatyko', { teamId: 'mh' }),
      peta: agent('Peta', 'Harris'), // BSO, no team
      gina: agent('Gina', 'Second', { teamId: 't2' }), // manager of ANOTHER team
      solo: agent('Solo', 'Agent'), // no team
      admin1: agent('Ada', 'Admin', { agent: false, roles: [] }),
      oscar: agent('Oscar', 'Far', { officeId: 'other' }),
    },
    properties: {
      // Estelle's own upload, roster agent Mitch, managed by Alexis (the Harrop shape before the transfer)
      roster: { userId: 'estelle', agentId: 'r1', agentName: 'Mitch Harrop', managedByUid: 'alexis', formattedAddress: '1 Roster Rd' },
      // Owned by Mitch, managed by Peta (a BSO outside the team)
      byPeta: { userId: 'mitch', managedByUid: 'peta', formattedAddress: '2 Peta Pl' },
      // Owned by Estelle, no manager: team managers only
      unmanaged: { userId: 'estelle', formattedAddress: '3 Unmanaged St' },
      // A solo agent with no team and no manager
      solo: { userId: 'solo', formattedAddress: '4 Solo Ave' },
      // Managed by a BSO of ANOTHER office
      foreign: { userId: 'solo', managedByUid: 'oscar', formattedAddress: '5 Foreign St' },
    },
    offers: {},
    emailLog: {},
    adminAlerts: {},
  };
});

const resolve = (id) => resolveBuyerContactRecipient(fakeDb, { property: store.properties[id], auth: authApi });
const pick = (r) => [r.kind, r.uid];

describe('who receives buyer contact details', () => {
  it('the owner, while their account is enabled (invited owners included, as before)', async () => {
    expect(pick(await resolve('byPeta'))).toEqual(['owner', 'mitch']);
    store.users.mitch.accountStatus = 'invited';
    expect(pick(await resolve('byPeta'))).toEqual(['owner', 'mitch']);
  });

  it('owner disabled: the managing BSO first', async () => {
    auth.disabled.add('estelle');
    expect(await resolve('roster')).toMatchObject({ kind: 'managingBso', uid: 'alexis', ownerReason: 'auth-disabled' });
    auth.disabled.add('mitch');
    expect(pick(await resolve('byPeta'))).toEqual(['managingBso', 'peta']);
  });

  it('managing BSO unavailable (no longer a BSO, invited, unverified, disabled): a manager of the campaign\'s team', async () => {
    auth.disabled.add('estelle');
    store.officeAdminInfo[OFF].bsoUids = ['erika', 'peta']; // Alexis is no longer a BSO...
    expect(pick(await resolve('roster'))).toEqual(['teamManager', 'erika']); // ...Erika manages the team
    store.officeAdminInfo[OFF].bsoUids = ['alexis', 'erika', 'peta'];
    for (const make of [
      () => { store.users.alexis.accountStatus = 'invited'; },
      () => auth.unverified.add('alexis'),
      () => auth.disabled.add('alexis'),
    ]) {
      store.users.alexis.accountStatus = 'active'; auth.unverified.delete('alexis'); auth.disabled.delete('alexis');
      make();
      expect(pick(await resolve('roster'))).toEqual(['teamManager', 'erika']);
    }
  });

  it('a campaign with no manager goes to the team\'s managers, and only ones who are activated and verified', async () => {
    auth.disabled.add('estelle');
    expect(pick(await resolve('unmanaged'))).toEqual(['teamManager', 'erika']);
    store.users.erika.accountStatus = 'invited'; // Erika before she activates
    expect(pick(await resolve('unmanaged'))).toEqual(['teamManager', 'alexis']);
    auth.unverified.add('alexis');
    expect(await resolve('unmanaged')).toMatchObject({ kind: null, uid: null, ownerReason: 'auth-disabled' });
  });

  it('the roster selling agent\'s team counts (owner outside the team, e.g. an uploader who left it)', async () => {
    store.users.estelle.teamId = undefined;
    auth.disabled.add('estelle');
    store.properties.roster.managedByUid = undefined;
    expect(pick(await resolve('roster'))).toEqual(['teamManager', 'erika']);
  });

  it('never anyone else: not another team\'s manager, not an office admin, not a BSO of another office', async () => {
    auth.disabled.add('solo');
    expect(await resolve('solo')).toMatchObject({ kind: null, uid: null, ownerReason: 'auth-disabled' });
    expect(await resolve('foreign')).toMatchObject({ kind: null, uid: null }); // Oscar is a BSO, but of another office
    store.teams.t2.managerUids.push('erika'); // listed on another team she is not in: grants nothing
    auth.disabled.add('estelle');
    store.users.alexis.accountStatus = 'invited';
    store.users.erika.accountStatus = 'invited';
    expect(await resolve('unmanaged')).toMatchObject({ kind: null, uid: null });
  });

  it('the Harrop campaigns after the transfer: owner Mitch receives them', async () => {
    auth.disabled.add('estelle');
    const transferred = { userId: 'mitch', agentId: null, agentName: null, managedByUid: 'alexis', createdByUid: 'estelle', createdByRole: 'agent' };
    expect(pick(await resolveBuyerContactRecipient(fakeDb, { property: transferred, auth: authApi }))).toEqual(['owner', 'mitch']);
  });

  it('Auth unavailable is an error, never a guess', async () => {
    auth.failing = true;
    await expect(resolve('byPeta')).rejects.toThrow('unavailable');
  });
});

describe('contactEligibility', () => {
  it.each([
    ['no user document', null, {}, 'no-user-document'],
    ['no email', { firstName: 'X' }, {}, 'no-email'],
    ['flagged disabled', { email: 'x@y', disabled: true }, {}, 'account-disabled'],
    ['deactivated', { email: 'x@y', deactivated: true }, {}, 'account-disabled'],
    ['removed status', { email: 'x@y', accountStatus: 'removed' }, {}, 'account-removed'],
    ['invited, when activation is required', { email: 'x@y', accountStatus: 'invited' }, { requireActivated: true }, 'account-not-activated'],
  ])('%s', async (_n, user, opts, reason) => {
    expect(await contactEligibility('u1', user, { ...opts, auth: authApi })).toEqual({ ok: false, reason });
  });
  it('sign-in disabled / deleted / unverified (when required)', async () => {
    auth.disabled.add('u1');
    expect((await contactEligibility('u1', { email: 'x@y' }, { auth: authApi })).reason).toBe('auth-disabled');
    auth.disabled.clear(); auth.missing.add('u1');
    expect((await contactEligibility('u1', { email: 'x@y' }, { auth: authApi })).reason).toBe('no-auth-account');
    auth.missing.clear(); auth.unverified.add('u1');
    expect(await contactEligibility('u1', { email: 'x@y' }, { auth: authApi })).toEqual({ ok: true });
    expect((await contactEligibility('u1', { email: 'x@y' }, { requireVerified: true, auth: authApi })).reason).toBe('email-unverified');
  });
});

describe('typed report addresses (disabledAccountForEmail)', () => {
  it('flags only addresses of disabled Premarket accounts', async () => {
    expect(await disabledAccountForEmail(fakeDb, 'vendor@example.com', { auth: authApi })).toBeNull();
    expect(await disabledAccountForEmail(fakeDb, 'mitch@office.test', { auth: authApi })).toBeNull();
    auth.disabled.add('estelle');
    expect(await disabledAccountForEmail(fakeDb, ' Estelle@Office.test ', { auth: authApi })).toEqual({ uid: 'estelle', reason: 'auth-disabled' });
    store.users.mitch.deactivated = true;
    expect(await disabledAccountForEmail(fakeDb, 'mitch@office.test', { auth: authApi })).toEqual({ uid: 'mitch', reason: 'account-disabled' });
    auth.failing = true;
    await expect(disabledAccountForEmail(fakeDb, 'mitch@office.test', { auth: authApi })).rejects.toThrow();
  });
});

describe('end to end through POST /api/offers/notify-interest', () => {
  const post = (offerId, propertyId) => notifyInterest(new Request('http://x/api/offers/notify-interest', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ offerId, propertyId }),
  }));
  const registration = (propertyId) => ({ propertyId, serious: true, buyerName: 'Jane Buyer', buyerEmail: 'jane@buyer.test', buyerPhone: '0400 111 222', offerAmount: 999000, nextAction: 'contact' });

  it('disabled owner: delivered once to the managing BSO, with a rerouted alert that holds no buyer details', async () => {
    auth.disabled.add('estelle');
    store.properties.roster00 = store.properties.roster;
    store.offers.offer1 = registration('roster00');
    expect(await (await post('offer1', 'roster00')).json()).toEqual({ sent: true });
    expect(mockSend).toHaveBeenCalledTimes(1);
    const args = mockSend.mock.calls[0][0];
    expect(args).toMatchObject({ agentEmail: 'alexis@office.test', agentFirstName: 'Alexis', deliveredAs: 'managingBso', buyerName: 'Jane Buyer' });
    expect(JSON.stringify(args)).not.toContain('999000');
    const alert = store.adminAlerts.buyerInterestRerouted__offer1;
    expect(alert).toMatchObject({ type: 'buyer-interest-rerouted', intendedRecipientUid: 'estelle', deliveredToUid: 'alexis', deliveredAs: 'managingBso', reason: 'auth-disabled' });
    for (const v of ['Jane Buyer', 'jane@buyer.test', '0400 111 222', '999000']) expect(JSON.stringify(alert)).not.toContain(v);
    expect(store.offers.offer1.interestNotifiedAt).toBe('TS');
    expect(await (await post('offer1', 'roster00')).json()).toEqual({ skipped: true }); // never twice
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('disabled owner, nobody authorised: suppressed with an alert, registration intact', async () => {
    auth.disabled.add('solo');
    store.properties.solo0000 = store.properties.solo;
    store.offers.offer2 = registration('solo0000');
    expect(await (await post('offer2', 'solo0000')).json()).toEqual({ skipped: true });
    expect(mockSend).not.toHaveBeenCalled();
    expect(store.adminAlerts.buyerInterestUndelivered__offer2).toMatchObject({ type: 'buyer-interest-undelivered', intendedRecipientUid: 'solo', reason: 'auth-disabled', status: 'open' });
    expect(store.offers.offer2).toMatchObject({ buyerName: 'Jane Buyer', buyerEmail: 'jane@buyer.test', offerAmount: 999000 });
    expect(store.offers.offer2.interestNotifiedAt).toBeUndefined();
  });

  it('enabled owner: unchanged behaviour, no alerts', async () => {
    store.offers.offer3 = registration('byPeta');
    expect(await (await post('offer3', 'byPeta')).json()).toEqual({ sent: true });
    expect(mockSend.mock.calls[0][0]).toMatchObject({ agentEmail: 'mitch@office.test', deliveredAs: 'owner' });
    expect(store.adminAlerts).toEqual({});
  });
});
