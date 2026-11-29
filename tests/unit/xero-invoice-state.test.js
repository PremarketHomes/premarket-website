import { describe, it, expect } from 'vitest';
import {
  xeroDate, brisbaneToday, financialsFromXeroInvoice, paymentStateOf, isOverdue, buildItemPaymentUpdate,
  itemFinancials, runIsSettled, chargeDisplayStatus, safeErrorMessage,
} from '../../src/app/api/services/xeroInvoiceState';

const inv = (o) => ({ InvoiceID: 'i1', Status: 'AUTHORISED', Total: 600, AmountPaid: 0, AmountCredited: 0, AmountDue: 600, ...o });
const state = (o) => paymentStateOf(financialsFromXeroInvoice(inv(o)));

describe('Xero dates and the Brisbane calendar', () => {
  it('reads both of Xero’s date formats', () => {
    expect(xeroDate('/Date(1795996800000+0000)/')).toBe('2026-11-30');
    expect(xeroDate('2026-12-07T00:00:00')).toBe('2026-12-07');
    expect(xeroDate(null)).toBeNull();
    expect(xeroDate('rubbish')).toBeNull();
  });
  it('uses the Brisbane date (UTC+10, no daylight saving)', () => {
    expect(brisbaneToday(new Date('2026-11-30T13:59:00Z'))).toBe('2026-11-30');
    expect(brisbaneToday(new Date('2026-11-30T14:00:00Z'))).toBe('2026-12-01');
  });
});

describe('payment state — only from Xero’s own figures', () => {
  it('fully paid in cash', () => expect(state({ Status: 'PAID', AmountPaid: 600, AmountDue: 0 })).toBe('paid'));
  it('partially paid (cash) stays owing', () => expect(state({ AmountPaid: 250, AmountDue: 350 })).toBe('partially_paid'));
  it('a credit note that reduces the balance is NOT cash, but it is a part-settlement', () => {
    expect(state({ AmountCredited: 200, AmountDue: 400 })).toBe('partially_paid');
  });
  it('settled entirely by credit note = credited (no cash received)', () => {
    expect(state({ Status: 'PAID', AmountCredited: 600, AmountDue: 0 })).toBe('credited');
  });
  it('settled by cash + credit = paid (cash part reported separately)', () => {
    expect(state({ Status: 'PAID', AmountPaid: 400, AmountCredited: 200, AmountDue: 0 })).toBe('paid');
  });
  it('voided and deleted invoices are never owed and never paid', () => {
    expect(state({ Status: 'VOIDED' })).toBe('voided');
    expect(state({ Status: 'DELETED' })).toBe('voided');
  });
  it('unissued drafts are not owed yet', () => expect(state({ Status: 'DRAFT' })).toBe('draft'));
  it('a reversed payment (Xero back to AUTHORISED, AmountPaid 0) is unpaid again', () => {
    expect(state({ Status: 'AUTHORISED', AmountPaid: 0, AmountDue: 600 })).toBe('unpaid');
  });
  it('with no amounts (older records), only Xero’s Status is used', () => {
    expect(paymentStateOf({ status: 'PAID', amountDue: null })).toBe('paid');
    expect(paymentStateOf({ status: 'AUTHORISED', amountDue: null })).toBe('unpaid');
  });
});

describe('overdue', () => {
  it('is owing AND past the Xero due date (Brisbane calendar), never just one of those', () => {
    expect(isOverdue({ paymentState: 'unpaid', amountDue: 600, dueDate: '2026-11-29' }, '2026-11-30')).toBe(true);
    expect(isOverdue({ paymentState: 'unpaid', amountDue: 600, dueDate: '2026-11-30' }, '2026-11-30')).toBe(false); // due today is not overdue
    expect(isOverdue({ paymentState: 'partially_paid', amountDue: 50, dueDate: '2026-11-01' }, '2026-11-30')).toBe(true);
    expect(isOverdue({ paymentState: 'paid', amountDue: 0, dueDate: '2026-11-01' }, '2026-11-30')).toBe(false);
    expect(isOverdue({ paymentState: 'voided', amountDue: 0, dueDate: '2026-11-01' }, '2026-11-30')).toBe(false);
  });
});

