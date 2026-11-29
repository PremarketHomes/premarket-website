// Xero -> Premarket payment synchronisation. ONE implementation shared by:
//   - the daily 5pm (Brisbane) cron        /api/cron/sync-xero-invoices      scope 'daily'
//   - the admin "Sync from Xero" button    /api/admin/invoicing/runs/[id]/sync  scope 'run'
//   - the Xero webhook (inactive for now)  /api/webhooks/xero                scope 'invoices'
//
// Xero is the single financial source of truth. This only ever:
//   1. READS invoices from Xero (GET /Invoices?IDs=..., or GET /connections for the health check);
//   2. mirrors Xero's own figures onto invoiceRunItems (xeroInvoiceState.buildItemPaymentUpdate);
//   3. marks a run 'completed' once every invoice in it is settled in Xero, or reopens it if a
//      payment is later removed/reversed in Xero;
//   4. records the outcome in settings/xeroSyncStatus for the admin dashboard.
// It never creates or modifies anything in Xero (no payments, invoices, credit notes), never
// creates or changes charges, never changes Premarket's invoice amounts, and never decides
// anything from email delivery. Running it any number of times leaves the same result.
import { adminDb } from '../../firebase/adminApp';
import { FieldValue } from 'firebase-admin/firestore';
import { batchGetInvoiceStatuses, checkXeroConnection, isXeroConnected } from './xeroService';
import { brisbaneToday, buildItemPaymentUpdate, itemFinancials, runIsSettled, safeErrorMessage, xeroDate } from './xeroInvoiceState';

export const SYNC_STATUS_PATH = ['settings', 'xeroSyncStatus'];
const syncStatusRef = () => adminDb.collection(SYNC_STATUS_PATH[0]).doc(SYNC_STATUS_PATH[1]);

// Item lifecycle statuses that have (or may have) a real Xero invoice. Email delivery status is
// irrelevant to whether money is owed, so 'invoice_created' and 'email_failed' are included.
// 'paid' items are re-checked for RECHECK_PAID_DAYS so a payment reversed in Xero is noticed.
// 'voided' is final in Xero and is not re-checked.
const DAILY_ITEM_STATUSES = ['invoice_created', 'sent', 'email_failed', 'paid'];
const RECHECK_PAID_DAYS = 120;
const RUN_STATUSES_THAT_CAN_COMPLETE = new Set(['sent', 'partial', 'failed']);

const brisbaneDaysAgo = (days, now = new Date()) => brisbaneToday(new Date(now.getTime() - days * 86400e3));
const same = (a, b) => (a ?? null) === (b ?? null);

async function itemsForDaily(now) {
  const cutoff = brisbaneDaysAgo(RECHECK_PAID_DAYS, now);
  const docs = [];
  for (const status of DAILY_ITEM_STATUSES) {
    const snap = await adminDb.collection('invoiceRunItems').where('status', '==', status).get();
    docs.push(...snap.docs);
  }
  return docs.filter((d) => {
    const it = d.data() || {};
    if (!it.xeroInvoiceId) return false;
    if (it.status !== 'paid') return true;
    // Records synced before amounts were stored (no paymentState) are always re-checked once, so
    // they get Xero's full figures and their run can complete. Their paidAt may be in Xero's raw
    // "/Date(...)/" form, so it is parsed rather than compared as text.
    if (!it.paymentState) return true;
    const paidOn = xeroDate(String(it.paidAt || ''));
    return !paidOn || paidOn >= cutoff;
  });
}

async function itemsForRun(runId) {
  const snap = await adminDb.collection('invoiceRunItems').where('runId', '==', runId).get();
  return snap.docs.filter((d) => d.data()?.xeroInvoiceId);
}

async function itemsForInvoiceIds(ids) {
  const docs = [];
  for (const id of [...new Set(ids.filter(Boolean))]) {
    const snap = await adminDb.collection('invoiceRunItems').where('xeroInvoiceId', '==', id).get();
    docs.push(...snap.docs);
  }
  return docs;
}

function settlementSummary(items) {
  const sum = (k) => Math.round(items.reduce((s, it) => s + itemFinancials(it)[k], 0) * 100) / 100;
  const count = (state) => items.filter((it) => itemFinancials(it).paymentState === state).length;
  return {
    invoices: items.length,
    paid: count('paid'),
    credited: count('credited'),
    voided: count('voided'),
    received: sum('received'),
    creditApplied: sum('credited'),
  };
}

/**
 * Re-evaluates one run from its items (read inside a transaction, so concurrent syncs agree):
 * 'completed' when every invoice is settled in Xero; back to its previous status if a completed
 * run owes money again. Draft/approved/sending/cancelled runs are never touched.
 */
async function settleRun(runId) {
  const runRef = adminDb.collection('invoiceRuns').doc(runId);
  const itemsSnap = await adminDb.collection('invoiceRunItems').where('runId', '==', runId).get();
  return adminDb.runTransaction(async (tx) => {
    const runSnap = await tx.get(runRef);
    if (!runSnap.exists) return null;
    const run = runSnap.data() || {};
    const items = [];
    for (const d of itemsSnap.docs) {
      const s = await tx.get(d.ref);
      if (s.exists) items.push({ id: s.id, ...s.data() });
    }
    const settled = runIsSettled(items);
    if (settled && RUN_STATUSES_THAT_CAN_COMPLETE.has(run.status)) {
      tx.update(runRef, {
        status: 'completed',
        statusBeforeCompleted: run.status,
        completedAt: new Date().toISOString(),
        settlement: settlementSummary(items),
      });
      return 'completed';
    }
    if (!settled && run.status === 'completed') {
      const back = RUN_STATUSES_THAT_CAN_COMPLETE.has(run.statusBeforeCompleted) ? run.statusBeforeCompleted : 'sent';
      tx.update(runRef, { status: back, completedAt: null, settlement: null, reopenedAt: new Date().toISOString() });
      return 'reopened';
    }
    return null;
  });
}

