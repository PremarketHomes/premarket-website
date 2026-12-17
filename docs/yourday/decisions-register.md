# Harcourts Your Day 2027: decisions register

Proposed partnership concept: subject to Harcourts approval. Nothing here is a commercial commitment by Harcourts.
Status: **Decided** (in the approved brief, or an engineering choice made within it) · **Open** (needs the named owner).

## Commercial and eligibility

| # | Decision | Status | Owner | Where it lives |
|---|----------|--------|-------|----------------|
| C1 | 100 sponsored campaigns, AU + NZ combined, **A$199 standard value each (100 × A$199 = A$19,900)**, $0 payable. Headline "Approximately A$20,000 in campaign sponsorship" only with the exact value shown alongside | Decided (Luke, refinements 16 Dec; was A$200) | — | `utils/events/yourday.js` `sponsorship.cap` / `valueAmount` (fixed, not editable at runtime); `yourday/_lib/landing.js` |
| C1a | The sponsored campaign's excluded billing record shows the **event value (A$199)**, not the live price setting; the live price (`settings/invoicing.pricePerListing`, $200 today) and HPH billing are not changed. Historical charges and invoices are never rewritten | Decided (engineering, per brief) | — | `billingService.buildSponsorshipExclusion` |
| C1b | Platform-wide A$199 (retail and wholesale, including HPH): a **separate migration plan**, not part of Your Day | **Open**: plan awaiting approval | Luke / Phil (HPH: Dave Manby) | `Pricing migration plan - A$199 standard price (for approval).md` |
| C0 | **Fully managed service**: agents submit their listing link; Premarket imports, reviews and creates every sponsored campaign (agents no longer build Your Day campaigns themselves; the self-service reserve / create routes return 410). Normal Premarket campaign creation is unchanged | Decided (consolidated brief, 17 Dec) | — | `services/events/eventSubmissions.js`; `docs/yourday/submissions-contract.md` |
| C2 | **No per-agent limit by default** (an agent may have several sponsored properties). An admin may set an event limit (1–100) or a per-agent roster place limit (1–100); when set, it is exact under concurrency | Decided (consolidated brief, 17 Dec; was "one per agent, 1–5") | — | console Settings → `perAgentLimit` (blank = none); roster "Place limit" |
| C2a | A place belongs to a **property submission**, reserved when Premarket confirms the property eligible and redeemed when the campaign is created. Registration, roster import, approval and activation never take a place | Decided (brief §9, §19) | — | `eventLedger.reserveForSubmission` |
| C3 | No geographic or office quotas; first come, first served | Decided (brief) | — | no per-office limit anywhere in the code |
| C4 | Reservation expiry default 72 hours; configurable 1–720 hours. A lapsed reservation returns its property to review | Decided (engineering default) | Luke / Phil to confirm | console Settings → `reservationTtlHours` |
| C5 | Waitlist: when the pool is full, a property waits; freed places go to waitlisted **properties** in submission order, automatically (hourly, or the console's sweep) | Decided (engineering) | Luke / Phil to confirm | `promoteWaitlistedSubmissions` |
| C5a | Every campaign is reviewed by a person before it is published (never auto-published). The opinion range comes only from a price basis the reviewer confirms (never inferred from the listing) | Decided (brief §12–13) | Legal review of the price-basis rules (AU/NZ price-indication) | review checklist in `eventSubmissions.reviewChecklist` |
| C6 | No automatic conversion to paid; sponsored campaigns are permanently excluded from billing | Decided (brief) | — | excluded charge record + 6 billing guards |
| C7 | Existing HPH retail pricing, wholesale pricing and invoicing settings unchanged | Decided (brief) | — | no settings writes anywhere in the event code |
| C8 | HPH participation subject to Dave Manby; eligibility configurable by office | **Open** | Luke / Phil with Dave Manby | console Settings → include / exclude office ids |
| C9 | Who qualifies (Harcourts email domains, auto-approve verified agents, or approve every application) | **Open** | Luke / Phil + Harcourts | console Settings → `emailDomains`, `autoApproveVerified`, `requiresApproval` |
| C10 | Event dates (registration, campaigns open, Your Day, close) | **Open**: placeholders shown as "to be confirmed" | Harcourts | `yourday.js` `dates` (`placeholder: true`) |
| C11 | Participation terms text, including the leadership-reporting disclosure and the managed-service description | **Open**: draft only (`yourday-2027-draft-3`; draft-2 acceptances still count for naming) | Luke / Phil (legal review, including the leaderboard disclosure) | `/yourday/terms` |
| C12 | Price-sentiment for leadership: on, with minimum group sizes (3 agents, 5 campaigns, 3 opinions per campaign) | Decided (engineering, on in the demo) | Harcourts to accept | console Settings → `pricingIntelligence` |
| C13 | **Leading Your Day Agents**: participants are included by default under the disclosed terms (no opt-out toggle in onboarding). Top 10, ranked by genuine buyer price opinions, then registered buyers. Columns: photo, name, office, country, campaigns activated, genuine price opinions, campaign views, registered buyers. Never a buyer identity, an individual opinion amount or vendor details | Decided (Luke, refinements 16 Dec; replaces opt-in consent) | Harcourts to accept; legal review with C11 | `eventLeadership.namedInReporting`, `LEADERBOARD_SIZE`; grant `namedAgentReporting` (now default on) |
| C13a | Existing privacy choices win: an agent who joined under earlier terms without opting in, or whose account has `showLeaderboard: false`, is counted in totals but never named. No consent or preference record is rewritten | Decided (brief) | — | `config.namedReportingTermsVersions` |
| C13b | Country permissions: AU-only leadership sees Australian agents only, NZ-only sees New Zealand only, combined sees both (server-side, before any data leaves) | Decided (brief) | — | `resolveSelection` |
| C14 | Co-branding: one central Your Day branding configuration (colours, wordmark, templates, buyer pages, dashboards, reports, emails, QR/sharing assets, kiosk) with a subtle "Powered by Premarket". Applies **only** to Your Day campaigns; agent and office branding is never overwritten. Status "proposed": the "Proposed partnership concept" notice shows everywhere until the status is set to approved | Decided (brief) | **Harcourts approval needed** before any public use (logo, name usage, colours, wording) | `utils/events/yourdayBranding.js`; console → Branding |

## Listing importer

| # | Decision | Status | Owner |
|---|----------|--------|-------|
| I1 | Source preference: authorised feed → CRM export → structured data on the listing page → permitted page text → manual. Deterministic extraction only (no AI, no paid scraping service) | Decided (brief §12) | — |
| I2 | **The Harcourts source is switched off** (`LISTING_IMPORT_AUTHORISED_SOURCES` unset). The Harcourts AU and NZ website terms prohibit reproducing content, including photographs, without written permission, and Harcourts' firewall refused our honest, identified requests (HTTP 403, two requests). Real Harcourts links go to "prepared by Premarket" (manual). Demonstrations use synthetic fixture listings | **Open**: needs Harcourts' written permission (content + photos, including photographer licences) and an authorised feed or firewall allow-listing | Luke / Phil with Harcourts |
| I3 | Never bypass access controls, CAPTCHA, rate limits or anti-bot protection; a 401/403/407/429/451 stops the import without retrying | Decided (brief §12, §22) | — |
| I4 | Fetch limits: https only, public addresses only (SSRF checks on every redirect), 3 redirects, 10 s, 3 MB, 1.5 s between requests to one host; photos signature-checked, ≤ 15 MB, 200–12,000 px, copied to Premarket storage (never hot-linked) | Built + tested (118 tests) | — |
| I5 | Imported text is untrusted: plain text only, never used to decide anything; nothing is published until a person approves | Built + tested | — |
| I6 | Measured import / review times: none real yet (no authorised source). Fixture parsing ≈ 0.07 ms; estimates 0.5–3 s per real import, 2–4 min per complete review, 10–15 min when sparse/manual. The console records real medians as reviews happen | Estimate | — |
| I7 | Operating cost (estimate): under A$1 a month for 100 properties' fetching and parsing (existing hosting); photo storage/delivery about US$4–5 per 150 GB on the existing CDN. No new paid service | Estimate | Luke (any storage zone for staging is a paid decision) |

## Architecture

| # | Decision | Why |
|---|----------|-----|
| A1 | The cap is structural: a fixed pool of 100 place documents; a reservation claims one in a transaction | A single counter document failed liveness under 150 simultaneous requests (11 succeeded, 139 timed out); the pool gave exactly 100 / 50. Re-tested 17 Dec with 50 agents × 3 properties (150 at once): exactly 100 reserved, 50 waitlisted, then 30 more all waitlisted |
| A2 | Attribution, participation, allocations and grants are server-only collections (default-deny rules) | The browser can never mark a campaign sponsored or change its country of participation |
| A3 | One campaign model: a sponsored campaign is an ordinary `properties` document plus `eventCampaigns/{propertyId}` | No duplicated campaign records, no separate app, database or auth |
| A4 | Billing record created `excluded` (with a `sponsorship` block) in the same transaction as the campaign | Nothing can bill it first; guards in sweep, record-charge, invoice run, agency invoice, Xero send/preview, retro promotion |
| A5 | A redeemed place is never released; deleting the campaign doesn't free it | Brief |
| A6 | The generic reassign tool refuses event campaigns; the event console moves owner + attribution and keeps the place | Brief |
| A7 | No artificial "Your Day" office; office membership is never changed | Brief; participants declare their office, verified by an admin or email domain |
| A8 | HPHNOVEMBER code not reused; the atomic complimentary-creation pattern is | Brief |
| A9 | Analytics use the HPH weekly-report definitions (views without suspected scanners; priced, non-excluded opinions; serious registrations) | One methodology across HPH and Your Day; sponsored HPH campaigns stay in HPH reporting |
| A10 | AUD and NZD are never mixed: per-currency price sentiment, NZD shown as NZ$ | Brief |

## Onboarding and sign-in

| # | Decision | Status |
|---|----------|--------|
| O1 | Prepared onboarding: a Premarket admin imports the authorised Harcourts roster (CSV or paste, up to 500 rows): **Check** first (nothing written), then **Import**. New people get a Premarket agent account with no password (`accountStatus: invited`); existing Premarket agents are matched by email and never duplicated, reset or asked again for what Premarket already has. Importing never reserves a place | Built + tested (emulator e2e) |
| O2 | Activation links: 32 random bytes, stored only as a SHA-256 hash, valid 14 days, single participant; a new link replaces the old; removed / declined / withdrawn participants' links stop working; the token is removed from the address bar and pages send no referrer | Built + tested |
| O3 | Activation: set a password (new account; Firebase's own reset code) or sign in (existing agent) → optional profile photo (never blocks) → accept the terms → workspace (Submit Property). Activation takes no place | Built + tested |
| O4 | Agents not on the roster use the streamlined registration (sign in, then office / town / mobile / terms; or create the Premarket account in the same step) | Built |
| O5 | Branded auth reuses Firebase Auth and the existing account (no separate auth service): `/yourday/sign-in`, `/forgot-password`, `/reset-password`, `/activate`. Return destinations are limited to Your Day paths on this site (anything else is ignored: no open redirects) | Built + tested |
| O6 | Sign-out from the Your Day workspace or leadership dashboard → `/yourday`; the standard dashboard sign-out is unchanged (→ home) | Built + tested |
| O7 | Password recovery: the same answer whether or not an account exists; at most 3 emails an hour per address and 20 per client; the work runs after the response; sent through the normal email path (staging: outbox only) | Built + tested |
| O8 | The activation email type (`activationInvitation`) defaults OFF like every event email; on staging the console shows each link to copy | Decided (brief: no live emails) |
| O9 | Staging only: if file storage isn't connected, the activation photo is kept as a small (256 px) copy on the demo profile; production uses the normal upload | Staging-only fallback |

## New Zealand

| # | Decision | Status |
|---|----------|--------|
| N1 | NZ addresses (suburb, town/city, region, 4-digit postcode), NZ phones, NZ$ display, Pacific/Auckland reporting with daylight saving | Built and tested (135 tests); real Google Places NZ labelling **unverified** (see blockers) |
| N2 | No NZD invoicing, no Xero multi-currency | Decided (brief) |
| N3 | A non-sponsored NZ campaign gets an `excluded` record with `countryHold.reviewRequired`; invoice run and Xero guard also refuse any NZ campaign; founders are told "New Zealand: not invoiced (review)" | Built + tested |
| N4 | The NZ option in the Add Campaign wizard is behind `NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED` (off in production); a sponsored link fixes the country from the participation | Built |
| N5 | Agent workspace shows Australian times in Australia/Sydney (Brisbane agents see AEDT in summer) | **Open**: per-state time zones are a small follow-up if wanted |

## Notifications

| # | Decision | Status |
|---|----------|--------|
| E1 | Event emails (application received, approved, place held, information requested, campaign ready; reservation expiring is unused in the managed model): send-once, verified recipients, unsubscribe respected, preview in the console; plus two account emails (activation invitation, password reset). All use the central Your Day email layout | Built |
| E1a | The campaign-ready email carries the address, buyer / Email / SMS links, the QR code, the dashboard link, copy-ready SMS and email wording with CRM instructions, the next coaching session and support. Premarket never contacts the agent's buyer database; the agent sends from their own CRM | Built + tested |
| E2 | Every event email type defaults OFF; no live email during development or demonstration; staging records them in `stagingEmailOutbox` (staging has campaign-ready, information-requested and place-held switched on, captured only) | Decided (brief) |

## Coaching

| # | Decision | Status |
|---|----------|--------|
| W1 | Weekly coaching webinars are configured in the console (title, description, date/time, time zone, length, https join link, resources, recording). No webinar platform is integrated or purchased: the join link is whatever meeting tool Premarket already uses | Built + tested |
| W2 | The public page shows the next session's time only; join links go only to approved participants; add-to-calendar (.ics and Google) on the workspace | Built + tested |

## Security (prepared, not deployed)

| # | Decision | Status | Owner |
|---|----------|--------|-------|
| S1 | `/api/emails` fix: owner or superAdmin only, caller's own address, content from stored data, 20/day | Branch `fix/emails-endpoint-auth` (647033f), not pushed | Luke merges; must ship before any public registration |
| S2 | Protected property fields hardened in Firestore rules (61 new rules tests, 785 pass) | Branch `fix/property-field-hardening` (e2b42ad), not pushed | Luke: mobile-app compatibility check (phone-clock `createdAt`), then separate approval to deploy rules (rollback 443434ef, never 4c3d9c84) |
| S3 | Vendor `clientEmail` as an email recipient: keep (with checks) or remove the route | **Open** | Luke / Phil |

## Environment

| # | Decision |
|---|----------|
| V1 | Hosted staging = separate Vercel project `premarket-yourday-staging` (no Git link; deployed only by `deploy-staging.sh`), Firebase `premarket-ows-staging-dbf1` (Spark plan: no billing, so no Firebase cost; daily free quota, about 50,000 reads, resets 6 pm Brisbane; when it runs out, signed-in staging pages fail until the reset), protection covering every URL (`ssoProtection: all`) |
| V1a | Links in staging emails (activation, password reset, notifications) point at the staging address, never the live site and never the request's Host header | `services/events/eventOrigin.js` |
| V2 | Production keeps `EVENTS_ENABLED` and `NEXT_PUBLIC_EVENTS_ENABLED` unset: every event page and route is a 404 |
| V3 | Vercel spend: the staging project adds no paid resources; team-wide spend alerts are a team billing setting shared with production, so **not changed**; Luke can add a notification-only alert in Vercel → Settings → Billing if wanted |
