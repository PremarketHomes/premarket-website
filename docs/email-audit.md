# Premarket email audit

Who controls each email, what triggers it, and its status after the redesign.
"Website" emails are sent by this repo (Vercel). "Firebase" emails are sent by
Cloud Functions, which are deployed separately from `premarket-functions`
(local repo, recovered from deployed version 7).

Design source of truth: `src/app/api/services/emailTemplates.js`
(solid colours only, tables, Outlook VML buttons, dark-mode CSS, plain-text part).
Preview everything locally: `npm run email:previews` then open `email-previews/index.html`.

## Website-controlled (redesigned on branch `feat/email-redesign`)

| Email | Trigger | Code |
|---|---|---|
| Office invitation (new agent account) | Office admin adds / imports / sends | `resendService.sendOfficeInviteEmail` |
| Office invitation (existing user) | Office admin adds an existing user | `resendService.sendOfficeJoinInviteEmail` |
| Password reset (user-requested) | Reset request | `sendPasswordResetEmailTemplate` |
| Password reset (admin-sent) | Admin action | `api/admin/users/[id]/reset-password` |
| Admin "send email" (reset / welcome / live / follow-up) | Admin action | `api/admin/users/[id]/send-email` |
| Property is live | Property goes live | `sendPropertyLiveEmail` |
| New prospect added | Vendor adds a property | `sendPropertyAgentEmail` |
| New buyer registration | Buyer registers interest | `sendNewBuyerInterestEmail` |
| Property link to share | Agent requests link | `sendLink` |
| Listing follow-up (14/30 days) | Daily cron | `sendPropertyFollowUpEmail` |
| Weekly buyer newsletter | Weekly cron | `newsletterService` |
| Daily market report | Daily cron | `cron/market-report` |
| Seller insight report (PDF) | Agent sends report | `reportService` |
| Invoice preview (test) | Admin | `invoicePreviewService` |
| Invoice run ready (staff) | Daily cron | `cron/invoice-dry-run` |
| Contact form (staff) | Website form | `api/contact` |

Not ours: Xero sends the actual invoices; Firebase sends its own password-setup
page (the activation email only links to it via the 14-day Premarket link).

## Firebase-controlled (legacy, deployed v7 — NOT changed, not deployed)

| Email | Trigger | Problems found |
|---|---|---|
| Agent welcome | `onProAgentSignup` (fires for every pro agent, incl. office-created) | Old gradient design, App Store/Google Play. **Replaced** by `welcome/` codebase (redesigned, skips office agents) — awaiting cutover |
| Registered interest (to agent) | `onSeriousOfferCreated` | App download buttons; **may duplicate** the website's buyer-registration email |
| New property match (to buyer) | `onPropertyCreatedMatch` | Old design |
| Buyer welcome | `onBuyerSignup` | Old design |
| Vendor property added | `onVendorPropertyCreated` | "Open the Premarket App" + store buttons |
| Weekly buyer newsletter | `sendWeeklyBuyerNewsletter` | Old design; **duplicates** the website newsletter |
| Property live / new prospect / vendor invite / share link / report | `api` HTTP function | Duplicate old copies of website emails; new-prospect says "inside the Premarket app" |
| In-app notification email | `sendNotificationEmail` | Unstyled; "Open the Premarket app" |
| Campaign emails (`emails/campaigns/*`, `emails/properties/*.html`) | Campaign / video pipeline | App-based instructions |

All Firebase emails also send from a hardcoded Resend key in the deployed source
(a security item, separate from design).

## Disabled accounts and buyer contact details (audit 2026-12-04)

Found during the Mitch Harrop Team handover: the "New buyer registration" email (buyer name, email and phone) went to
the campaign owner's address with no check that the owner's account was still enabled. Every operational email was
reviewed for the same problem.

| Email | Carries buyer contact details? | Recipient check (after this change) |
|---|---|---|
| New buyer registration (`offers/notify-interest`) | **Yes** | Owner only if enabled. Otherwise the campaign's managing BSO, then a manager of its team (each must be activated, verified and already authorised to see the campaign's registrations). Nobody: not sent, admin alert recorded. |
| Seller insight report (`send-report` → `reportService`) | **Yes** (registered buyers) | Team managers: the selling agent is offered only if enabled. Any typed address that belongs to a disabled Premarket account is refused (403). |
| Campaign link / property ready (`agentNotificationService`, `notificationService`) | No | Already skipped disabled sign-in accounts. |
| Listing follow-up (14/30 days) | No | Never sends (see below). |
| Weekly HPH report and copies | No (counts only) | Approved-recipient lock. |
| Daily market report, buyer newsletter | No (aggregates / the buyer's own email) | Unchanged. |
| Founder notifications, invoice emails, invitations, contact form | No | Unchanged. |
| Firebase `onSeriousOfferCreated` (legacy) | **Yes** | Not deployed (Cloud Functions API disabled). Has no disabled-account check: fix before it is ever re-enabled. |

Rules (`src/app/api/services/buyerContactRecipients.js`), evaluated live on every send:
- **Disabled** = the Firebase sign-in account is disabled or missing, or the Premarket record is flagged
  `disabled`/`deactivated` or has a status other than `active`/`invited`. An invited (not yet activated) owner still
  receives their own campaigns' emails, as before.
- **Replacement** = someone who can already see the registration in Premarket: the managing BSO (`managedByUid`, still
  a BSO of the owner's office), else a manager of the campaign's team (`teams/{id}.managerUids`, live team-manager
  check). Never an office-wide fallback, never a typed address.
- **Suppressed** = nothing is sent. The registration stays saved and visible in the campaign report. An
  `adminAlerts/buyerInterestUndelivered__{offerId}` record (server-only, no buyer details) is written. A delivery to a
  replacement writes `adminAlerts/buyerInterestRerouted__{offerId}`.
- Registration emails never include a price. Anonymous price opinions and registered identities stay separate.

## Known issue: the listing follow-up (14/30-day "has it sold?") has never sent (found 2026-12-04, NOT fixed)

`cron/property-followup` selects properties with `.where('archived', '!=', true)`. Firestore's `!=` filter skips
documents that do not have the field at all, and most properties never get an `archived` field until they are archived
(34 of HPH's 38 campaigns on 2026-12-04). Read-only check on 2026-12-04: **no property on the platform has
`followUp14Sent` or `followUp30Sent`**, so the job has never sent one of these emails.

Deliberately left as is, to be reviewed separately (owner: Luke). Notes for that review:
- Each daily run only looks at campaigns created 13–14 and 29–30 days earlier, so a repaired filter should not by
  itself email older campaigns. That still has to be confirmed before any change, along with the copy, the recipient
  check above and whether managed/office campaigns should get it at all.
- The owner of a campaign is the only recipient (no disabled-account check today, though the email has no buyer details).

## Fixes made on the website
- Removed every gradient (white-on-white buttons and heroes).
- Removed all app references from website emails.
- Outlook-safe buttons (VML), fluid 600px layout, dark-mode CSS, plain-text part on every email.
- Office invitation emails rebuilt: clear heading, activate button, 3 steps, 14-day notice, copy-link fallback; office name now escaped.
- Stand-alone admin/staff/report emails moved onto the shared design.
- Links, tokens, subjects, senders and triggers unchanged.
