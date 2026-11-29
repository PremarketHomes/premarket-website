// Pure rules for what a Xero invoice's real state means inside Premarket. No database, no network.
//
// Xero is the financial source of truth. Everything here is DERIVED from the figures Xero itself
// reports for an invoice (Status, Total, AmountPaid, AmountCredited, AmountDue, DueDate,
// FullyPaidOnDate); nothing is ever inferred from email delivery, from Premarket's own amounts, or
// from a balance simply going down:
//   - AmountPaid      = cash payments Xero has applied to the invoice
//   - AmountCredited  = credit notes, overpayments and prepayments applied (NOT cash received)
//   - AmountDue       = what is still owed
// A payment that is removed or reversed in Xero lowers AmountPaid and returns the invoice to
// AUTHORISED, so re-deriving from the latest figures undoes "paid" automatically.
//
// Shared by the daily 5pm sync, the manual "Sync from Xero" button and the (inactive) webhook, so
// the three can never disagree. See xeroPaymentSync.js.

const EPSILON = 0.005; // Xero amounts are 2-decimal currency

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round2 = (v) => Math.round(v * 100) / 100;

/** Xero dates arrive as "/Date(1764460800000+0000)/" or "2026-11-30T00:00:00"; returns "YYYY-MM-DD" or null. */
export function xeroDate(value) {
  if (!value || typeof value !== 'string') return null;
  const ms = value.match(/\/Date\((-?\d+)(?:[+-]\d{4})?\)\//);
  if (ms) return new Date(Number(ms[1])).toISOString().slice(0, 10);
  const iso = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return iso ? iso[1] : null;
}

/** Today's date on the Brisbane calendar (Queensland has no daylight saving), "YYYY-MM-DD". */
export function brisbaneToday(now = new Date()) {
  return new Date(now.getTime() + 10 * 3600e3).toISOString().slice(0, 10);
}

/** The financial figures of one Xero invoice, exactly as Xero reports them. */
export function financialsFromXeroInvoice(inv = {}) {
  return {
    status: inv.Status || null,
    total: num(inv.Total),
    amountPaid: num(inv.AmountPaid),
    amountCredited: num(inv.AmountCredited),
    amountDue: num(inv.AmountDue),
    dueDate: xeroDate(inv.DueDateString) || xeroDate(inv.DueDate),
    invoiceDate: xeroDate(inv.DateString) || xeroDate(inv.Date),
    fullyPaidOnDate: xeroDate(inv.FullyPaidOnDate),
    currency: inv.CurrencyCode || null,
  };
}

/**
 * One payment state from Xero's figures:
 *   'paid'            nothing owed, and at least some of it settled by cash
 *   'credited'        nothing owed, settled ONLY by credit notes / overpayments (no cash received)
 *   'partially_paid'  something received (cash and/or credit) but a balance is still owed
 *   'unpaid'          the full amount is still owed
 *   'voided'          voided or deleted in Xero: nothing owed, never revenue
 *   'draft'           not yet issued (DRAFT/SUBMITTED): not owed yet
 * When the amounts are missing (an item last synced before amounts were recorded), only Xero's
 * Status can be used: PAID -> 'paid', AUTHORISED -> 'unpaid'. The next sync fills the amounts in.
 */
export function paymentStateOf(fin) {
  const status = fin?.status;
  if (status === 'VOIDED' || status === 'DELETED') return 'voided';
  if (status === 'DRAFT' || status === 'SUBMITTED') return 'draft';
  if (fin.amountDue == null) {
    if (status === 'PAID') return 'paid';
    if (status === 'AUTHORISED') return 'unpaid';
    return 'unknown';
  }
  const paid = (fin.amountPaid || 0) > EPSILON;
  const credited = (fin.amountCredited || 0) > EPSILON;
  if (fin.amountDue <= EPSILON) {
    if (paid) return 'paid';
    if (credited) return 'credited';
    return status === 'PAID' ? 'paid' : 'unpaid';
  }
  return paid || credited ? 'partially_paid' : 'unpaid';
}

export const SETTLED_STATES = new Set(['paid', 'credited', 'voided']);
export const OWING_STATES = new Set(['unpaid', 'partially_paid']);

/** Overdue = something still owed and the Xero due date has passed (Brisbane calendar). Computed when read, never stored. */
export function isOverdue({ paymentState, amountDue, dueDate }, today = brisbaneToday()) {
  return OWING_STATES.has(paymentState) && (amountDue == null || amountDue > EPSILON) && !!dueDate && dueDate < today;
}

/**
 * The fields to write onto an invoiceRunItem for the invoice Xero just reported. Deterministic, so
 * running a sync twice writes the same values (idempotent). Only ever:
 *   - mirrors Xero's own figures (xero*) and the derived paymentState;
 *   - moves the item's lifecycle `status` to 'paid'/'voided' when Xero says so (kept for the
 *     existing screens), and moves it BACK if a payment is later reversed in Xero.
 * Never touches totalInc / subtotalEx / gstAmount (Premarket's historical invoice amounts), never
 * creates anything, never decides anything from email delivery.
 */
export function buildItemPaymentUpdate(item, xeroInvoice) {
  const fin = financialsFromXeroInvoice(xeroInvoice);
  const paymentState = paymentStateOf(fin);
  const update = {
    xeroStatus: fin.status,
    paymentState,
    xeroTotal: fin.total,
    xeroAmountPaid: fin.amountPaid,
    xeroAmountCredited: fin.amountCredited,
    xeroAmountDue: fin.amountDue,
    xeroDueDate: fin.dueDate,
    xeroInvoiceDate: fin.invoiceDate,
    xeroFullyPaidOnDate: fin.fullyPaidOnDate,
  };

  const wasPaid = item.status === 'paid';
  if (paymentState === 'paid' || paymentState === 'credited') {
    // paidAt = the day Xero recorded the invoice as fully settled. Cash vs credit is told apart by
    // paymentState and the amounts, never by paidAt alone.
    update.paidAt = fin.fullyPaidOnDate || xeroDate(String(item.paidAt || '')) || brisbaneToday();
    if (!wasPaid) {
      update.status = 'paid';
      update.statusBeforePaid = item.status || null;
    }
  } else if (paymentState === 'voided') {
    update.status = 'voided';
    update.paidAt = null;
  } else if (wasPaid && OWING_STATES.has(paymentState)) {
    // A payment was removed/reversed in Xero: owed again. Restore the delivery status it had.
    update.status = item.statusBeforePaid && item.statusBeforePaid !== 'paid' ? item.statusBeforePaid : 'sent';
    update.paidAt = null;
    update.paymentReversedAt = brisbaneToday();
  }
  return update;
}

/** The figures of a stored invoiceRunItem, for the dashboard (falls back to Status-only for items not yet re-synced). */
export function itemFinancials(item, today = brisbaneToday()) {
  const paymentState = item.paymentState || paymentStateOf({ status: item.xeroStatus || null, amountDue: num(item.xeroAmountDue) });
  const total = num(item.xeroTotal) ?? num(item.totalInc) ?? 0;
  const amountsKnown = num(item.xeroAmountDue) != null;
  let received = 0; let credited = 0; let outstanding = 0;
  if (amountsKnown) {
    received = num(item.xeroAmountPaid) || 0;
    credited = num(item.xeroAmountCredited) || 0;
    outstanding = paymentState === 'voided' || paymentState === 'draft' ? 0 : Math.max(0, num(item.xeroAmountDue));
  } else if (paymentState === 'paid') {
    received = total; // Xero said PAID; the cash/credit split is confirmed on the next sync (amountsVerified: false)
  } else if (OWING_STATES.has(paymentState)) {
    outstanding = total;
  }
  const overdue = isOverdue({ paymentState, amountDue: outstanding, dueDate: item.xeroDueDate }, today);
  return {
    paymentState,
    invoiced: paymentState === 'voided' || paymentState === 'draft' ? 0 : round2(total),
    received: round2(received),
    credited: round2(credited),
    outstanding: round2(outstanding),
    overdue: overdue ? round2(outstanding) : 0,
    isOverdue: overdue,
    voided: paymentState === 'voided' ? round2(total) : 0,
    amountsVerified: amountsKnown,
  };
}

/**
 * Whether a run is settled: every one of its invoices exists in Xero and nothing is owed on any
 * (each is paid, credited or voided). Only then may the run be marked 'completed'. A run whose
 * invoices were all voided is settled too (nothing is owed); the dashboard reports it as voided,
 * never as payment received.
 */
export function runIsSettled(items) {
  return items.length > 0 && items.every((it) => it.xeroInvoiceId && SETTLED_STATES.has(storedPaymentState(it)));
}

/** An item's payment state; for records synced before paymentState existed, from Xero's Status. */
function storedPaymentState(it) {
  return it.paymentState || paymentStateOf({ status: it.xeroStatus || null, amountDue: num(it.xeroAmountDue) });
}

/**
 * What a campaign charge should SHOW, derived from the invoice that covers it (never stored on the
 * charge). The stored charge.status stays 'invoiced' (its billing lifecycle).
 */
export function chargeDisplayStatus(chargeStatus, invoicePaymentState) {
  if (chargeStatus !== 'invoiced') return chargeStatus || null;
  switch (invoicePaymentState) {
    case 'paid': return 'paid';
    case 'credited': return 'credited';
    case 'partially_paid': return 'part_paid';
    case 'voided': return 'voided';
    default: return 'invoiced';
  }
}

/** Remove anything token-like from an error before it is stored or shown (tokens must never be exposed). */
export function safeErrorMessage(err) {
  const raw = String(err?.message || err || 'Unknown error');
  return raw
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '[redacted]') // JWT access tokens
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[redacted]') // long opaque tokens / refresh tokens
    .replace(/(refresh_token|access_token|client_secret)=[^&\s]+/gi, '$1=[redacted]')
    .slice(0, 300);
}
