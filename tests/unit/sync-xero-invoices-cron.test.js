import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createFakeFirestore } from './helpers/fakeFirestore';

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => 'TIMESTAMP' },
}));

// The route runs the REAL shared sync (services/xeroPaymentSync.js); only Xero itself is faked.
const mockIsXeroConnected = vi.fn();
const mockBatchGetInvoiceStatuses = vi.fn();
const mockCheckXeroConnection = vi.fn();
vi.mock('../../src/app/api/services/xeroService', () => ({
  isXeroConnected: (...args) => mockIsXeroConnected(...args),
  batchGetInvoiceStatuses: (...args) => mockBatchGetInvoiceStatuses(...args),
  checkXeroConnection: (...args) => mockCheckXeroConnection(...args),
}));

let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({
  adminDb: new Proxy({}, { get: (_, prop) => fakeDb[prop] }),
}));

function makeGetRequest(authHeader) {
  const headers = new Headers();
  if (authHeader) headers.set('authorization', authHeader);
  return new Request('http://localhost/test', { method: 'GET', headers });
}

const daysAgo = (n) => new Date(Date.now() + 10 * 3600e3 - n * 86400e3).toISOString().slice(0, 10); // Brisbane calendar
const PAID = (id, total = 600) => ({ InvoiceID: id, Status: 'PAID', Total: total, AmountPaid: total, AmountCredited: 0, AmountDue: 0, FullyPaidOnDate: '2026-11-30T00:00:00' });
const UNPAID = (id, total = 600) => ({ InvoiceID: id, Status: 'AUTHORISED', Total: total, AmountPaid: 0, AmountCredited: 0, AmountDue: total, DueDateString: '2026-12-07T00:00:00' });

