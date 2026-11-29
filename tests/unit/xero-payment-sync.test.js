import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFakeFirestore } from './helpers/fakeFirestore';

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TIMESTAMP' } }));

// Fake Xero: a store of invoices the test controls. Records every call so we can prove the sync
// only ever READS from Xero.
let xeroInvoices; let xeroCalls; let connected; let health;
vi.mock('../../src/app/api/services/xeroService', () => ({
  isXeroConnected: async () => connected,
  batchGetInvoiceStatuses: async (ids) => { xeroCalls.push({ method: 'GET', ids: [...ids] }); return ids.map((id) => xeroInvoices[id]).filter(Boolean); },
  checkXeroConnection: async () => { xeroCalls.push({ method: 'GET', path: '/connections' }); return health; },
}));

let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));

const { syncXeroPayments, getXeroSyncStatus } = await import('../../src/app/api/services/xeroPaymentSync');
const { chargeDisplayStatus, itemFinancials } = await import('../../src/app/api/services/xeroInvoiceState');

const X = (id, o = {}) => ({ InvoiceID: id, InvoiceNumber: id.toUpperCase(), Status: 'AUTHORISED', Total: 600, AmountPaid: 0, AmountCredited: 0, AmountDue: 600, DueDateString: '2026-12-07T00:00:00', DateString: '2026-11-23T00:00:00', ...o });

beforeEach(() => {
  connected = true;
  health = { ok: true, tenantConnected: true, connectionCount: 1 };
  xeroCalls = [];
  xeroInvoices = {};
});

describe('INV-0003 (HPH, $600, 3 × $200 campaigns): the verification case', () => {
  const seed = () => createFakeFirestore({
    invoiceRuns: { ga3Iy: { status: 'sent', totalAmountInc: 600, totalProperties: 3 } },
    invoiceRunItems: {
      gBKc: {
        runId: 'ga3Iy', status: 'sent', xeroInvoiceId: '68adccd4', xeroInvoiceNumber: 'INV-0003', xeroStatus: 'AUTHORISED',
        totalInc: 600, subtotalEx: 600, gstAmount: 0, emailAttempts: 1, billingEntityKey: 'office:hph',
        properties: [{ propertyId: 'C6ok' }, { propertyId: 'MuAU' }, { propertyId: 'm_39eb' }],
      },
    },
    propertyCharges: {
      C6ok: { status: 'invoiced', runId: 'ga3Iy' },
      MuAU: { status: 'invoiced', runId: 'ga3Iy' },
      m_39eb: { status: 'invoiced', runId: 'ga3Iy' },
    },
  });

  it('once Xero shows it PAID: invoice paid, run completed, charges SHOW paid, amounts untouched, nothing written to Xero', async () => {
    fakeDb = seed();
    xeroInvoices['68adccd4'] = X('68adccd4', { Status: 'PAID', AmountPaid: 600, AmountDue: 0, FullyPaidOnDate: '/Date(1795996800000+0000)/' });

    const result = await syncXeroPayments({ runId: 'ga3Iy', trigger: 'manual' });

    const item = fakeDb._get('invoiceRunItems/gBKc');
    expect(item).toMatchObject({ status: 'paid', paymentState: 'paid', xeroStatus: 'PAID', xeroAmountPaid: 600, xeroAmountDue: 0, paidAt: '2026-11-30' });
    expect(item.totalInc).toBe(600); expect(item.subtotalEx).toBe(600); expect(item.gstAmount).toBe(0); // historical amounts unchanged

    const run = fakeDb._get('invoiceRuns/ga3Iy');
    expect(run.status).toBe('completed');
    expect(run.settlement).toMatchObject({ invoices: 1, paid: 1, received: 600, creditApplied: 0 });
    expect(run.totalAmountInc).toBe(600);
    expect(result.runsCompleted).toEqual(['ga3Iy']);

    // the 3 charges: stored status untouched ('invoiced'); displayed status derived from the invoice
    for (const id of ['C6ok', 'MuAU', 'm_39eb']) {
      const charge = fakeDb._get(`propertyCharges/${id}`);
      expect(charge.status).toBe('invoiced');
      expect(charge).not.toHaveProperty('paidAt');
      expect(chargeDisplayStatus(charge.status, item.paymentState)).toBe('paid');
    }

    expect(itemFinancials(item, '2026-11-30')).toMatchObject({ invoiced: 600, received: 600, outstanding: 0, overdue: 0 });
    expect(xeroCalls.every((c) => c.method === 'GET')).toBe(true);
    expect(fakeDb._all('invoiceRunItems')).toHaveLength(1); // no new invoice records
    expect(fakeDb._all('propertyCharges')).toHaveLength(3); // no new charges
  });

  it('REGRESSION: if today’s code marks it paid first (raw "/Date(...)/" paidAt, no amounts), the next daily sync still re-checks it, fills Xero’s figures and completes the run', async () => {
    fakeDb = seed();
    // exactly what the CURRENT production sync writes when Xero says PAID
    await fakeDb.collection('invoiceRunItems').doc('gBKc').update({ status: 'paid', xeroStatus: 'PAID', paidAt: '/Date(1795996800000+0000)/' });
    xeroInvoices['68adccd4'] = X('68adccd4', { Status: 'PAID', AmountPaid: 600, AmountDue: 0, FullyPaidOnDate: '/Date(1795996800000+0000)/' });

    await syncXeroPayments({ trigger: 'cron' });

    expect(xeroCalls[0].ids).toEqual(['68adccd4']);
    expect(fakeDb._get('invoiceRunItems/gBKc')).toMatchObject({ paymentState: 'paid', xeroAmountPaid: 600, xeroAmountDue: 0, paidAt: '2026-11-30' });
    expect(fakeDb._get('invoiceRuns/ga3Iy').status).toBe('completed');
  });

  it('before payment is applied in Xero, nothing changes to paid', async () => {
    fakeDb = seed();
    xeroInvoices['68adccd4'] = X('68adccd4');
    await syncXeroPayments({ runId: 'ga3Iy', trigger: 'manual' });
    expect(fakeDb._get('invoiceRunItems/gBKc')).toMatchObject({ status: 'sent', paymentState: 'unpaid', xeroAmountDue: 600 });
    expect(fakeDb._get('invoiceRuns/ga3Iy').status).toBe('sent');
  });
});

