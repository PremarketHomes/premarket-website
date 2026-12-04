import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = { offers: {}, properties: {}, users: {}, emailLog: {}, adminAlerts: {} };
const DELETE_FIELD = Symbol('delete-field');
// Firebase sign-in accounts by uid (default: enabled, verified). `authFailure` simulates Auth being unavailable.
const authState = { disabled: new Set(), missing: new Set(), authFailure: false };
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    getUser: async (uid) => {
      if (authState.authFailure) throw Object.assign(new Error('auth unavailable'), { code: 'auth/internal-error' });
      if (authState.missing.has(uid)) throw Object.assign(new Error('no user'), { code: 'auth/user-not-found' });
      return { uid, disabled: authState.disabled.has(uid), emailVerified: true };
    },
  }),
}));

function applyUpdates(collectionName, id, updates) {
  const current = { ...state[collectionName][id] };
  for (const [key, value] of Object.entries(updates)) {
    if (value === DELETE_FIELD) delete current[key];
    else current[key] = value;
  }
  state[collectionName][id] = current;
}

function makeDocRef(collectionName, id) {
  return {
    id,
    collectionName,
    get: vi.fn(async () => {
      const data = state[collectionName]?.[id];
      return { exists: !!data, data: () => data };
    }),
    update: vi.fn(async (updates) => {
      applyUpdates(collectionName, id, updates);
    }),
    set: vi.fn(async (data) => {
      state[collectionName] = state[collectionName] || {};
      state[collectionName][id] = { ...data };
    }),
  };
}

vi.mock('../../src/app/firebase/adminApp', () => ({
  adminDb: {
    collection: (name) => ({
      doc: (id) => makeDocRef(name, id),
    }),
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => ref.get(),
        update: (ref, updates) => applyUpdates(ref.collectionName, ref.id, updates),
        set: (ref, data) => { state[ref.collectionName] = state[ref.collectionName] || {}; state[ref.collectionName][ref.id] = { ...data }; },
      };
      return fn(tx);
    },
  },
}));

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: () => ({ toMillis: () => Date.now() }),
    delete: () => DELETE_FIELD,
  },
}));

vi.mock('../../src/app/api/services/resendService', () => ({
  sendNewBuyerInterestEmail: vi.fn(async () => ({ id: 'mock-email-id' })),
}));

