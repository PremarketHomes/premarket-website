# Founder campaign notifications

An internal email to approved recipients every time a **genuine** Premarket campaign launches. It covers any office or independent agent, on every creation path.

## When it sends

| Trigger | Where | Timing |
|---|---|---|
| Agent creates own campaign (web) | `POST /api/properties/[id]/record-charge` | right after the response (Next.js `after()`) |
| Agent creates with a promo code | `POST /api/properties/promo-create` | right after the response |
| BSO / office admin creates for an agent | `POST /api/properties/managed` (never for test campaigns) | right after the response |
| Anything else (mobile app, integrations, a charge recorded late), plus retries | the existing hourly `/api/cron/reconcile-property-charges` | within the hour |

All of these call `notifyCampaignLaunch(propertyId)` in `services/founderNotificationService.js`.

## What counts

The recorded `propertyCharges/{propertyId}` record is the financial source of truth, never the retail price.

- **Paid:** charge `pending | queued | invoiced`, not a test. Revenue is the charge's `totalInc` (wholesale). The email labels it as revenue generated, **not cash received**. Cash received and amounts owed come from the Xero-synced invoices.
- **Complimentary:** charge `excluded` **with** a `promoCode`. $0 revenue, with its own subject line.
- **Never notified:**
  - test campaigns, manual exclusions and reversed charges;
  - drafts, demos, hidden or archived listings;
  - campaigns created before notifications were switched on (`enabledFrom`), or more than 48h ago.

**Today / this month** use the Brisbane calendar (UTC+10) and are based on charge `createdAt`:
- paid count and revenue;
- launches, meaning paid + complimentary.

## Exactly once, per recipient

1. `founderNotifications/{propertyId}` is created once, in a transaction. It freezes the kind and the recipient set, so a recipient added later gets nothing retrospective.
2. Each recipient then gets its own durable claim in `emailLog/founder_campaign__{propertyId}__{recipientKey}`, reusing `notificationService.claim`:
   - the claim key is also Resend's Idempotency-Key;
   - **definite rejection:** retried on the next sweep;
   - **uncertain outcome:** retried only under the same key inside Resend's 24h window;
   - **after 5 attempts:** `needs-review`.
3. A failure for one recipient never re-sends to another.

## Settings (super-admins only)

**Admin → Invoicing → Settings → Founder campaign notifications** (`/api/admin/founder-notifications`): on/off, recipients (max 10), and recent activity with masked addresses and scrubbed errors.

The configuration lives in `adminConfig/founderNotifications`. It has no Firestore rule, so the default deny applies, and no client can read it. Switching on stamps `enabledFrom = now`.

Recipient addresses are never in the code base, the client bundle, logs or stored errors: logs and records use a masked address and a hashed key.

## Not changed

- Pricing, promotions, billing and charges.
- Xero sync and invoice generation.
- Existing agent, vendor and buyer emails.
- No buyer data is read for these emails.
