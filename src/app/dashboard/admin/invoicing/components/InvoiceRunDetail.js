'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Send, RefreshCw, XCircle, CheckCircle, Trash2, Pencil, AlertTriangle, Mail } from 'lucide-react';
import InvoiceStatusBadge from './InvoiceStatusBadge';
import InvoicePreviewPanel from './InvoicePreviewPanel';
import { authFetch } from '../../../../utils/authFetch';

// Cancelling or removing deletes any preview drafts in Xero; if Xero could not be reached, say
// which draft to delete by hand.
async function alertWarnings(res) {
  const data = await res?.json?.().catch(() => ({}));
  if (data?.warnings?.length) alert(data.warnings.join('\n\n'));
}
import { formatChargeDate } from '../../../../utils/chargeLine';

export default function InvoiceRunDetail({ run, items, user, onRefresh }) {
  const [expandedAgency, setExpandedAgency] = useState(null);
  const [actionLoading, setActionLoading] = useState(null);
  const [removingItem, setRemovingItem] = useState(null);
  const [removingProp, setRemovingProp] = useState(null);
  const [editingContact, setEditingContact] = useState(null);
  // Keyed by itemId — tracks which one failed-send row is mid-retry,
  // so its button is the only one disabled and a double-click can't
  // fire two retries for the same item at once.
  const [retryingItemId, setRetryingItemId] = useState(null);
  const [retryError, setRetryError] = useState(null);
  // Read-only "what does Xero say?" for a failed-email item; kept after the item is corrected
  // to sent, so the evidence stays on screen.
  const [checkingItemId, setCheckingItemId] = useState(null);
  const [delivery, setDelivery] = useState(null); // { invoiceNumber, ..., reconciled, alreadySent }

  const failedSendItems = (items || []).filter((item) => item.status === 'email_failed');

  async function handleCheckDelivery(itemId) {
    if (checkingItemId || retryingItemId) return;
    setCheckingItemId(itemId);
    setRetryError(null);
    try {
      const res = await authFetch(`/api/admin/invoicing/runs/${run.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'checkDelivery', itemId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not check the invoice in Xero');
      setDelivery({ ...data.delivery, reconciled: data.reconciled });
      if (data.reconciled) onRefresh?.();
    } catch (err) {
      setRetryError(err.message || 'Could not check the invoice in Xero');
    } finally {
      setCheckingItemId(null);
    }
  }

  async function handleRetrySend(item) {
    if (retryingItemId || checkingItemId) return; // one at a time, defence in depth alongside the disabled buttons below
    const ok = window.confirm(
      `Email ${item.xeroInvoiceNumber || 'this invoice'} to ${item.agentName || 'the billing contact'}${item.agentEmail ? ` (${item.agentEmail})` : ''}?\n\n`
      + 'Premarket asks Xero first. If Xero shows this invoice was already sent, it is NOT emailed again. '
      + 'Only continue if "Check delivery in Xero" shows it has not been sent.',
    );
    if (!ok) return;
    setRetryingItemId(item.id);
    setRetryError(null);
    try {
      const res = await authFetch(`/api/admin/invoicing/runs/${run.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'retrySend', itemId: item.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to retry sending this invoice');
      if (data.alreadySent) setDelivery({ ...data.delivery, alreadySent: true });
      onRefresh?.();
    } catch (err) {
      console.error('Retry send failed:', err);
      setRetryError(err.message || 'Failed to retry sending this invoice');
    } finally {
      setRetryingItemId(null);
    }
  }

  const isDraft = run.status === 'draft';
  // Not yet sent to Xero — a correction here still changes what
  // actually gets emailed. Once sent, this is financial history.
  const canEditBillingContact = ['draft', 'approved'].includes(run.status);

  const periodStart = run.periodStart?.toDate?.()
    || (run.periodStart?._seconds ? new Date(run.periodStart._seconds * 1000) : new Date(run.periodStart));
  const periodEnd = run.periodEnd?.toDate?.()
    || (run.periodEnd?._seconds ? new Date(run.periodEnd._seconds * 1000) : new Date(run.periodEnd));

  const fmtStart = periodStart.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  const fmtEnd = periodEnd.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

  const previousGrowth = run.previousTotalProperties
    ? Math.round(((run.totalProperties - run.previousTotalProperties) / run.previousTotalProperties) * 100)
    : null;

  async function handleAction(action) {
    setActionLoading(action);
    try {
      if (action === 'approve' || action === 'cancel') {
        const res = await authFetch(`/api/admin/invoicing/runs/${run.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        });
        await alertWarnings(res);
      } else if (action === 'send') {
        await authFetch(`/api/admin/invoicing/runs/${run.id}/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
      } else if (action === 'sync') {
        const res = await authFetch(`/api/admin/invoicing/runs/${run.id}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          alert(`Couldn't sync with Xero: ${data.error || `HTTP ${res.status}`}. Nothing was changed.`);
        }
      }
      onRefresh?.();
    } catch (err) {
      console.error(`Action ${action} failed:`, err);
    } finally {
      setActionLoading(null);
    }
  }

  async function handleRemoveAgency(itemId, agencyName) {
    if (!confirm(`Remove ${agencyName} from this run?`)) return;
    setRemovingItem(itemId);
    try {
      const res = await authFetch(`/api/admin/invoicing/runs/${run.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'removeItems', itemIds: [itemId] }),
      });
      await alertWarnings(res);
      onRefresh?.();
    } catch (err) {
      console.error('Remove agency error:', err);
    } finally {
      setRemovingItem(null);
    }
  }

  async function handleEditBillingContact(item) {
    const email = window.prompt(
      `Billing contact email for "${item.agencyName}" — this is who the consolidated invoice gets emailed to.`,
      item.agentEmail || ''
    );
    if (email === null) return; // cancelled
    if (!email.trim()) { alert('An email is required'); return; }
    const name = window.prompt('Billing contact name (optional):', item.agentName || '') || '';

    setEditingContact(item.billingEntityKey);
    try {
      const res = await authFetch('/api/admin/invoicing/billing-contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ billingEntityKey: item.billingEntityKey, name: name.trim(), email: email.trim() }),
      });
      const data = await res.json();
      if (!data.success) {
        alert(data.error || 'Failed to update billing contact');
        return;
      }
      onRefresh?.();
    } catch (err) {
      console.error('Edit billing contact error:', err);
      alert('Failed to update billing contact');
    } finally {
      setEditingContact(null);
    }
  }

  async function handleRemoveProperty(itemId, propertyId, address) {
    if (!confirm(`Remove "${address}" from this run?`)) return;
    setRemovingProp(`${itemId}-${propertyId}`);
    try {
      await authFetch(`/api/admin/invoicing/runs/${run.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'removeProperties', itemId, propertyIds: [propertyId] }),
      });
      onRefresh?.();
    } catch (err) {
      console.error('Remove property error:', err);
    } finally {
      setRemovingProp(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Summary Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-bold text-slate-900">{fmtStart} – {fmtEnd}</h3>
          <p className="text-xs text-slate-500">Billing period</p>
        </div>
        <InvoiceStatusBadge status={run.status} />
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-slate-50 rounded-lg p-3">
          <p className="text-xs text-slate-500">Properties</p>
          <p className="text-xl font-bold text-slate-900">{run.totalProperties}</p>
          {previousGrowth !== null && (
            <p className={`text-[10px] font-medium ${previousGrowth >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
              {previousGrowth >= 0 ? '+' : ''}{previousGrowth}% vs prev
            </p>
          )}
        </div>
        <div className="bg-slate-50 rounded-lg p-3">
          <p className="text-xs text-slate-500">Agencies</p>
          <p className="text-xl font-bold text-slate-900">{run.totalAgencies}</p>
        </div>
        <div className="bg-slate-50 rounded-lg p-3">
          <p className="text-xs text-slate-500">NET (ex GST)</p>
          <p className="text-xl font-bold text-slate-900">${run.totalAmountEx?.toLocaleString()}</p>
        </div>
        <div className="bg-slate-50 rounded-lg p-3">
          <p className="text-xs text-slate-500">GST</p>
          <p className="text-xl font-bold text-slate-900">${run.totalGst?.toLocaleString()}</p>
        </div>
        <div className="bg-orange-50 rounded-lg p-3">
          <p className="text-xs text-orange-600 font-medium">Gross (inc GST)</p>
          <p className="text-xl font-bold text-orange-700">${run.totalAmountInc?.toLocaleString()}</p>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex items-center gap-2 flex-wrap">
        {run.status === 'draft' && (
          <>
            <button
              onClick={() => handleAction('approve')}
              disabled={actionLoading === 'approve'}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
            >
              <CheckCircle className="w-3.5 h-3.5" />
              {actionLoading === 'approve' ? 'Approving...' : 'Approve'}
            </button>
            <button
              onClick={() => handleAction('cancel')}
              disabled={actionLoading === 'cancel'}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-600 rounded-lg text-sm font-medium hover:bg-slate-200 disabled:opacity-50"
            >
              <XCircle className="w-3.5 h-3.5" />
              Cancel
            </button>
          </>
        )}
        {run.status === 'approved' && (
          <button
            onClick={() => handleAction('send')}
            disabled={actionLoading === 'send'}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-600 text-white rounded-lg text-sm font-medium hover:bg-orange-700 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {actionLoading === 'send' ? 'Sending to Xero...' : 'Send to Xero'}
          </button>
        )}
        {['sent', 'partial', 'failed', 'completed'].includes(run.status) && (items || []).some((i) => i.xeroInvoiceId) && (
          <div className="flex items-center gap-2">
            {lastXeroCheck(items) && (
              <span className="text-[11px] text-slate-400">Last checked with Xero {lastXeroCheck(items)}</span>
            )}
            <button
              onClick={() => handleAction('sync')}
              disabled={actionLoading === 'sync'}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-600 text-white rounded-lg text-sm font-medium hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${actionLoading === 'sync' ? 'animate-spin' : ''}`} />
              {actionLoading === 'sync' ? 'Syncing...' : 'Sync from Xero'}
            </button>
          </div>
        )}
      </div>

      {/* Agency Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase">Agency</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase">Billing Contact</th>
                <th className="text-center px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase">Listings</th>
                <th className="text-right px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase">NET</th>
                <th className="text-right px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase">GST</th>
                <th className="text-right px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase">Gross</th>
                <th className="text-center px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase">Status</th>
                <th className="text-center px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase w-20"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(items || []).map((item) => (
                <AgencyRow
                  key={item.id}
                  item={item}
                  isDraft={isDraft}
                  canEditBillingContact={canEditBillingContact}
                  editingContact={editingContact === item.billingEntityKey}
                  onEditBillingContact={() => handleEditBillingContact(item)}
                  expanded={expandedAgency === item.id}
                  onToggle={() => setExpandedAgency(expandedAgency === item.id ? null : item.id)}
                  onRemoveAgency={() => handleRemoveAgency(item.id, item.agencyName)}
                  onRemoveProperty={(propertyId, address) => handleRemoveProperty(item.id, propertyId, address)}
                  removingItem={removingItem === item.id}
                  removingProp={removingProp}
                />
              ))}
            </tbody>
          </table>
        </div>
        {(!items || items.length === 0) && (
          <div className="text-center py-8 text-sm text-slate-400">No items in this run</div>
        )}
      </div>

      {/* Invoice preview — the real Xero invoice, saved in Xero as a DRAFT (never approved or
          emailed from here), for each agency that has no Xero invoice yet. */}
      {['draft', 'approved'].includes(run.status) && (items || [])
        .filter((item) => !item.xeroInvoiceId)
        .map((item) => (
          <InvoicePreviewPanel key={`preview-${item.id}`} runId={run.id} item={item} onRefresh={onRefresh} />
        ))}

      {/* Failed sends — invoice exists in Xero, email delivery failed.
          Retrying here only ever re-sends the existing invoice (see
          api/admin/invoicing/runs/[runId]/route.js's retrySend action)
          — it never creates a new invoice or a new charge. */}
      {failedSendItems.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2 mb-1">
            <AlertTriangle className="w-4 h-4 text-red-600" />
            <p className="text-sm font-semibold text-red-700">Failed Sends — invoice created, email not delivered</p>
          </div>
          {failedSendItems.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 bg-white border border-red-200 rounded-lg px-3 py-2">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-900">
                  {item.xeroInvoiceNumber || item.xeroInvoiceId} — {item.agencyName}
                </p>
                <p className="text-xs text-slate-500">
                  ${item.totalInc?.toLocaleString()} · <span className="text-red-600">Email failed{item.lastEmailError ? `: ${item.lastEmailError}` : ''}</span>
                </p>
              </div>
              <button
                onClick={() => handleCheckDelivery(item.id)}
                disabled={!!checkingItemId || !!retryingItemId}
                className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-700 rounded-lg text-xs font-medium hover:bg-slate-50 disabled:opacity-50 flex-shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingItemId === item.id ? 'animate-spin' : ''}`} />
                {checkingItemId === item.id ? 'Checking Xero…' : 'Check delivery in Xero'}
              </button>
              <button
                onClick={() => handleRetrySend(item)}
                disabled={!!retryingItemId || !!checkingItemId}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 text-white rounded-lg text-xs font-medium hover:bg-red-700 disabled:opacity-50 flex-shrink-0"
              >
                <Mail className={`w-3.5 h-3.5 ${retryingItemId === item.id ? 'animate-pulse' : ''}`} />
                {retryingItemId === item.id ? 'Retrying…' : 'Retry Email'}
              </button>
            </div>
          ))}
          {retryError && (
            <p className="text-xs text-red-700 pt-1">{retryError}</p>
          )}
        </div>
      )}

      {/* What Xero holds for the invoice (read-only check, or a retry that found it already sent). */}
      {delivery && (
        <div className={`rounded-xl p-4 space-y-2 border ${delivery.emailed ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'}`} data-testid="xero-delivery-result">
          <p className={`text-sm font-semibold ${delivery.emailed ? 'text-emerald-800' : 'text-amber-800'}`}>
            {delivery.found === false
              ? 'Xero has no record of this invoice.'
              : delivery.emailed
                ? `Xero shows ${delivery.invoiceNumber || 'the invoice'} was sent to the contact.${delivery.alreadySent ? ' It was not emailed again.' : ''}${delivery.reconciled ? ' Premarket now records it as sent.' : ''}`
                : `Xero has no record of ${delivery.invoiceNumber || 'the invoice'} being sent.`}
          </p>
          {delivery.found !== false && (
            <p className="text-xs text-slate-700">
              {delivery.invoiceNumber} · {delivery.status}
              {delivery.contactName ? ` · ${delivery.contactName}` : ''}
              {typeof delivery.total === 'number' ? ` · total $${delivery.total.toLocaleString('en-AU', { minimumFractionDigits: 2 })}` : ''}
              {typeof delivery.totalTax === 'number' ? ` (GST $${delivery.totalTax.toLocaleString('en-AU', { minimumFractionDigits: 2 })})` : ''}
              {typeof delivery.amountDue === 'number' ? ` · due $${delivery.amountDue.toLocaleString('en-AU', { minimumFractionDigits: 2 })}` : ''}
              {delivery.date ? ` · dated ${delivery.date}` : ''}
              {delivery.dueDate ? ` · due by ${delivery.dueDate}` : ''}
            </p>
          )}
          {delivery.evidence && <p className="text-xs text-slate-600">{delivery.evidence}</p>}
          {delivery.history?.length > 0 && (
            <ul className="text-xs text-slate-600 list-disc pl-5">
              {delivery.history.map((h, i) => (
                <li key={i}>{[h.when, h.changes, h.details, h.user].filter(Boolean).join(' — ')}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Errors */}
      {run.errors?.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4">
          <p className="text-sm font-semibold text-red-700 mb-2">Errors</p>
          {run.errors.map((err, i) => (
            <p key={i} className="text-xs text-red-600">
              {err.agencyName}: {err.error}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// billingContactStatus is stamped onto the item at run-creation time
// (invoiceRunService.js), purely for this display — it is NOT what
// the send route trusts; that always re-resolves live. Older runs
// created before this feature shipped have no such field at all, so
// an unrecognised/missing status renders nothing rather than a
// potentially-wrong badge.
// The invoice's payment state as Xero reports it (item.financials, from the run detail API).
// Email delivery problems are shown in their own panel, never as the financial status.
const INVOICE_BADGE = { paid: 'paid', credited: 'credited', partially_paid: 'part_paid', unpaid: 'unpaid', voided: 'voided', draft: 'draft' };
export function invoiceBadgeStatus(item) {
  const f = item.financials;
  if (!f) return item.xeroStatus || item.status || 'pending';
  if (f.isOverdue) return 'overdue';
  return INVOICE_BADGE[f.paymentState] || item.xeroStatus || item.status || 'pending';
}

const money = (n) => `$${Number(n || 0).toLocaleString('en-AU', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
export function paymentLine(f) {
  if (!f || f.paymentState === 'voided' || f.paymentState === 'draft') return null;
  const parts = [];
  if (f.received > 0) parts.push(`Paid ${money(f.received)}`);
  if (f.credited > 0) parts.push(`Credited ${money(f.credited)}`);
  if (f.outstanding > 0) parts.push(`Due ${money(f.outstanding)}`);
  return parts.join(' · ') || null;
}

/** Most recent time any invoice in this run was checked against Xero, as Brisbane time text. */
export function lastXeroCheck(items) {
  const times = (items || [])
    .map((i) => i.lastSyncedAt)
    .map((t) => (t?._seconds != null ? t._seconds * 1000 : t?.seconds != null ? t.seconds * 1000 : typeof t === 'string' ? Date.parse(t) : NaN))
    .filter((ms) => Number.isFinite(ms));
  if (!times.length) return null;
  return new Date(Math.max(...times)).toLocaleString('en-AU', {
    timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });
}

function BillingContactStatusBadge({ status }) {
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 text-[10px] font-semibold px-1.5 py-0.5 rounded-full">
        Pending confirmation
      </span>
    );
  }
  if (status === 'unset' || status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1 bg-red-50 text-red-700 text-[10px] font-semibold px-1.5 py-0.5 rounded-full">
        Billing details required
      </span>
    );
  }
  return null;
}

function AgencyRow({
  item, isDraft, canEditBillingContact, editingContact, onEditBillingContact,
  expanded, onToggle, onRemoveAgency, onRemoveProperty, removingItem, removingProp,
}) {
  return (
    <>
      <tr className="hover:bg-slate-50 cursor-pointer" onClick={onToggle}>
        <td className="px-4 py-3 font-medium text-slate-900">
          <div className="flex items-center gap-2">
            {item.agencyName}
            <BillingContactStatusBadge status={item.billingContactStatus} />
          </div>
        </td>
        <td className="px-4 py-3 text-slate-600">
          <div className="flex items-center gap-1.5">
            <div>
              <div>{item.agentName}</div>
              <div className="text-xs text-slate-400">{item.agentEmail}</div>
            </div>
            {canEditBillingContact && (
              <button
                onClick={(e) => { e.stopPropagation(); onEditBillingContact(); }}
                disabled={editingContact}
                title="Edit billing contact"
                className="p-1 text-slate-400 hover:text-orange-500 rounded hover:bg-orange-50 transition-colors disabled:opacity-50 flex-shrink-0"
              >
                <Pencil className="w-3 h-3" />
              </button>
            )}
          </div>
        </td>
        <td className="px-4 py-3 text-center text-slate-600">{item.propertyCount}</td>
        <td className="px-4 py-3 text-right text-slate-600">${item.subtotalEx?.toLocaleString()}</td>
        <td className="px-4 py-3 text-right text-slate-400">${item.gstAmount?.toLocaleString()}</td>
        <td className="px-4 py-3 text-right font-semibold text-slate-900">${item.totalInc?.toLocaleString()}</td>
        <td className="px-4 py-3 text-center">
          <InvoiceStatusBadge status={invoiceBadgeStatus(item)} />
          {paymentLine(item.financials) && (
            <div className="mt-1 text-[10px] leading-tight text-slate-500 whitespace-nowrap">{paymentLine(item.financials)}</div>
          )}
        </td>
        <td className="px-4 py-3 text-center">
          <div className="flex items-center justify-end gap-1">
            {item.xeroInvoiceUrl && (
              <a
                href={item.xeroInvoiceUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-blue-500 hover:text-blue-700 p-1"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {isDraft && (
              <button
                onClick={(e) => { e.stopPropagation(); onRemoveAgency(); }}
                disabled={removingItem}
                className="p-1 text-slate-400 hover:text-red-500 rounded hover:bg-red-50 transition-colors disabled:opacity-50"
                title="Remove agency from run"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            {expanded
              ? <ChevronUp className="w-4 h-4 text-slate-400" />
              : <ChevronDown className="w-4 h-4 text-slate-400" />
            }
          </div>
        </td>
      </tr>
      {expanded && item.properties?.map((prop) => {
        const propKey = `${item.id}-${prop.propertyId}`;
        const isRemoving = removingProp === propKey;
        return (
          <tr key={propKey} className="bg-slate-50/50">
            <td colSpan={3} className="px-4 py-2 pl-10 text-xs text-slate-600">
              <div>{prop.address}</div>
              <div className="text-slate-400">
                {[prop.sellingAgentName, formatChargeDate(prop.submittedAt) && `Submitted ${formatChargeDate(prop.submittedAt)}`].filter(Boolean).join(' · ')}
              </div>
            </td>
            <td colSpan={3} className="px-4 py-2 text-right text-xs text-slate-500">
              {prop.totalInc != null ? `$${prop.totalInc.toLocaleString()} inc` : ''}
            </td>
            <td className="px-4 py-2 text-center">
              {(prop.chargeDisplayStatus || prop.chargeStatus) && (
                <InvoiceStatusBadge
                  status={prop.chargeDisplayStatus || prop.chargeStatus}
                  title={prop.chargeDisplayStatus && prop.chargeDisplayStatus !== prop.chargeStatus ? 'From the invoice’s status in Xero' : undefined}
                />
              )}
            </td>
            <td className="px-4 py-2 text-center">
              {isDraft && (
                <button
                  onClick={() => onRemoveProperty(prop.propertyId, prop.address)}
                  disabled={isRemoving}
                  className="p-1 text-slate-400 hover:text-red-500 rounded hover:bg-red-50 transition-colors disabled:opacity-50"
                  title="Remove property from run"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </td>
          </tr>
        );
      })}
    </>
  );
}
