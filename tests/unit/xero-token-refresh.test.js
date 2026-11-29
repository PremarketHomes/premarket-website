import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createFakeFirestore } from './helpers/fakeFirestore';

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS' } }));
let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));

const xero = await import('../../src/app/api/services/xeroService');

const TOKEN_URL = 'https://identity.xero.com/connect/token';
let requests; let refreshCount;
const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data) });

function fakeXero({ refreshDelayMs = 20, refreshFails = false, onApi } = {}) {
  return vi.fn(async (url, init = {}) => {
    const u = String(url);
    requests.push({ url: u, method: init.method || 'GET', auth: init.headers?.Authorization });
    if (u === TOKEN_URL) {
      refreshCount += 1;
      await new Promise((r) => setTimeout(r, refreshDelayMs));
      if (refreshFails) return json({ error: 'invalid_grant' }, 400);
      return json({ access_token: `ACCESS_${refreshCount}`, refresh_token: `REFRESH_${refreshCount}`, expires_in: 1800 });
    }
    if (onApi) { const r = await onApi(init); if (r) return r; }
    return json({ Organisations: [{ Name: 'Premarket' }] });
  });
}

const expired = () => ({ access_token: 'ACCESS_OLD', refresh_token: 'REFRESH_OLD', expires_at: Date.now() - 1000, tenant_id: 'TEN' });
const tokens = () => fakeDb._get('settings/xeroTokens');

beforeEach(() => {
  requests = []; refreshCount = 0;
  process.env.XERO_CLIENT_ID = 'cid'; process.env.XERO_CLIENT_SECRET = 'csecret';
});
afterEach(() => vi.unstubAllGlobals());

describe('one shared, serialised token refresh', () => {
  it('ten concurrent Xero requests with an expired token cause exactly ONE refresh, and all use the new token', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroTokens: expired() } });
    vi.stubGlobal('fetch', fakeXero());
    await Promise.all(Array.from({ length: 10 }, () => xero.makeXeroRequest('GET', '/Organisation')));
    expect(refreshCount).toBe(1);
    const api = requests.filter((r) => r.url !== TOKEN_URL);
    expect(api).toHaveLength(10);
    expect(api.every((r) => r.auth === 'Bearer ACCESS_1')).toBe(true);
    expect(tokens()).toMatchObject({ access_token: 'ACCESS_1', refresh_token: 'REFRESH_1', tenant_id: 'TEN', refreshLease: null });
  });

  it('another instance already refreshing (lease held): this one waits and uses its token — no second refresh', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroTokens: { ...expired(), refreshLease: { id: 'other', until: Date.now() + 10000 } } } });
    vi.stubGlobal('fetch', fakeXero());
    setTimeout(() => {
      // the other instance finishes: stores its rotated tokens and releases the lease
      fakeDb._store.set('settings/xeroTokens', { access_token: 'ACCESS_OTHER', refresh_token: 'REFRESH_OTHER', expires_at: Date.now() + 1800e3, tenant_id: 'TEN', refreshLease: null });
    }, 400);
    const t = await xero.getValidAccessToken();
    expect(t.access_token).toBe('ACCESS_OTHER');
    expect(refreshCount).toBe(0);
  });

  it('an abandoned lease (expired) is taken over, so a crashed instance cannot block Xero forever', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroTokens: { ...expired(), refreshLease: { id: 'crashed', until: Date.now() - 1 } } } });
    vi.stubGlobal('fetch', fakeXero());
    const t = await xero.getValidAccessToken();
    expect(refreshCount).toBe(1);
    expect(t.access_token).toBe('ACCESS_1');
    expect(tokens().refreshLease).toBeNull();
  });

  it('a rejected refresh keeps the stored credentials, releases the lease, and never puts a token in the error', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroTokens: expired() } });
    vi.stubGlobal('fetch', fakeXero({ refreshFails: true }));
    const err = await xero.makeXeroRequest('GET', '/Organisation').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('Xero token refresh failed (400: invalid_grant)');
    expect(err.xeroAuthFailure).toBe(true);
    expect(err.message).not.toMatch(/REFRESH_OLD|ACCESS_OLD|csecret/);
    expect(tokens()).toMatchObject({ access_token: 'ACCESS_OLD', refresh_token: 'REFRESH_OLD', refreshLease: null });
    expect(requests.filter((r) => r.url !== TOKEN_URL)).toHaveLength(0); // no API call with a bad token
  });

  it('a 401 on a token another request has ALREADY replaced reuses the replacement instead of refreshing again', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroTokens: { access_token: 'ACCESS_OLD', refresh_token: 'REFRESH_OLD', expires_at: Date.now() + 1800e3, tenant_id: 'TEN' } } });
    vi.stubGlobal('fetch', fakeXero({
      onApi: async (init) => {
        if (init.headers.Authorization === 'Bearer ACCESS_OLD') {
          // meanwhile another instance refreshed and stored a new token
          fakeDb._store.set('settings/xeroTokens', { access_token: 'ACCESS_NEW', refresh_token: 'REFRESH_NEW', expires_at: Date.now() + 1800e3, tenant_id: 'TEN' });
          return json({ error: 'unauthorized' }, 401);
        }
        return null;
      },
    }));
    const out = await xero.makeXeroRequest('GET', '/Organisation');
    expect(out.Organisations[0].Name).toBe('Premarket');
    expect(refreshCount).toBe(0);
    expect(requests.map((r) => r.auth)).toEqual(['Bearer ACCESS_OLD', 'Bearer ACCESS_NEW']);
  });

  it('a 401 on the CURRENT token forces one refresh, then retries once', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroTokens: { access_token: 'ACCESS_OLD', refresh_token: 'REFRESH_OLD', expires_at: Date.now() + 1800e3, tenant_id: 'TEN' } } });
    vi.stubGlobal('fetch', fakeXero({ onApi: async (init) => (init.headers.Authorization === 'Bearer ACCESS_OLD' ? json({}, 401) : null) }));
    await xero.makeXeroRequest('GET', '/Organisation');
    expect(refreshCount).toBe(1);
    expect(tokens().refresh_token).toBe('REFRESH_1');
  });

  it('a fresh token is used as-is: no refresh, no lease, no write', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroTokens: { access_token: 'ACCESS_OK', refresh_token: 'R', expires_at: Date.now() + 1800e3, tenant_id: 'TEN' } } });
    vi.stubGlobal('fetch', fakeXero());
    await xero.makeXeroRequest('GET', '/Organisation');
    expect(refreshCount).toBe(0);
    expect(tokens().refreshLease).toBeUndefined();
  });
});