describe('partial payments, credit notes, voids and reversals', () => {
  const twoInvoiceRun = () => createFakeFirestore({
    invoiceRuns: { r: { status: 'sent' } },
    invoiceRunItems: {
      a: { runId: 'r', status: 'sent', xeroInvoiceId: 'a', totalInc: 600 },
      b: { runId: 'r', status: 'email_failed', xeroInvoiceId: 'b', totalInc: 400 },
    },
  });

  it('a partially paid invoice keeps the run open', async () => {
    fakeDb = twoInvoiceRun();
    xeroInvoices = { a: X('a', { Status: 'PAID', AmountPaid: 600, AmountDue: 0 }), b: X('b', { Total: 400, AmountPaid: 150, AmountDue: 250 }) };
    await syncXeroPayments({ trigger: 'cron' });
    expect(fakeDb._get('invoiceRunItems/b').paymentState).toBe('partially_paid');
    expect(fakeDb._get('invoiceRunItems/b').status).toBe('email_failed'); // delivery status kept; not "paid"
    expect(fakeDb._get('invoiceRuns/r').status).toBe('sent');
  });

  it('paid + credited (no cash) + voided settles the run — and the credit is not reported as cash', async () => {
    fakeDb = createFakeFirestore({
      invoiceRuns: { r: { status: 'partial' } },
      invoiceRunItems: {
        a: { runId: 'r', status: 'sent', xeroInvoiceId: 'a', totalInc: 600 },
        b: { runId: 'r', status: 'sent', xeroInvoiceId: 'b', totalInc: 400 },
        c: { runId: 'r', status: 'email_failed', xeroInvoiceId: 'c', totalInc: 200 },
      },
    });
    xeroInvoices = {
      a: X('a', { Status: 'PAID', AmountPaid: 600, AmountDue: 0 }),
      b: X('b', { Status: 'PAID', Total: 400, AmountCredited: 400, AmountDue: 0 }),
      c: X('c', { Status: 'VOIDED', Total: 200, AmountDue: 0 }),
    };
    await syncXeroPayments({ trigger: 'cron' });
    const run = fakeDb._get('invoiceRuns/r');
    expect(run.status).toBe('completed');
    expect(run.statusBeforeCompleted).toBe('partial');
    expect(run.settlement).toMatchObject({ paid: 1, credited: 1, voided: 1, received: 600, creditApplied: 400 });
  });

  it('a payment reversed in Xero reopens a completed run and un-pays the invoice', async () => {
    fakeDb = createFakeFirestore({
      invoiceRuns: { r: { status: 'sent' } },
      invoiceRunItems: { a: { runId: 'r', status: 'email_failed', xeroInvoiceId: 'a', totalInc: 600 } },
    });
    xeroInvoices = { a: X('a', { Status: 'PAID', AmountPaid: 600, AmountDue: 0, FullyPaidOnDate: '2026-11-30T00:00:00' }) };
    await syncXeroPayments({ trigger: 'cron' });
    expect(fakeDb._get('invoiceRuns/r').status).toBe('completed');

    // the payment is removed in Xero
    xeroInvoices = { a: X('a', { Status: 'AUTHORISED', AmountPaid: 0, AmountDue: 600 }) };
    const result = await syncXeroPayments({ trigger: 'cron' });
    expect(result.reversed).toBe(1);
    expect(result.runsReopened).toEqual(['r']);
    expect(fakeDb._get('invoiceRuns/r').status).toBe('sent');
    expect(fakeDb._get('invoiceRuns/r').settlement).toBeNull();
    expect(fakeDb._get('invoiceRunItems/a')).toMatchObject({ status: 'email_failed', paymentState: 'unpaid', paidAt: null });
  });

  it('draft, approved, sending and cancelled runs are never completed by a sync', async () => {
    for (const status of ['draft', 'approved', 'sending', 'cancelled']) {
      fakeDb = createFakeFirestore({
        invoiceRuns: { r: { status } },
        invoiceRunItems: { a: { runId: 'r', status: 'sent', xeroInvoiceId: 'a', totalInc: 600 } },
      });
      xeroInvoices = { a: X('a', { Status: 'PAID', AmountPaid: 600, AmountDue: 0 }) };
      await syncXeroPayments({ runId: 'r', trigger: 'manual' });
      expect(fakeDb._get('invoiceRuns/r').status).toBe(status);
    }
  });

  it('an invoice Xero no longer returns is counted, and left exactly as it was', async () => {
    fakeDb = createFakeFirestore({
      invoiceRuns: { r: { status: 'sent' } },
      invoiceRunItems: { a: { runId: 'r', status: 'sent', xeroInvoiceId: 'gone', totalInc: 600 } },
    });
    const result = await syncXeroPayments({ trigger: 'cron' });
    expect(result.notFoundInXero).toBe(1);
    expect(fakeDb._get('invoiceRunItems/a')).toEqual({ runId: 'r', status: 'sent', xeroInvoiceId: 'gone', totalInc: 600 });
  });
});