function classify(err) {
  if (err?.kind) return err.kind;
  const m = String(err?.message || '');
  if (err?.xeroAuthFailure || /token refresh failed/i.test(m)) return 'auth';
  if (/Xero not connected|No Xero refresh token/i.test(m)) return 'not_connected';
  if (/Xero API .* failed \((\d+)\)/.test(m)) return 'xero_api';
  return 'error';
}

const CONNECTION_FOR_KIND = { not_connected: 'disconnected', auth: 'auth_failed', xero_api: 'error', error: 'error' };

async function recordSyncStatus(entry) {
  try {
    await syncStatusRef().set(entry, { merge: true });
  } catch (err) {
    console.error('Could not record the Xero sync status:', err?.message);
  }
}

/**
 * Run a sync. Exactly one of: scope 'daily' (default), runId, or xeroInvoiceIds.
 * Returns a summary; throws (after recording the failure) if Xero could not be read.
 */
export async function syncXeroPayments({ runId = null, xeroInvoiceIds = null, trigger = 'cron', now = new Date() } = {}) {
  const scope = runId ? 'run' : xeroInvoiceIds ? 'invoices' : 'daily';
  const at = now.toISOString();
  const result = {
    trigger, scope, checked: 0, changed: 0, notFoundInXero: 0, reversed: 0,
    states: {}, runsCompleted: [], runsReopened: [], healthCheck: null,
  };

  try {
    if (!(await isXeroConnected())) {
      const e = new Error('Xero is not connected. Reconnect it in Admin → Invoicing → Settings.');
      e.kind = 'not_connected';
      throw e;
    }

    const docs = runId ? await itemsForRun(runId)
      : xeroInvoiceIds ? await itemsForInvoiceIds(xeroInvoiceIds)
        : await itemsForDaily(now);

    if (docs.length === 0) {
      if (scope === 'daily') {
        // Nothing outstanding: a read-only connection check, which also keeps the token fresh.
        result.healthCheck = await checkXeroConnection();
        if (!result.healthCheck.ok) {
          const e = new Error('Xero no longer lists Premarket’s organisation as connected. Reconnect Xero.');
          e.kind = 'not_connected';
          throw e;
        }
      }
    } else {
      const invoices = await batchGetInvoiceStatuses(docs.map((d) => d.data().xeroInvoiceId));
      const byId = new Map(invoices.map((inv) => [inv.InvoiceID, inv]));
      const runIds = new Set();
      for (const d of docs) {
        const item = d.data() || {};
        result.checked += 1;
        const inv = byId.get(item.xeroInvoiceId);
        if (!inv) { result.notFoundInXero += 1; continue; }
        const update = buildItemPaymentUpdate(item, inv);
        result.states[update.paymentState] = (result.states[update.paymentState] || 0) + 1;
        if (update.paymentReversedAt) result.reversed += 1;
        if (Object.entries(update).some(([k, v]) => !same(item[k], v))) result.changed += 1;
        await d.ref.update({ ...update, lastSyncedAt: FieldValue.serverTimestamp() });
        if (item.runId) runIds.add(item.runId);
      }
      for (const id of runIds) {
        const outcome = await settleRun(id);
        if (outcome === 'completed') result.runsCompleted.push(id);
        if (outcome === 'reopened') result.runsReopened.push(id);
      }
    }

    await recordSyncStatus({
      connection: 'ok',
      lastAttemptAt: at,
      lastAttemptTrigger: trigger,
      lastSuccessAt: at,
      lastResult: {
        scope, checked: result.checked, changed: result.changed, notFoundInXero: result.notFoundInXero,
        reversed: result.reversed, states: result.states,
        runsCompleted: result.runsCompleted.length, runsReopened: result.runsReopened.length,
      },
      ...(result.healthCheck ? { lastHealthCheckAt: at } : {}),
      lastError: null,
    });
    return result;
  } catch (err) {
    const kind = classify(err);
    const message = safeErrorMessage(err);
    await recordSyncStatus({
      connection: CONNECTION_FOR_KIND[kind] || 'error',
      lastAttemptAt: at,
      lastAttemptTrigger: trigger,
      lastError: { kind, message, at, scope },
    });
    const e = new Error(message);
    e.kind = kind;
    throw e;
  }
}

/** The stored sync status, safe to show to admins (no tokens are ever written there). */
export async function getXeroSyncStatus() {
  const snap = await syncStatusRef().get();
  const s = snap.exists ? snap.data() || {} : {};
  const failing = !!(s.lastError && (!s.lastSuccessAt || s.lastError.at > s.lastSuccessAt));
  return {
    connection: s.connection || 'unknown',
    lastSuccessAt: s.lastSuccessAt || null,
    lastAttemptAt: s.lastAttemptAt || null,
    lastAttemptTrigger: s.lastAttemptTrigger || null,
    lastHealthCheckAt: s.lastHealthCheckAt || null,
    lastResult: s.lastResult || null,
    lastError: s.lastError || null,
    failing,
  };
}
