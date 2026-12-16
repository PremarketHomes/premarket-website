import { describe, it, expect, vi, beforeEach } from 'vitest';

// POST /api/emails used to send Premarket-branded "property live" / "new prospect" emails to ANY address with ANY
// name/address text for any signed-in account. These tests pin the fix (docs/security-fix-emails-endpoint.md).

const mockVerifyIdToken = vi.fn();
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken: mockVerifyIdToken }) }));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS' } }));

// Minimal in-memory Firestore: doc().get(), where().get() (==), runTransaction get/set.
function makeFakeDb() {
  const store = {};
  const docRef = (name, id) => ({
    collectionName: name, id,
    async get() { const d = (store[name] || {})[id]; return { exists: !!d, id, data: () => d }; },
  });
  return {
    _store: store,
    _seed(name, id, data) { store[name] = store[name] || {}; store[name][id] = data; },
    collection(name) {
      store[name] = store[name] || {};
      return {
        doc: (id) => docRef(name, id),
        where(field, op, value) {
          const q = {
            limit: () => q,
            async get() {
              const r = Object.entries(store[name]).filter(([, d]) => d[field] === value);
              return { empty: !r.length, size: r.length, docs: r.map(([id, d]) => ({ id, data: () => d })) };
            },
          };
          return q;
        },
      };
    },
    async runTransaction(fn) {
      return fn({ get: (ref) => ref.get(), set: (ref, data) => { store[ref.collectionName][ref.id] = { ...data }; } });
    },
  };
}

let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({
  adminDb: new Proxy({}, { get: (_, prop) => fakeDb[prop] }),
}));

const mockLive = vi.fn(async () => ({ id: 'x' }));
const mockAgent = vi.fn(async () => ({ id: 'x' }));
vi.mock('../../src/app/api/services/resendService', () => ({
  sendPropertyLiveEmail: (...a) => mockLive(...a),
  sendPropertyAgentEmail: (...a) => mockAgent(...a),
}));

function seedWorld() {
  fakeDb = makeFakeDb();
  fakeDb._seed('users', 'owner1', { firstName: 'Olive', email: 'olive@agency.test' });
  fakeDb._seed('users', 'stranger', { firstName: 'Sam' });
  fakeDb._seed('users', 'root', { firstName: 'Root', superAdmin: true, email: 'root@premarket.test' });
  fakeDb._seed('users', 'officeAdmin1', { firstName: 'Ada', officeId: 'officeA' });
  fakeDb._seed('users', 'owner2', { firstName: 'Otto', officeId: 'officeA', email: 'otto@agency.test' });
  fakeDb._seed('officeAdminInfo', 'officeA', { status: 'active', officeAdminUids: ['officeAdmin1'] });
  fakeDb._seed('properties', 'p1', {
    userId: 'owner1', formattedAddress: '1 Stored St, Robina', visibility: true,
    clientName: 'Vera Vendor', clientEmail: 'vera@vendor.test',
  });
  fakeDb._seed('properties', 'p2', { userId: 'owner2', address: '2 Office Rd', visibility: false });
}

const as = (uid, email) => mockVerifyIdToken.mockResolvedValue({ uid, email });
const post = (body, { type, token = 'tok' } = {}) => new Request(
  `http://localhost/api/emails${type ? `?type=${type}` : ''}`,
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  },
);

let POST;
beforeEach(async () => {
  vi.clearAllMocks();
  seedWorld();
  ({ POST } = await import('../../src/app/api/emails/route.js'));
});

describe('POST /api/emails — authorisation', () => {
  it('401 without a token', async () => {
    const res = await POST(post({ propertyId: 'p1' }, { token: null }));
    expect(res.status).toBe(401);
    expect(mockLive).not.toHaveBeenCalled();
  });

  it('400 when propertyId is missing — the old request shape (email/name/address only) no longer sends anything', async () => {
    as('owner1', 'olive@agency.test');
    const res = await POST(post({ email: 'olive@agency.test', name: 'Olive', address: '1 Stored St' }));
    expect(res.status).toBe(400);
    expect(mockLive).not.toHaveBeenCalled();
    expect(mockAgent).not.toHaveBeenCalled();
  });

  it('404 for a property that does not exist', async () => {
    as('owner1', 'olive@agency.test');
    expect((await POST(post({ propertyId: 'nope' }))).status).toBe(404);
  });

  it('403 when a self-registered account names someone else\'s property', async () => {
    as('stranger', 'sam@anywhere.test');
    for (const type of [undefined, 'agent']) {
      const res = await POST(post({ propertyId: 'p1', email: 'victim@elsewhere.test' }, { type }));
      expect(res.status).toBe(403);
    }
    expect(mockLive).not.toHaveBeenCalled();
    expect(mockAgent).not.toHaveBeenCalled();
  });

  it('403 for an office administrator of the listing agent\'s office (read-only access never sends)', async () => {
    as('officeAdmin1', 'ada@agency.test');
    expect((await POST(post({ propertyId: 'p2' }))).status).toBe(403);
    expect(mockLive).not.toHaveBeenCalled();
  });
});