describe('repeat syncs and concurrent syncs are idempotent', () => {
  it('cron + manual on the same state give identical records and complete the run once', async () => {
    fakeDb = createFakeFirestore({
      invoiceRuns: { r: { status: 'sent' } },
      invoiceRunItems: { a: { runId: 'r', status: 'sent', xeroInvoiceId: 'a', totalInc: 600 } },
    });
    // Real Firestore transactions are serializable (a conflicting one retries and sees the other's
    // write); the shared fake runs them unguarded, so serialise them here to model that.
    const runTx = fakeDb.runTransaction;
    let chain = Promise.resolve();
    fakeDb.runTransaction = (fn) => { const next = chain.then(() => runTx(fn)); chain = next.catch(() => {}); return next; };
    xeroInvoices = { a: X('a', { Status: 'PAID', AmountPaid: 600, AmountDue: 0, FullyPaidOnDate: '2026-11-30T00:00:00' }) };
    const [one, two] = await Promise.all([syncXeroPayments({ trigger: 'cron' }), syncXeroPayments({ runId: 'r', trigger: 'manual' })]);
    expect(one.runsCompleted.length + two.runsCompleted.length).toBe(1);
    const snapshot = JSON.stringify([fakeDb._all('invoiceRunItems'), fakeDb._all('invoiceRuns')]);
    await syncXeroPayments({ trigger: 'cron' });
    await syncXeroPayments({ runId: 'r', trigger: 'manual' });
    expect(JSON.stringify([fakeDb._all('invoiceRunItems'), fakeDb._all('invoiceRuns')])).toBe(snapshot);
    expect(xeroCalls.every((c) => c.method === 'GET')).toBe(true);
  });
});