describe('checkXeroConnection — the lightweight health check', () => {
  it('is a single GET to /connections through the shared token, and confirms our tenant', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroTokens: expired() } });
    vi.stubGlobal('fetch', fakeXero({ onApi: async () => json([{ id: 'c1', tenantId: 'TEN' }]) }));
    const r = await xero.checkXeroConnection();
    expect(r).toMatchObject({ ok: true, tenantConnected: true });
    const api = requests.filter((x) => x.url !== TOKEN_URL);
    expect(api).toEqual([{ url: 'https://api.xero.com/connections', method: 'GET', auth: 'Bearer ACCESS_1' }]);
    expect(refreshCount).toBe(1); // the quiet-day refresh that keeps the 60-day window alive
  });

  it('reports not connected when Xero no longer lists our organisation', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroTokens: { access_token: 'A', refresh_token: 'R', expires_at: Date.now() + 1800e3, tenant_id: 'TEN' } } });
    vi.stubGlobal('fetch', fakeXero({ onApi: async () => json([{ id: 'c9', tenantId: 'SOMEONE-ELSE' }]) }));
    expect(await xero.checkXeroConnection()).toMatchObject({ ok: false, tenantConnected: false });
  });
});

describe('batchGetInvoiceStatuses', () => {
  it('reads in chunks of at most 40 ids, de-duplicated, GET only', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroTokens: { access_token: 'A', refresh_token: 'R', expires_at: Date.now() + 1800e3, tenant_id: 'TEN' } } });
    vi.stubGlobal('fetch', fakeXero({ onApi: async () => json({ Invoices: [] }) }));
    const ids = Array.from({ length: 85 }, (_, i) => `id${i}`);
    await xero.batchGetInvoiceStatuses([...ids, 'id0', 'id1']);
    const api = requests.filter((r) => r.url !== TOKEN_URL);
    expect(api).toHaveLength(3);
    expect(api.every((r) => r.method === 'GET' && r.url.includes('/Invoices?IDs='))).toBe(true);
    expect(api.map((r) => new URL(r.url).searchParams.get('IDs').split(',').length)).toEqual([40, 40, 5]);
  });
});