describe('POST /api/emails — recipient', () => {
  it('the owner can send the live email to their own account address (email optional, case-insensitive)', async () => {
    as('owner1', 'Olive@Agency.test');
    expect((await POST(post({ propertyId: 'p1' }))).status).toBe(200);
    expect((await POST(post({ propertyId: 'p1', email: ' OLIVE@agency.TEST ' }))).status).toBe(200);
    expect(mockLive).toHaveBeenCalledTimes(2);
    expect(mockLive.mock.calls[0]).toEqual(['olive@agency.test', 'Olive', '1 Stored St, Robina', true]);
  });

  it('the owner cannot send to any other address — not even the vendor email they typed into the listing', async () => {
    as('owner1', 'olive@agency.test');
    for (const email of ['victim@elsewhere.test', 'vera@vendor.test']) {
      for (const type of [undefined, 'agent']) {
        const res = await POST(post({ propertyId: 'p1', email }, { type }));
        expect(res.status).toBe(403);
      }
    }
    expect(mockLive).not.toHaveBeenCalled();
    expect(mockAgent).not.toHaveBeenCalled();
  });

  it('a superAdmin may send a property\'s email to any address; the greeting is neutral for non-owners', async () => {
    as('root', 'root@premarket.test');
    expect((await POST(post({ propertyId: 'p1', email: 'Someone@Else.test' }))).status).toBe(200);
    expect(mockLive.mock.calls[0]).toEqual(['someone@else.test', null, '1 Stored St, Robina', true]);
    // To the owner's own address the owner's first name is used.
    expect((await POST(post({ propertyId: 'p1', email: 'olive@agency.test' }, { type: 'agent' }))).status).toBe(200);
    expect(mockAgent.mock.calls[0]).toEqual(['olive@agency.test', 'Olive', '1 Stored St, Robina']);
  });

  it('400 when the owner account has no email address', async () => {
    as('owner1', null);
    expect((await POST(post({ propertyId: 'p1' }))).status).toBe(400);
    expect(mockLive).not.toHaveBeenCalled();
  });
});

describe('POST /api/emails — content comes from stored records, not the request', () => {
  it('ignores name / address / visibility in the body', async () => {
    as('owner2', 'otto@agency.test');
    const res = await POST(post({
      propertyId: 'p2',
      name: '<a href="https://evil.test">Verify your account</a>',
      address: '<a href="https://evil.test">Click here</a>',
      visibility: true,
    }));
    expect(res.status).toBe(200);
    expect(mockLive.mock.calls[0]).toEqual(['otto@agency.test', 'Otto', '2 Office Rd', false]);
  });

  it('?type=agent sends the agent email with the stored address', async () => {
    as('owner2', 'otto@agency.test');
    expect((await POST(post({ propertyId: 'p2', address: 'evil' }, { type: 'agent' }))).status).toBe(200);
    expect(mockAgent.mock.calls[0]).toEqual(['otto@agency.test', 'Otto', '2 Office Rd']);
    expect(mockLive).not.toHaveBeenCalled();
  });
});

describe('POST /api/emails — rate limit', () => {
  it('allows 20 sends per account per day, then 429', async () => {
    as('owner1', 'olive@agency.test');
    for (let i = 0; i < 20; i++) expect((await POST(post({ propertyId: 'p1' }))).status).toBe(200);
    expect((await POST(post({ propertyId: 'p1' }))).status).toBe(429);
    expect(mockLive).toHaveBeenCalledTimes(20);
  });
});

describe('property live / agent email templates escape stored text', () => {
  it('name and address are never rendered as markup, and the subject stays on one line', async () => {
    const sent = [];
    vi.doMock('resend', () => ({
      Resend: class { get emails() { return { send: async (payload) => { sent.push(payload); return { id: 'x' }; } }; } },
    }));
    const real = await vi.importActual('../../src/app/api/services/resendService');
    const evilAddress = '1 St</strong><a href="https://evil.test/login">Verify now</a>\r\nBcc: x@y.test';
    const evilName = '<img src=x onerror=alert(1)>';
    await real.sendPropertyLiveEmail('olive@agency.test', evilName, evilAddress, true);
    await real.sendPropertyAgentEmail('olive@agency.test', evilName, evilAddress);
    vi.doUnmock('resend');

    expect(sent).toHaveLength(2);
    for (const payload of sent) {
      expect(payload.html).not.toContain('<a href="https://evil.test');
      expect(payload.html).not.toContain('<img src=x');
      expect(payload.html).toContain('&lt;a href=&quot;https://evil.test/login&quot;&gt;');
      expect(payload.subject).not.toMatch(/[\r\n]/);
    }
    expect(sent[1].subject).toBe('New Prospect Added: 1 St</strong><a href="https://evil.test/login">Verify now</a> Bcc: x@y.test');
  });
});