describe('connection health and failure reporting', () => {
  it('nothing outstanding: health check only; success recorded with lastHealthCheckAt', async () => {
    fakeDb = createFakeFirestore();
    const r = await syncXeroPayments({ trigger: 'cron', now: new Date('2026-11-30T07:00:00Z') });
    expect(r.healthCheck.ok).toBe(true);
    expect(xeroCalls).toEqual([{ method: 'GET', path: '/connections' }]);
    const s = await getXeroSyncStatus();
    expect(s).toMatchObject({ connection: 'ok', failing: false, lastSuccessAt: '2026-11-30T07:00:00.000Z', lastHealthCheckAt: '2026-11-30T07:00:00.000Z' });
  });

  it('organisation no longer connected at Xero: reported as disconnected, last success kept', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroSyncStatus: { lastSuccessAt: '2026-11-29T07:00:00.000Z', connection: 'ok' } } });
    health = { ok: false, tenantConnected: false, connectionCount: 0 };
    await expect(syncXeroPayments({ trigger: 'cron', now: new Date('2026-11-30T07:00:00Z') })).rejects.toThrow(/no longer lists/);
    const s = await getXeroSyncStatus();
    expect(s).toMatchObject({ connection: 'disconnected', failing: true, lastSuccessAt: '2026-11-29T07:00:00.000Z' });
    expect(s.lastError.kind).toBe('not_connected');
  });

  it('a token-refresh failure is reported as an auth problem, without the token', async () => {
    fakeDb = createFakeFirestore({ invoiceRunItems: { a: { runId: 'r', status: 'sent', xeroInvoiceId: 'a' } } });
    // the fake Xero read fails the way the shared token refresh does when Xero rejects the refresh token
    xeroInvoices = new Proxy({}, { get: () => { const e = new Error('Xero token refresh failed (400: invalid_grant) refresh_token=SECRETREFRESHTOKENVALUE1234567890ABCDEFGHIJ'); e.xeroAuthFailure = true; throw e; } });
    await expect(syncXeroPayments({ trigger: 'cron' })).rejects.toThrow(/invalid_grant/);
    const s = await getXeroSyncStatus();
    expect(s.connection).toBe('auth_failed');
    expect(s.lastError.kind).toBe('auth');
    expect(JSON.stringify(s)).not.toContain('SECRETREFRESHTOKENVALUE');
  });

  it('a later success clears the failing state', async () => {
    fakeDb = createFakeFirestore({ settings: { xeroSyncStatus: { connection: 'error', lastError: { at: '2026-11-29T07:00:00.000Z', message: 'x', kind: 'error' } } } });
    await syncXeroPayments({ trigger: 'cron', now: new Date('2026-11-30T07:00:00Z') });
    expect((await getXeroSyncStatus()).failing).toBe(false);
  });
});
