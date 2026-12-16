# Harcourts Your Day 2027: decisions register

Proposed partnership concept: subject to Harcourts approval. Nothing here is a commercial commitment by Harcourts.
Status: **Decided** (in the approved brief, or an engineering choice made within it) · **Open** (needs the named owner).

## Commercial and eligibility

| # | Decision | Status | Owner | Where it lives |
|---|----------|--------|-------|----------------|
| C1 | 100 sponsored campaigns, AU + NZ combined, A$200 value each, $0 payable | Decided (brief) | — | `utils/events/yourday.js` `sponsorship.cap` (fixed, not editable at runtime) |
| C2 | One sponsored campaign per agent by default; configurable 1–5 | Decided (brief) | — | console Settings → `perAgentLimit` |
| C3 | No geographic or office quotas; first come, first served | Decided (brief) | — | no per-office limit anywhere in the code |
| C4 | Reservation expiry default 72 hours; configurable 1–720 hours | Decided (engineering default) | Luke / Phil to confirm | console Settings → `reservationTtlHours` |
| C5 | Waitlist: freed places go to waitlisted agents in application order, automatically (hourly, or the console's sweep) | Decided (engineering) | Luke / Phil to confirm | `promoteWaitlist` |
| C6 | No automatic conversion to paid; sponsored campaigns are permanently excluded from billing | Decided (brief) | — | excluded charge record + 6 billing guards |
| C7 | Existing HPH retail pricing, wholesale pricing and invoicing settings unchanged | Decided (brief) | — | no settings writes anywhere in the event code |
| C8 | HPH participation subject to Dave Manby; eligibility configurable by office | **Open** | Luke / Phil with Dave Manby | console Settings → include / exclude office ids |
| C9 | Who qualifies (Harcourts email domains, auto-approve verified agents, or approve every application) | **Open** | Luke / Phil + Harcourts | console Settings → `emailDomains`, `autoApproveVerified`, `requiresApproval` |
| C10 | Event dates (registration, campaigns open, Your Day, close) | **Open**: placeholders shown as "to be confirmed" | Harcourts | `yourday.js` `dates` (`placeholder: true`) |
| C11 | Participation terms text | **Open**: draft only (`yourday-2027-draft-1`) | Luke / Phil (legal review) | `/yourday/terms` |
| C12 | Price-sentiment for leadership: on, with minimum group sizes (3 agents, 5 campaigns, 3 opinions per campaign) | Decided (engineering, on in the demo) | Harcourts to accept | console Settings → `pricingIntelligence` |
| C13 | Leadership sees named agents only when an agent consents AND the grant allows it (default off) | Decided (engineering) | Harcourts to accept | grant `namedAgentReporting` |
| C14 | Co-branding: text wordmark only, no Harcourts logo, "Proposed partnership concept" on every screen | Decided (brief) | Harcourts approval needed before any public use | `YourDayChrome.js` |

## Architecture

| # | Decision | Why |
|---|----------|-----|
| A1 | The cap is structural: a fixed pool of 100 place documents; a reservation claims one in a transaction | A single counter document failed liveness under 150 simultaneous requests (11 succeeded, 139 timed out); the pool gave exactly 100 / 50 |
| A2 | Attribution, participation, allocations and grants are server-only collections (default-deny rules) | The browser can never mark a campaign sponsored or change its country of participation |
| A3 | One campaign model: a sponsored campaign is an ordinary `properties` document plus `eventCampaigns/{propertyId}` | No duplicated campaign records, no separate app, database or auth |
| A4 | Billing record created `excluded` (with a `sponsorship` block) in the same transaction as the campaign | Nothing can bill it first; guards in sweep, record-charge, invoice run, agency invoice, Xero send/preview, retro promotion |
| A5 | A redeemed place is never released; deleting the campaign doesn't free it | Brief |
| A6 | The generic reassign tool refuses event campaigns; the event console moves owner + attribution and keeps the place | Brief |
| A7 | No artificial "Your Day" office; office membership is never changed | Brief; participants declare their office, verified by an admin or email domain |
| A8 | HPHNOVEMBER code not reused; the atomic complimentary-creation pattern is | Brief |
| A9 | Analytics use the HPH weekly-report definitions (views without suspected scanners; priced, non-excluded opinions; serious registrations) | One methodology across HPH and Your Day; sponsored HPH campaigns stay in HPH reporting |
| A10 | AUD and NZD are never mixed: per-currency price sentiment, NZD shown as NZ$ | Brief |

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
| E1 | Five event emails (application received, approved, allocation confirmed, reservation expiring, campaign activated): send-once, verified recipients, unsubscribe respected, preview in the console | Built |
| E2 | Every event email type defaults OFF; no live email during development or demonstration; staging records them in `stagingEmailOutbox` | Decided (brief) |

## Security (prepared, not deployed)

| # | Decision | Status | Owner |
|---|----------|--------|-------|
| S1 | `/api/emails` fix: owner or superAdmin only, caller's own address, content from stored data, 20/day | Branch `fix/emails-endpoint-auth` (647033f), not pushed | Luke merges; must ship before any public registration |
| S2 | Protected property fields hardened in Firestore rules (61 new rules tests, 785 pass) | Branch `fix/property-field-hardening` (e2b42ad), not pushed | Luke: mobile-app compatibility check (phone-clock `createdAt`), then separate approval to deploy rules (rollback 443434ef, never 4c3d9c84) |
| S3 | Vendor `clientEmail` as an email recipient: keep (with checks) or remove the route | **Open** | Luke / Phil |

## Environment

| # | Decision |
|---|----------|
| V1 | Hosted staging = separate Vercel project `premarket-yourday-staging` (no Git link; deployed only by `deploy-staging.sh`), Firebase `premarket-ows-staging-dbf1` (Spark plan: no billing, so no Firebase cost), protection covering every URL (`ssoProtection: all`) |
| V2 | Production keeps `EVENTS_ENABLED` and `NEXT_PUBLIC_EVENTS_ENABLED` unset: every event page and route is a 404 |
| V3 | Vercel spend: the staging project adds no paid resources; team-wide spend alerts are a team billing setting shared with production, so **not changed**; Luke can add a notification-only alert in Vercel → Settings → Billing if wanted |
