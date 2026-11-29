import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFakeFirestore } from './helpers/fakeFirestore';

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS', delete: () => 'DEL' } }));
let fakeDb;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));
vi.mock('../../src/app/api/middleware/auth', () => ({ verifyAdmin: async () => ({ authenticated: true, uid: 'admin' }) }));
vi.mock('../../src/app/api/services/xeroService', () => ({ sendInvoice: vi.fn(), getInvoiceById: vi.fn(), deleteDraftInvoice: vi.fn() }));
vi.mock('../../src/app/api/services/invoiceDelivery', () => ({ checkInvoiceDelivery: vi.fn() }));

const props = [{ propertyId: 'C6ok', totalInc: 200 }, { propertyId: 'MuAU', totalInc: 200 }, { propertyId: 'm_39eb', totalInc: 200 }];
const seed = (itemExtra) => createFakeFirestore({
  invoiceRuns: { ga3Iy: { status: 'completed' } },
  invoiceRunItems: { gBKc: { runId: 'ga3Iy', xeroInvoiceId: '68ad', xeroInvoiceNumber: 'INV-0003', totalInc: 600, properties: props, ...itemExtra } },
  propertyCharges: { C6ok: { status: 'invoiced' }, MuAU: { status: 'invoiced' }, m_39eb: { status: 'invoiced' } },
  properties: { C6ok: { formattedAddress: '1 Greenwich Avenue, Pimpama' }, MuAU: { formattedAddress: '73 Riverwalk Ave, Robina' }, m_39eb: { formattedAddress: '194/2 Bella Ave, Robina' } },
});

async function getRun() {
  const { GET } = await import('../../src/app/api/admin/invoicing/runs/[runId]/route.js');
  const res = await GET(new Request('http://localhost/x'), { params: Promise.resolve({ runId: 'ga3Iy' }) });
  return res.json();
}

describe('GET /api/admin/invoicing/runs/[runId] — charges show their invoice’s payment state', () => {
  beforeEach(() => vi.clearAllMocks());

  it('INV-0003 paid in Xero: all three $200 charges display PAID, stored status stays invoiced, nothing is written', async () => {
    fakeDb = seed({ status: 'paid', paymentState: 'paid', xeroStatus: 'PAID', xeroTotal: 600, xeroAmountPaid: 600, xeroAmountCredited: 0, xeroAmountDue: 0 });
    const before = JSON.stringify(fakeDb._all('propertyCharges'));
    const data = await getRun();
    const item = data.items[0];
    expect(item.financials).toMatchObject({ paymentState: 'paid', invoiced: 600, received: 600, outstanding: 0 });
    expect(item.properties.map((p) => [p.chargeStatus, p.chargeDisplayStatus])).toEqual([['invoiced', 'paid'], ['invoiced', 'paid'], ['invoiced', 'paid']]);
    expect(JSON.stringify(fakeDb._all('propertyCharges'))).toBe(before);
  });

  it('part-paid invoice: charges display PART PAID; unpaid: they stay INVOICED', async () => {
    fakeDb = seed({ status: 'sent', paymentState: 'partially_paid', xeroTotal: 600, xeroAmountPaid: 200, xeroAmountCredited: 0, xeroAmountDue: 400 });
    expect((await getRun()).items[0].properties.every((p) => p.chargeDisplayStatus === 'part_paid')).toBe(true);
    fakeDb = seed({ status: 'sent', paymentState: 'unpaid', xeroTotal: 600, xeroAmountPaid: 0, xeroAmountCredited: 0, xeroAmountDue: 600 });
    expect((await getRun()).items[0].properties.every((p) => p.chargeDisplayStatus === 'invoiced')).toBe(true);
  });
});
