import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';
import { createFakeFirestore } from './helpers/fakeFirestore';

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => 'TIMESTAMP' },
}));

// The webhook now runs the SHARED payment sync (services/xeroPaymentSync.js) with the real rules;
// only the Xero HTTP layer is faked here.
const mockBatchGetInvoiceStatuses = vi.fn();
vi.mock('../../src/app/api/services/xeroService.js', () => ({
  batchGetInvoiceStatuses: (...args) => mockBatchGetInvoiceStatuses(...args),
  isXeroConnected: async () => true,
  checkXeroConnection: async () => ({ ok: true, tenantConnected: true }),
}));

let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({
  adminDb: new Proxy({}, { get: (_, prop) => fakeDb[prop] }),
}));

const SECRET = 'test-webhook-secret';

function signedRequest(bodyObj, { secret = SECRET, badSignature = false } = {}) {
  const body = JSON.stringify(bodyObj);
  const signature = badSignature
    ? 'not-a-real-signature'
    : crypto.createHmac('sha256', secret).update(Buffer.from(body)).digest('base64');
  return new Request('http://localhost/api/webhooks/xero', {
    method: 'POST',
    headers: { 'x-xero-signature': signature },
    body,
  });
}

describe('POST /api/webhooks/xero', () => {
  const originalKey = process.env.XERO_WEBHOOK_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.XERO_WEBHOOK_KEY = SECRET;
    fakeDb = createFakeFirestore({
      invoiceRuns: { run1: { status: 'sent' } },
      invoiceRunItems: { item1: { runId: 'run1', status: 'sent', xeroInvoiceId: 'inv1', totalInc: 600 } },
    });
  });

  afterEach(() => {
    process.env.XERO_WEBHOOK_KEY = originalKey;
  });

  it('fails closed (401) when XERO_WEBHOOK_KEY is not configured, before even checking the signature', async () => {
    delete process.env.XERO_WEBHOOK_KEY;
    const { POST } = await import('../../src/app/api/webhooks/xero/route.js');
    const res = await POST(signedRequest({ events: [{ resourceId: 'inv1' }] }));
    expect(res.status).toBe(401);
    expect(mockBatchGetInvoiceStatuses).not.toHaveBeenCalled();
  });

  it('rejects a request with no signature header', async () => {
    const { POST } = await import('../../src/app/api/webhooks/xero/route.js');
    const req = new Request('http://localhost/x', { method: 'POST', body: JSON.stringify({ events: [] }) });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it('rejects a request with an invalid signature', async () => {
    const { POST } = await import('../../src/app/api/webhooks/xero/route.js');
    const res = await POST(signedRequest({ events: [{ resourceId: 'inv1' }] }, { badSignature: true }));
    expect(res.status).toBe(401);
    expect(mockBatchGetInvoiceStatuses).not.toHaveBeenCalled();
  });

  it('handles the Intent to Receive handshake without touching Xero or Firestore', async () => {
    const { POST } = await import('../../src/app/api/webhooks/xero/route.js');
    const res = await POST(signedRequest({ events: [], entropy: 'abc123' }));
    expect(res.status).toBe(200);
    expect(mockBatchGetInvoiceStatuses).not.toHaveBeenCalled();
  });

  it('never fabricates PAID — fetches the real status from Xero and only writes what it actually says', async () => {
    mockBatchGetInvoiceStatuses.mockResolvedValue([
      { InvoiceID: 'inv1', Status: 'AUTHORISED', Total: 600, AmountPaid: 0, AmountCredited: 0, AmountDue: 600 },
    ]);

    const { POST } = await import('../../src/app/api/webhooks/xero/route.js');
    const res = await POST(signedRequest({ events: [{ resourceId: 'inv1', eventType: 'UPDATE' }] }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(mockBatchGetInvoiceStatuses).toHaveBeenCalledWith(['inv1']);
    const item = fakeDb._get('invoiceRunItems/item1');
    expect(item.xeroStatus).toBe('AUTHORISED');
    expect(item.paymentState).toBe('unpaid');
    expect(item.status).toBe('sent'); // never assumed paid
    expect(fakeDb._get('invoiceRuns/run1').status).toBe('sent');
    expect(data.updated).toBe(1);
  });

  it('updates correctly when Xero genuinely reports PAID (and completes the settled run)', async () => {
    mockBatchGetInvoiceStatuses.mockResolvedValue([
      { InvoiceID: 'inv1', Status: 'PAID', Total: 600, AmountPaid: 600, AmountCredited: 0, AmountDue: 0, FullyPaidOnDate: '/Date(1764460800000+0000)/' },
    ]);

    const { POST } = await import('../../src/app/api/webhooks/xero/route.js');
    const res = await POST(signedRequest({ events: [{ resourceId: 'inv1' }] }));
    expect(res.status).toBe(200);
    const item = fakeDb._get('invoiceRunItems/item1');
    expect(item.status).toBe('paid');
    expect(item.paymentState).toBe('paid');
    expect(item.paidAt).toBe('2025-11-30');
    expect(fakeDb._get('invoiceRuns/run1').status).toBe('completed');
  });

  it('deduplicates multiple events for the same invoice into a single Xero lookup', async () => {
    mockBatchGetInvoiceStatuses.mockResolvedValue([{ InvoiceID: 'inv1', Status: 'AUTHORISED', AmountDue: 600 }]);

    const { POST } = await import('../../src/app/api/webhooks/xero/route.js');
    await POST(signedRequest({ events: [{ resourceId: 'inv1' }, { resourceId: 'inv1' }] }));
    expect(mockBatchGetInvoiceStatuses).toHaveBeenCalledTimes(1);
    expect(mockBatchGetInvoiceStatuses).toHaveBeenCalledWith(['inv1']);
  });

  it('returns a 500 (so Xero retries) when the Xero API call itself fails, instead of silently succeeding', async () => {
    mockBatchGetInvoiceStatuses.mockRejectedValue(new Error('Xero API unavailable'));
    const { POST } = await import('../../src/app/api/webhooks/xero/route.js');
    const res = await POST(signedRequest({ events: [{ resourceId: 'inv1' }] }));
    expect(res.status).toBe(500);
    expect(fakeDb._get('invoiceRunItems/item1').status).toBe('sent'); // nothing changed
  });

  it('handles an empty events array with no resourceIds gracefully (no Xero call)', async () => {
    const { POST } = await import('../../src/app/api/webhooks/xero/route.js');
    const res = await POST(signedRequest({ events: [{}] }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.received).toBe(0);
    expect(mockBatchGetInvoiceStatuses).not.toHaveBeenCalled();
  });
});