describe('buildItemPaymentUpdate — what a sync writes onto an invoice record', () => {
  it('paid: mirrors Xero, marks paid with Xero’s fully-paid date, remembers the previous status', () => {
    const u = buildItemPaymentUpdate({ status: 'email_failed', totalInc: 600 }, inv({ Status: 'PAID', AmountPaid: 600, AmountDue: 0, FullyPaidOnDate: '/Date(1795996800000+0000)/' }));
    expect(u).toMatchObject({ status: 'paid', statusBeforePaid: 'email_failed', paidAt: '2026-11-30', paymentState: 'paid', xeroAmountPaid: 600, xeroAmountDue: 0 });
  });
  it('never touches Premarket’s own invoice amounts', () => {
    const u = buildItemPaymentUpdate({ status: 'sent', totalInc: 600, subtotalEx: 600, gstAmount: 0 }, inv({ Status: 'PAID', Total: 9999, AmountPaid: 9999, AmountDue: 0 }));
    expect(u).not.toHaveProperty('totalInc');
    expect(u).not.toHaveProperty('subtotalEx');
    expect(u).not.toHaveProperty('gstAmount');
  });
  it('partial payment: amounts mirrored, lifecycle status left alone (not paid)', () => {
    const u = buildItemPaymentUpdate({ status: 'sent' }, inv({ AmountPaid: 250, AmountDue: 350 }));
    expect(u.paymentState).toBe('partially_paid');
    expect(u).not.toHaveProperty('status');
    expect(u).not.toHaveProperty('paidAt');
  });
  it('a payment reversed in Xero un-pays the record and restores its delivery status', () => {
    const u = buildItemPaymentUpdate({ status: 'paid', statusBeforePaid: 'email_failed', paidAt: '2026-11-30' }, inv({ Status: 'AUTHORISED', AmountPaid: 0, AmountDue: 600 }));
    expect(u).toMatchObject({ status: 'email_failed', paidAt: null, paymentState: 'unpaid' });
    expect(u.paymentReversedAt).toBeTruthy();
  });
  it('is deterministic: applying the same Xero state twice gives the same fields (idempotent)', () => {
    const x = inv({ Status: 'PAID', AmountPaid: 600, AmountDue: 0, FullyPaidOnDate: '2026-11-30T00:00:00' });
    const first = buildItemPaymentUpdate({ status: 'sent' }, x);
    const applied = { status: 'sent', ...first };
    const second = buildItemPaymentUpdate(applied, x);
    for (const [k, v] of Object.entries(second)) expect(applied[k]).toEqual(v);
  });
});

describe('dashboard figures per invoice', () => {
  it('separates cash received from credit applied, and only counts AmountDue as outstanding', () => {
    const f = itemFinancials({ paymentState: 'partially_paid', xeroTotal: 600, xeroAmountPaid: 250, xeroAmountCredited: 100, xeroAmountDue: 250, xeroDueDate: '2026-12-07' }, '2026-11-30');
    expect(f).toMatchObject({ invoiced: 600, received: 250, credited: 100, outstanding: 250, overdue: 0, amountsVerified: true });
  });
  it('voided: nothing invoiced, received or owed (reported separately)', () => {
    const f = itemFinancials({ paymentState: 'voided', xeroTotal: 600, xeroAmountDue: 0 }, '2026-11-30');
    expect(f).toMatchObject({ invoiced: 0, received: 0, outstanding: 0, voided: 600 });
  });
  it('older record with Status only: PAID counts as received but is flagged until the next sync confirms the split', () => {
    const f = itemFinancials({ xeroStatus: 'PAID', totalInc: 600 }, '2026-11-30');
    expect(f).toMatchObject({ paymentState: 'paid', received: 600, outstanding: 0, amountsVerified: false });
  });
});

describe('run settlement and charge display', () => {
  it('a run is settled only when every invoice exists and nothing is owed', () => {
    expect(runIsSettled([{ xeroInvoiceId: 'a', paymentState: 'paid' }, { xeroInvoiceId: 'b', paymentState: 'credited' }])).toBe(true);
    expect(runIsSettled([{ xeroInvoiceId: 'a', paymentState: 'paid' }, { xeroInvoiceId: 'b', paymentState: 'partially_paid' }])).toBe(false);
    expect(runIsSettled([{ xeroInvoiceId: 'a', paymentState: 'paid' }, { paymentState: 'paid' }])).toBe(false); // an invoice that doesn't exist yet
    expect(runIsSettled([{ xeroInvoiceId: 'a', paymentState: 'voided' }])).toBe(true);
    expect(runIsSettled([])).toBe(false);
  });
  it('an invoiced charge SHOWS its invoice’s state; the stored charge status is unchanged', () => {
    expect(chargeDisplayStatus('invoiced', 'paid')).toBe('paid');
    expect(chargeDisplayStatus('invoiced', 'partially_paid')).toBe('part_paid');
    expect(chargeDisplayStatus('invoiced', 'credited')).toBe('credited');
    expect(chargeDisplayStatus('invoiced', 'voided')).toBe('voided');
    expect(chargeDisplayStatus('invoiced', 'unpaid')).toBe('invoiced');
    expect(chargeDisplayStatus('pending', 'paid')).toBe('pending'); // only invoiced charges follow the invoice
    expect(chargeDisplayStatus('excluded', undefined)).toBe('excluded');
  });
});

describe('errors never carry tokens', () => {
  it('redacts JWTs, long opaque tokens and token parameters', () => {
    const m = safeErrorMessage(new Error('failed refresh_token=abc123 Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig_part_here and 0123456789abcdef0123456789abcdef0123456789abcdef'));
    expect(m).not.toMatch(/abc123|eyJ|0123456789abcdef0123/);
    expect(m).toContain('[redacted]');
  });
});
