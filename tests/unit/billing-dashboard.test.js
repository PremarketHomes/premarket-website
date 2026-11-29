import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFakeFirestore } from './helpers/fakeFirestore';
import { summarizeBilling } from '../../src/app/api/services/billingDashboard';

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS' } }));
let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));
vi.mock('../../src/app/api/middleware/auth', () => ({ verifyAdmin: async () => ({ authenticated: true, uid: 'admin' }) }));
vi.mock('../../src/app/api/services/xeroService', () => ({}));

const TODAY = '2026-11-30';
const item = (o) => ({ xeroInvoiceId: o.id, runId: 'r1', propertyCount: 1, billingEntityKey: o.id, xeroInvoiceDate: '2026-11-23', ...o });

describe('summarizeBilling — figures from Xero’s own amounts', () => {
  const runs = [
    { id: 'r1', status: 'sent', totalAgencies: 5, totalProperties: 5 },
    { id: 'r2', status: 'completed', totalAgencies: 1, totalProperties: 3 },
  ];
  const items = [
    item({ id: 'paid', paymentState: 'paid', xeroTotal: 600, xeroAmountPaid: 600, xeroAmountCredited: 0, xeroAmountDue: 0, xeroDueDate: '2026-12-07' }),
    item({ id: 'part', paymentState: 'partially_paid', xeroTotal: 400, xeroAmountPaid: 150, xeroAmountCredited: 0, xeroAmountDue: 250, xeroDueDate: '2026-12-07' }),
    item({ id: 'overdue', paymentState: 'unpaid', xeroTotal: 200, xeroAmountPaid: 0, xeroAmountCredited: 0, xeroAmountDue: 200, xeroDueDate: '2026-11-20' }),
    item({ id: 'credited', paymentState: 'credited', xeroTotal: 300, xeroAmountPaid: 0, xeroAmountCredited: 300, xeroAmountDue: 0, xeroDueDate: '2026-12-07' }),
    item({ id: 'voided', paymentState: 'voided', xeroTotal: 999, xeroAmountDue: 0, xeroDueDate: '2026-11-01' }),
    item({ id: 'inv3', runId: 'r2', paymentState: 'paid', xeroTotal: 600, xeroAmountPaid: 600, xeroAmountCredited: 0, xeroAmountDue: 0, xeroInvoiceNumber: 'INV-0003' }),
    { runId: 'r1', status: 'error', totalInc: 200 }, // no Xero invoice: never counted
  ];
  const s = summarizeBilling({ runs, items, today: TODAY });

  it('distinguishes invoiced, cash received, credits, outstanding and overdue', () => {
    expect(s.totals).toMatchObject({
      invoiced: 2100,      // 600 + 400 + 200 + 300 + 600 (voided excluded)
      received: 1350,      // 600 + 150 + 600 — the credit note is NOT cash
      credited: 300,
      outstanding: 450,    // 250 + 200
      overdue: 200,        // only the invoice past its Xero due date
      overdueCount: 1,
      partiallyPaidCount: 1,
      partiallyPaidOutstanding: 250,
      voidedCount: 1,
      voidedAmount: 999,
      invoiceCount: 5,
      unverifiedCount: 0,
    });
  });

  it('invoiced = received + credited + outstanding (every dollar accounted for)', () => {
    expect(s.totals.received + s.totals.credited + s.totals.outstanding).toBe(s.totals.invoiced);
  });

  it('completed runs never appear as unsettled; open runs show what is owed and overdue', () => {
    expect(s.unsettledRuns.map((r) => r.id)).toEqual(['r1']);
    expect(s.unsettledRuns[0]).toMatchObject({ outstanding: 450, overdue: 200 });
  });

  it('a fully paid run that has not been completed yet (pre-sync) is still not listed as unsettled', () => {
    const t = summarizeBilling({ runs: [{ id: 'x', status: 'sent' }], items: [item({ id: 'a', runId: 'x', paymentState: 'paid', xeroTotal: 600, xeroAmountPaid: 600, xeroAmountDue: 0 })], today: TODAY });
    expect(t.unsettledRuns).toEqual([]);
  });

  it('groups by Xero invoice month and keeps the chart’s field names', () => {
    expect(s.monthlyData).toHaveLength(1);
    // every invoice above is dated 23 Nov, so November carries all of it
    expect(s.monthlyData[0]).toMatchObject({ month: '2026-11', invoiced: 2100, totalAmount: 2100, received: 1350, paidAmount: 1350, credited: 300, outstanding: 450, outstandingAmount: 450, overdue: 200 });
  });

  it('an older record with Status only is counted from that Status and flagged as unverified', () => {
    const t = summarizeBilling({ runs: [{ id: 'x', status: 'sent' }], items: [{ runId: 'x', xeroInvoiceId: 'a', xeroStatus: 'AUTHORISED', totalInc: 600 }], today: TODAY });
    expect(t.totals).toMatchObject({ invoiced: 600, received: 0, outstanding: 600, unverifiedCount: 1 });
  });
});

describe('GET /api/admin/invoicing/analytics', () => {
  beforeEach(() => {
    fakeDb = createFakeFirestore({
      invoiceRuns: {
        open: { status: 'sent', totalAgencies: 1, totalProperties: 1 },
        done: { status: 'completed', totalAgencies: 1, totalProperties: 3 },
        draft: { status: 'draft' },
      },
      invoiceRunItems: {
        a: { runId: 'open', xeroInvoiceId: 'a', paymentState: 'unpaid', xeroTotal: 200, xeroAmountPaid: 0, xeroAmountCredited: 0, xeroAmountDue: 200, xeroDueDate: '2026-01-01', xeroInvoiceDate: '2025-12-18' },
        b: { runId: 'done', xeroInvoiceId: 'b', paymentState: 'paid', xeroTotal: 600, xeroAmountPaid: 600, xeroAmountCredited: 0, xeroAmountDue: 0, xeroInvoiceDate: '2026-11-23' },
        c: { runId: 'draft', totalInc: 999 },
      },
      settings: { xeroSyncStatus: { connection: 'ok', lastSuccessAt: '2026-11-30T07:00:00.000Z', lastAttemptAt: '2026-11-30T07:00:00.000Z' } },
    });
  });

  it('returns totals, unsettled runs (completed excluded, drafts ignored) and the sync health', async () => {
    const { GET } = await import('../../src/app/api/admin/invoicing/analytics/route.js');
    const res = await GET(new Request('http://localhost/api/admin/invoicing/analytics'));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.totals).toMatchObject({ invoiced: 800, received: 600, outstanding: 200, overdue: 200 });
    expect(data.unsettledRuns.map((r) => r.id)).toEqual(['open']);
    expect(data.sync).toMatchObject({ connection: 'ok', failing: false, lastSuccessAt: '2026-11-30T07:00:00.000Z' });
    expect(data.monthlyData.map((m) => m.month)).toEqual(['2025-12', '2026-11']);
    expect(JSON.stringify(data)).not.toMatch(/access_token|refresh_token/);
  });
});