function makeRequest(body) {
  return new Request('http://localhost/api/offers/notify-interest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function resetState() {
  state.offers = {
    'offer-1': {
      propertyId: 'prop-1',
      serious: true,
      buyerName: 'Jane Buyer',
      buyerEmail: 'jane@example.com',
      buyerPhone: '0400 000 000',
      nextAction: 'contact',
    },
  };
  state.properties = {
    'prop-1': { userId: 'agent-1', formattedAddress: '1 Example St, Testville' },
  };
  state.users = {
    'agent-1': { email: 'agent@example.com', firstName: 'Alex' },
  };
  state.emailLog = {};
  state.adminAlerts = {};
  authState.disabled = new Set();
  authState.missing = new Set();
  authState.authFailure = false;
}

describe('POST /api/offers/notify-interest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetState();
  });

  it('sends exactly once for a genuine new registration', async () => {
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');

    const res = await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ sent: true });
    expect(sendNewBuyerInterestEmail).toHaveBeenCalledTimes(1);
    expect(sendNewBuyerInterestEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        agentEmail: 'agent@example.com',
        agentFirstName: 'Alex',
        buyerName: 'Jane Buyer',
        buyerEmail: 'jane@example.com',
        buyerPhone: '0400 000 000',
        // the emailed "View Registration" link needs these to open the exact registration
        propertyId: 'prop-1',
        offerId: 'offer-1',
      })
    );
  });

  it('never sends a second email for the same offer — a double-click, a client retry, or a resubmit after refresh', async () => {
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');

    const first = await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
    expect((await first.json())).toEqual({ sent: true });

    // Simulate two further calls for the exact same offer, as if the
    // buyer's client retried or they resubmitted after a refresh.
    const second = await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
    const third = await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));

    expect((await second.json())).toEqual({ skipped: true });
    expect((await third.json())).toEqual({ skipped: true });
    expect(sendNewBuyerInterestEmail).toHaveBeenCalledTimes(1);
  });

  it('never sends for an offer that is not a genuine registration (serious !== true)', async () => {
    state.offers['offer-2'] = { propertyId: 'prop-1', serious: false };
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');

    const res = await POST(makeRequest({ offerId: 'offer-2', propertyId: 'prop-1' }));
    expect((await res.json())).toEqual({ skipped: true });
    expect(sendNewBuyerInterestEmail).not.toHaveBeenCalled();
  });

  it('never sends when the property has no owning agent', async () => {
    state.properties['prop-1'] = { formattedAddress: '1 Example St' }; // no userId
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');

    const res = await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
    expect((await res.json())).toEqual({ skipped: true });
    expect(sendNewBuyerInterestEmail).not.toHaveBeenCalled();
  });

  it('never sends when the agent has no email on file', async () => {
    state.users['agent-1'] = { firstName: 'Alex' }; // no email
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');

    const res = await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
    expect((await res.json())).toEqual({ skipped: true });
    expect(sendNewBuyerInterestEmail).not.toHaveBeenCalled();
  });

  it('rejects a mismatched propertyId rather than trusting the client pairing', async () => {
    state.properties['prop-2'] = { userId: 'agent-1', formattedAddress: 'Somewhere else' };
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');

    const res = await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-2' }));
    expect((await res.json())).toEqual({ skipped: true });
    expect(sendNewBuyerInterestEmail).not.toHaveBeenCalled();
  });

  it('requires offerId and propertyId', async () => {
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it('returns a clean 404-equivalent for an offer that does not exist, rather than throwing', async () => {
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const res = await POST(makeRequest({ offerId: 'does-not-exist', propertyId: 'prop-1' }));
    expect((await res.json())).toEqual({ skipped: true });
  });

  it('always sends the agent the full street address, even when showSuburbOnly hides it from the public', async () => {
    // The bug this guards against: propertyAddress used to branch on
    // showSuburbOnly (a buyer-facing privacy setting) and fall back to
    // just the suburb/state for the agent's own notification — e.g.
    // "Hope Island QLD" instead of the actual street address, even
    // though the agent already owns this exact listing.
    state.properties['prop-1'] = {
      userId: 'agent-1',
      showSuburbOnly: true,
      formattedAddress: '7 Jingella Street, Hope Island QLD 4212',
      address: 'Hope Island QLD',
    };
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');

    await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));

    expect(sendNewBuyerInterestEmail).toHaveBeenCalledWith(
      expect.objectContaining({ propertyAddress: '7 Jingella Street, Hope Island QLD 4212' })
    );
  });

  it('falls back to the suburb-level address only when no street address exists at all', async () => {
    state.properties['prop-1'] = { userId: 'agent-1', location: { suburb: 'Hope Island QLD' } };
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');

    await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));

    expect(sendNewBuyerInterestEmail).toHaveBeenCalledWith(
      expect.objectContaining({ propertyAddress: 'Hope Island QLD' })
    );
  });

  it('passes through every collected registration field (finance, FHB/investor, timeframe) to the email', async () => {
    state.offers['offer-1'] = {
      ...state.offers['offer-1'],
      buyerType: 'cash',
      isFirstHomeBuyer: true,
      isInvestor: false,
      timeframe: 'asap',
    };
    const { POST } = await import('../../src/app/api/offers/notify-interest/route');
    const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');

    await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));

    expect(sendNewBuyerInterestEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        buyerType: 'cash',
        isFirstHomeBuyer: true,
        isInvestor: false,
        timeframe: 'asap',
      })
    );
  });

  describe('abuse protection (the route is public, called by the buyer page)', () => {
    it('rejects malformed ids before reading anything', async () => {
      const { POST } = await import('../../src/app/api/offers/notify-interest/route');
      for (const bad of [{ offerId: 'a/b/c', propertyId: 'prop-1' }, { offerId: 'offer-1', propertyId: '../x' }, { offerId: 'x', propertyId: 'prop-1' }, { offerId: 'o'.repeat(200), propertyId: 'prop-1' }, { offerId: { $ne: 1 }, propertyId: 'prop-1' }]) {
        expect((await POST(makeRequest(bad))).status).toBe(400);
      }
      expect((await POST(new Request('http://localhost/x', { method: 'POST', body: 'not json' }))).status).toBe(400);
    });

    it('answers every skip identically, so ids cannot be probed (the reason is only logged)', async () => {
      const { POST } = await import('../../src/app/api/offers/notify-interest/route');
      const bodies = [];
      bodies.push(await (await POST(makeRequest({ offerId: 'missing-offer', propertyId: 'prop-1' }))).json());
      bodies.push(await (await POST(makeRequest({ offerId: 'offer-1', propertyId: 'other-prop' }))).json());
      await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
      bodies.push(await (await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }))).json());
      expect(bodies).toEqual([{ skipped: true }, { skipped: true }, { skipped: true }]);
    });

    it('caps notifications per property per hour, keeps the registration, and the agent is never flooded', async () => {
      const { POST } = await import('../../src/app/api/offers/notify-interest/route');
      const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');
      for (let i = 0; i < 65; i++) {
        state.offers[`offer-${i + 100}`] = { propertyId: 'prop-1', serious: true, buyerName: `B${i}`, buyerEmail: `b${i}@example.com`, nextAction: 'contact' };
      }
      for (let i = 0; i < 65; i++) await POST(makeRequest({ offerId: `offer-${i + 100}`, propertyId: 'prop-1' }));
      expect(sendNewBuyerInterestEmail).toHaveBeenCalledTimes(60);
      expect(state.offers['offer-164'].buyerEmail).toBe('b64@example.com'); // data kept
      expect(state.offers['offer-164'].interestNotifiedAt).toBeUndefined(); // not marked sent, so a later call can still notify
      expect(state.offers['offer-164'].interestNotifyingSince).toBeUndefined(); // claim released
    });

    it('the cap is per property: another property is unaffected, and the window resets after an hour', async () => {
      const { POST } = await import('../../src/app/api/offers/notify-interest/route');
      const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');
      state.emailLog['interest_notify__prop-1'] = { windowStartMs: Date.now(), count: 60 };
      state.properties['prop-2'] = { userId: 'agent-1', formattedAddress: '2 Example St' };
      state.offers['offer-2'] = { propertyId: 'prop-2', serious: true, buyerName: 'Other', nextAction: 'contact' };
      expect(await (await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }))).json()).toEqual({ skipped: true });
      expect(await (await POST(makeRequest({ offerId: 'offer-2', propertyId: 'prop-2' }))).json()).toEqual({ sent: true });
      state.emailLog['interest_notify__prop-1'] = { windowStartMs: Date.now() - 61 * 60 * 1000, count: 60 };
      expect(await (await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }))).json()).toEqual({ sent: true });
      expect(sendNewBuyerInterestEmail).toHaveBeenCalledTimes(2);
    });
  });

  describe('a disabled owner never receives buyer contact details', () => {
    const BUYER_VALUES = ['Jane Buyer', 'jane@example.com', '0400 000 000'];

    it.each([
      ['sign-in account disabled', () => authState.disabled.add('agent-1'), 'auth-disabled'],
      ['sign-in account deleted', () => authState.missing.add('agent-1'), 'no-auth-account'],
      ['Premarket record flagged disabled', () => { state.users['agent-1'].disabled = true; }, 'account-disabled'],
      ['Premarket record deactivated', () => { state.users['agent-1'].deactivated = true; }, 'account-disabled'],
      ['account status suspended', () => { state.users['agent-1'].accountStatus = 'suspended'; }, 'account-suspended'],
    ])('%s, no authorised replacement: suppressed, admin alert without buyer details, registration kept', async (_n, disable, reason) => {
      const { POST } = await import('../../src/app/api/offers/notify-interest/route');
      const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');
      disable();
      const res = await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
      expect(await res.json()).toEqual({ skipped: true }); // same answer as every other skip: nothing to probe
      expect(sendNewBuyerInterestEmail).not.toHaveBeenCalled();

      const alert = state.adminAlerts['buyerInterestUndelivered__offer-1'];
      expect(alert).toMatchObject({ type: 'buyer-interest-undelivered', propertyId: 'prop-1', offerId: 'offer-1', intendedRecipientUid: 'agent-1', reason, status: 'open' });
      const alertText = JSON.stringify(alert);
      for (const v of BUYER_VALUES) expect(alertText).not.toContain(v);
      expect(Object.keys(alert).some((k) => /buyer|phone|email|amount|price/i.test(k))).toBe(false);

      // The registration is untouched and stays retryable (not marked notified, claim released, cap not consumed).
      expect(state.offers['offer-1']).toMatchObject({ buyerName: 'Jane Buyer', buyerEmail: 'jane@example.com', buyerPhone: '0400 000 000' });
      expect(state.offers['offer-1'].interestNotifiedAt).toBeUndefined();
      expect(state.offers['offer-1'].interestNotifyingSince).toBeUndefined();
      expect(state.emailLog['interest_notify__prop-1']).toBeUndefined();
    });

    it('a retry of the same registration keeps one alert (no duplicates) and still sends nothing', async () => {
      const { POST } = await import('../../src/app/api/offers/notify-interest/route');
      const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');
      authState.disabled.add('agent-1');
      await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
      await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
      expect(Object.keys(state.adminAlerts)).toEqual(['buyerInterestUndelivered__offer-1']);
      expect(state.adminAlerts['buyerInterestUndelivered__offer-1'].lastSeenAt).toBeDefined();
      expect(sendNewBuyerInterestEmail).not.toHaveBeenCalled();
    });

    it('once the owner is enabled again the same registration can still be delivered (nothing was lost)', async () => {
      const { POST } = await import('../../src/app/api/offers/notify-interest/route');
      const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');
      authState.disabled.add('agent-1');
      await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
      authState.disabled.delete('agent-1');
      expect(await (await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }))).json()).toEqual({ sent: true });
      expect(sendNewBuyerInterestEmail).toHaveBeenCalledTimes(1);
    });

    it('an invited (not yet activated) owner is still notified, exactly as before', async () => {
      const { POST } = await import('../../src/app/api/offers/notify-interest/route');
      state.users['agent-1'].accountStatus = 'invited';
      expect(await (await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }))).json()).toEqual({ sent: true });
      expect(state.adminAlerts).toEqual({});
    });

    it('Auth unavailable: nothing is sent, nothing is assumed, and the registration can be retried', async () => {
      const { POST } = await import('../../src/app/api/offers/notify-interest/route');
      const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');
      authState.authFailure = true;
      expect((await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }))).status).toBe(500);
      expect(sendNewBuyerInterestEmail).not.toHaveBeenCalled();
      expect(state.offers['offer-1'].interestNotifyingSince).toBeUndefined();
      authState.authFailure = false;
      expect(await (await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }))).json()).toEqual({ sent: true });
    });

    it('the email never carries a price, even when the registration document has one', async () => {
      const { POST } = await import('../../src/app/api/offers/notify-interest/route');
      const { sendNewBuyerInterestEmail } = await import('../../src/app/api/services/resendService');
      state.offers['offer-1'].offerAmount = 1234567;
      await POST(makeRequest({ offerId: 'offer-1', propertyId: 'prop-1' }));
      const args = sendNewBuyerInterestEmail.mock.calls[0][0];
      expect(JSON.stringify(args)).not.toContain('1234567');
      expect(Object.keys(args).some((k) => /amount|price/i.test(k))).toBe(false);
      expect(args.deliveredAs).toBe('owner');
    });
  });
});
