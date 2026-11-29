# Xero payment sync

**Goal:** you reconcile payments in Xero, and Premarket reflects them automatically. Xero is the single financial source of truth. Premarket never creates or edits payments, invoices or credit notes in Xero, and never changes its own historical invoice amounts.

## When it runs

| Trigger | Where | Scope |
|---|---|---|
| Daily, 5pm Brisbane (07:00 UTC) | `/api/cron/sync-xero-invoices` (vercel.json) | Every invoice that could still change: unpaid, part-paid, email-failed, just-created, records from before amounts were stored, and invoices paid in the last 120 days. That last group is there so a reversal in Xero is noticed. |
| Admin, "Sync from Xero" on a run | `/api/admin/invoicing/runs/[runId]/sync` | That run's invoices |
| Xero webhook (inactive: needs `XERO_WEBHOOK_KEY`) | `/api/webhooks/xero` | The invoices in the event |

All three call the same function: `services/xeroPaymentSync.js` → `syncXeroPayments()`.

When there's nothing to check, the daily job runs a read-only health check instead: `GET https://api.xero.com/connections`. It confirms Xero still lists Premarket's organisation. Because it goes through the shared token refresh, it also keeps Xero's 60-day refresh-token window from lapsing on quiet days.

## What it reads, and what it means

From `GET /Invoices?IDs=…` (read-only, in chunks of 40). Rules are in `services/xeroInvoiceState.js`.

| Xero figures | `paymentState` | Run | Charges show |
|---|---|---|---|
| AmountDue 0, AmountPaid > 0 | `paid` | can complete | PAID |
| AmountDue 0, credit only (AmountCredited) | `credited` (no cash received) | can complete | CREDITED |
| AmountDue > 0 and something received | `partially_paid` | stays open | PART PAID |
| AmountDue = Total | `unpaid` | stays open | INVOICED |
| VOIDED / DELETED | `voided` | can complete (nothing owed) | VOIDED |

- **Cash vs credit:** cash received is only AmountPaid. Credit notes, overpayments and prepayments (AmountCredited) are never counted as cash.
- **Overdue:** something is owed and the Xero due date is before today on the Brisbane calendar. It's worked out when read, never stored.
- **Reversals:** if a payment is removed or reversed in Xero, the invoice is unpaid again on the next sync:
  - its delivery status is restored;
  - a completed run goes back to its previous status.
- **Email delivery** never affects any financial figure.

## What it writes

**On `invoiceRunItems`:**
- Mirrors of Xero's figures: `xeroStatus`, `paymentState`, `xeroTotal`, `xeroAmountPaid`, `xeroAmountCredited`, `xeroAmountDue`, `xeroDueDate`, `xeroInvoiceDate`, `xeroFullyPaidOnDate`, plus `lastSyncedAt`.
- `status: 'paid' | 'voided'` and `paidAt`, for the existing screens.
- It never writes `totalInc`, `subtotalEx` or `gstAmount`.

**On `invoiceRuns`:**
- `status: 'completed'`, `completedAt`, `settlement` and `statusBeforeCompleted`, once every invoice is settled. Only from `sent`, `partial` or `failed`; draft, approved, sending and cancelled runs are never touched.
- `reopenedAt` if it reopens.

**On `propertyCharges`:** nothing. A charge stays `invoiced` (its billing lifecycle). The PAID / PART PAID / CREDITED / VOIDED you see is derived from its invoice when read (`chargeDisplayStatus`), so it can't drift from Xero.

**On `settings/xeroSyncStatus`:**
- `connection`, `lastSuccessAt`, `lastAttemptAt`, `lastAttemptTrigger`, `lastHealthCheckAt`, `lastResult`, `lastError` (kind + message).
- Messages are scrubbed of anything token-like.
- The admin dashboard shows this, with a red banner when the last attempt failed.

Every write is a deterministic function of what Xero reports, so repeating a sync changes nothing. Run completion happens in a Firestore transaction, so concurrent syncs agree.

## Tokens

Every Xero request gets its token from `xeroService.getValidAccessToken()`.

Xero rotates the refresh token on each refresh, so refreshes are serialised:
- one in-flight refresh per instance;
- a 20-second lease on `settings/xeroTokens`, across instances.

A 401 on a token another request has already replaced reuses the replacement. Errors carry only Xero's error code (e.g. `invalid_grant`), never a token.

## Dashboard (`/api/admin/invoicing/analytics`, `services/billingDashboard.js`)

- **Total invoiced** (voided excluded)
- **Payments received** (cash)
- **Outstanding** and **Overdue**
- A note line with partially paid, credit applied, voided, and records awaiting a full sync

"Outstanding Invoice Runs" lists only runs with money owing in Xero. Completed runs never appear.

## Not changed

- Invoice generation (`invoice-dry-run`, `settings/invoicing.cronEnabled`, still off).
- Wholesale pricing, invoice amounts, charges, the send flow and Xero payments.
