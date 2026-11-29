// Billing dashboard figures, computed ONLY from what Xero reports for each invoice (mirrored onto
// invoiceRunItems by the payment sync). Pure: no database, no network.
//
//   invoiced     total of issued invoices (voided invoices excluded; they are shown separately)
//   received     cash payments Xero has applied (AmountPaid). Credit notes are NOT cash received.
//   credited     credit notes / overpayments applied (AmountCredited)
//   outstanding  still owed (AmountDue)
//   overdue      the part of `outstanding` whose Xero due date has passed (Brisbane calendar)
//   partially paid: invoices with something received but a balance still owed
// Email delivery status plays no part in any of these.
import { brisbaneToday, itemFinancials } from './xeroInvoiceState';

const round2 = (v) => Math.round(v * 100) / 100;

function monthOf(value) {
  if (!value) return null;
  if (typeof value === 'string') return /^\d{4}-\d{2}/.test(value) ? value.slice(0, 7) : null;
  const d = typeof value.toDate === 'function' ? value.toDate()
    : value._seconds != null ? new Date(value._seconds * 1000)
      : value instanceof Date ? value : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + 10 * 3600e3).toISOString().slice(0, 7); // Brisbane month
}

const emptyTotals = () => ({
  invoiced: 0, received: 0, credited: 0, outstanding: 0, overdue: 0,
  invoiceCount: 0, overdueCount: 0, partiallyPaidCount: 0, partiallyPaidOutstanding: 0,
  voidedCount: 0, voidedAmount: 0, unverifiedCount: 0,
});

/**
 * runs:  [{ id, status, periodStart, executedAt, totalAgencies, totalProperties }]
 * items: [{ runId, xeroInvoiceId, xeroInvoiceNumber, paymentState, xero*, totalInc, propertyCount, billingEntityKey }]
 * Only items that have a real Xero invoice (xeroInvoiceId) count.
 */
export function summarizeBilling({ runs, items, today = brisbaneToday() }) {
  const runById = new Map(runs.map((r) => [r.id, r]));
  const totals = emptyTotals();
  const months = new Map();
  const perRun = new Map();

  for (const item of items) {
    if (!item.xeroInvoiceId || !runById.has(item.runId)) continue;
    const run = runById.get(item.runId);
    const f = itemFinancials(item, today);
    if (f.paymentState === 'draft') continue; // not issued yet

    totals.invoiceCount += f.paymentState === 'voided' ? 0 : 1;
    totals.invoiced += f.invoiced;
    totals.received += f.received;
    totals.credited += f.credited;
    totals.outstanding += f.outstanding;
    totals.overdue += f.overdue;
    if (f.isOverdue) totals.overdueCount += 1;
    if (f.paymentState === 'partially_paid') { totals.partiallyPaidCount += 1; totals.partiallyPaidOutstanding += f.outstanding; }
    if (f.paymentState === 'voided') { totals.voidedCount += 1; totals.voidedAmount += f.voided; }
    if (!f.amountsVerified) totals.unverifiedCount += 1;

    const month = monthOf(item.xeroInvoiceDate) || monthOf(run.executedAt) || monthOf(run.periodStart) || 'unknown';
    const m = months.get(month) || { month, invoiced: 0, received: 0, credited: 0, outstanding: 0, overdue: 0, totalProperties: 0, agencies: new Set() };
    m.invoiced += f.invoiced; m.received += f.received; m.credited += f.credited; m.outstanding += f.outstanding; m.overdue += f.overdue;
    if (f.paymentState !== 'voided') {
      m.totalProperties += item.propertyCount ?? (item.properties || []).length;
      m.agencies.add(item.billingEntityKey || item.agencyName || item.id);
    }
    months.set(month, m);

    const r = perRun.get(item.runId) || { outstanding: 0, overdue: 0, invoiceNumbers: [] };
    r.outstanding += f.outstanding; r.overdue += f.overdue;
    if (item.xeroInvoiceNumber) r.invoiceNumbers.push(item.xeroInvoiceNumber);
    perRun.set(item.runId, r);
  }

  for (const k of Object.keys(totals)) totals[k] = Number.isInteger(totals[k]) ? totals[k] : round2(totals[k]);

  const monthlyData = [...months.values()]
    .filter((m) => m.month !== 'unknown')
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({
      month: m.month,
      invoiced: round2(m.invoiced), received: round2(m.received), credited: round2(m.credited),
      outstanding: round2(m.outstanding), overdue: round2(m.overdue),
      totalProperties: m.totalProperties, agencyCount: m.agencies.size,
      // names the existing chart already reads
      totalAmount: round2(m.invoiced), paidAmount: round2(m.received), outstandingAmount: round2(m.outstanding),
    }));

  // Unsettled = something still owed in Xero. Completed runs never appear (nothing is owed on them).
  const unsettledRuns = runs
    .filter((r) => r.status !== 'completed' && (perRun.get(r.id)?.outstanding || 0) > 0.005)
    .map((r) => ({
      id: r.id,
      status: r.status,
      periodStart: r.periodStart || null,
      totalAgencies: r.totalAgencies || 0,
      totalProperties: r.totalProperties || 0,
      invoiceNumbers: perRun.get(r.id).invoiceNumbers,
      outstanding: round2(perRun.get(r.id).outstanding),
      overdue: round2(perRun.get(r.id).overdue),
    }));

  return { totals, monthlyData, unsettledRuns };
}