describe('GET /api/cron/sync-xero-invoices (daily 5pm Brisbane)', () => {
  const originalSecret = process.env.CRON_SECRET;
  beforeEach(() => {
    fakeDb = createFakeFirestore();
    vi.clearAllMocks();
    process.env.CRON_SECRET = 'test-secret';
    mockIsXeroConnected.mockResolvedValue(true);
    mockCheckXeroConnection.mockResolvedValue({ ok: true, tenantConnected: true, connectionCount: 1 });
  });
  afterEach(() => { process.env.CRON_SECRET = originalSecret; });

  it('401s without the correct CRON_SECRET bearer token', async () => {
    const { GET } = await import('../../src/app/api/cron/sync-xero-invoices/route.js');
    const res = await GET(makeGetRequest('Bearer wrong'));
    expect(res.status).toBe(401);
    expect(mockBatchGetInvoiceStatuses).not.toHaveBeenCalled();
  });

  it('when Xero is not connected: skips, calls nothing, and records the problem for the dashboard', async () => {
    mockIsXeroConnected.mockResolvedValue(false);
    const { GET } = await import('../../src/app/api/cron/sync-xero-invoices/route.js');
    const res = await GET(makeGetRequest('Bearer test-secret'));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.skipped).toBe(true);
    expect(mockBatchGetInvoiceStatuses).not.toHaveBeenCalled();
    const status = fakeDb._get('settings/xeroSyncStatus');
    expect(status.connection).toBe('disconnected');
    expect(status.lastError.kind).toBe('not_connected');
    expect(status.lastSuccessAt).toBeUndefined();
  });

  it('syncs every invoice that could still change — including email-failed and just-created ones — and skips voided', async () => {
    fakeDb = createFakeFirestore({
      invoiceRuns: { run1: { status: 'sent' }, run2: { status: 'partial' } },
      invoiceRunItems: {
        sent: { runId: 'run1', status: 'sent', xeroInvoiceId: 'inv-sent', totalInc: 600 },
        emailFailed: { runId: 'run2', status: 'email_failed', xeroInvoiceId: 'inv-emailfailed', totalInc: 200 },
        created: { runId: 'run2', status: 'invoice_created', xeroInvoiceId: 'inv-created', totalInc: 200 },
        voided: { runId: 'run2', status: 'voided', xeroInvoiceId: 'inv-voided', totalInc: 200 },
        neverSent: { runId: 'run2', status: 'pending' },
      },
    });
    mockBatchGetInvoiceStatuses.mockResolvedValue([PAID('inv-sent'), PAID('inv-emailfailed', 200), UNPAID('inv-created', 200)]);

    const { GET } = await import('../../src/app/api/cron/sync-xero-invoices/route.js');
    const res = await GET(makeGetRequest('Bearer test-secret'));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(mockBatchGetInvoiceStatuses).toHaveBeenCalledTimes(1);
    expect([...mockBatchGetInvoiceStatuses.mock.calls[0][0]].sort()).toEqual(['inv-created', 'inv-emailfailed', 'inv-sent']);
    expect(data.checked).toBe(3);
    // email delivery never decided the financial state
    expect(fakeDb._get('invoiceRunItems/emailFailed').paymentState).toBe('paid');
    expect(fakeDb._get('invoiceRunItems/created').paymentState).toBe('unpaid');
    expect(fakeDb._get('invoiceRuns/run1').status).toBe('completed');
    expect(fakeDb._get('invoiceRuns/run2').status).toBe('partial'); // one invoice still owing
    expect(fakeDb._get('settings/xeroSyncStatus').lastSuccessAt).toBeTruthy();
  });

  it('re-checks recently paid invoices (so a reversal in Xero is noticed) but not long-settled ones', async () => {
    fakeDb = createFakeFirestore({
      invoiceRuns: { run1: { status: 'completed', statusBeforeCompleted: 'sent' } },
      invoiceRunItems: {
        recent: { runId: 'run1', status: 'paid', paymentState: 'paid', xeroInvoiceId: 'inv-recent', paidAt: daysAgo(3), totalInc: 600 },
        old: { runId: 'run1', status: 'paid', paymentState: 'paid', xeroInvoiceId: 'inv-old', paidAt: daysAgo(200), totalInc: 600 },
      },
    });
    mockBatchGetInvoiceStatuses.mockResolvedValue([PAID('inv-recent')]);
    const { GET } = await import('../../src/app/api/cron/sync-xero-invoices/route.js');
    await GET(makeGetRequest('Bearer test-secret'));
    expect(mockBatchGetInvoiceStatuses.mock.calls[0][0]).toEqual(['inv-recent']);
  });

  it('with nothing outstanding: a read-only connection health check instead (keeps Xero from lapsing)', async () => {
    fakeDb = createFakeFirestore({ invoiceRunItems: { v: { status: 'voided', xeroInvoiceId: 'x' } } });
    const { GET } = await import('../../src/app/api/cron/sync-xero-invoices/route.js');
    const res = await GET(makeGetRequest('Bearer test-secret'));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(mockBatchGetInvoiceStatuses).not.toHaveBeenCalled();
    expect(mockCheckXeroConnection).toHaveBeenCalledTimes(1);
    expect(data.healthCheck.ok).toBe(true);
    const status = fakeDb._get('settings/xeroSyncStatus');
    expect(status.lastHealthCheckAt).toBeTruthy();
    expect(status.connection).toBe('ok');
  });

  it('a Xero failure returns 500 and is recorded (message only, tokens redacted); nothing is changed', async () => {
    fakeDb = createFakeFirestore({
      invoiceRuns: { run1: { status: 'sent' } },
      invoiceRunItems: { a: { runId: 'run1', status: 'sent', xeroInvoiceId: 'inv1', totalInc: 600 } },
    });
    mockBatchGetInvoiceStatuses.mockRejectedValue(new Error('Xero API GET /Invoices failed (503): upstream down token=eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop'));
    const { GET } = await import('../../src/app/api/cron/sync-xero-invoices/route.js');
    const res = await GET(makeGetRequest('Bearer test-secret'));
    expect(res.status).toBe(500);
    expect(fakeDb._get('invoiceRunItems/a').status).toBe('sent');
    const status = fakeDb._get('settings/xeroSyncStatus');
    expect(status.connection).toBe('error');
    expect(status.lastError.kind).toBe('xero_api');
    expect(status.lastError.message).toContain('503');
    expect(status.lastError.message).not.toMatch(/eyJ/);
  });

  it('is idempotent: running twice leaves exactly the same records', async () => {
    fakeDb = createFakeFirestore({
      invoiceRuns: { run1: { status: 'sent' } },
      invoiceRunItems: { a: { runId: 'run1', status: 'sent', xeroInvoiceId: 'inv1', totalInc: 600 } },
    });
    mockBatchGetInvoiceStatuses.mockResolvedValue([PAID('inv1')]);
    const { GET } = await import('../../src/app/api/cron/sync-xero-invoices/route.js');
    await GET(makeGetRequest('Bearer test-secret'));
    const once = { item: fakeDb._get('invoiceRunItems/a'), run: fakeDb._get('invoiceRuns/run1') };
    const res2 = await GET(makeGetRequest('Bearer test-secret'));
    const data2 = await res2.json();
    expect(fakeDb._get('invoiceRunItems/a')).toEqual(once.item);
    expect({ ...fakeDb._get('invoiceRuns/run1') }).toEqual(once.run);
    expect(data2.changed).toBe(0);
    expect(data2.runsCompleted).toEqual([]);
  });
});
