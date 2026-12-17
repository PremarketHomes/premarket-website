# Harcourts Your Day 2027: production-readiness checklist

**Status (17 Dec 2026):** Luke approved the build and a controlled **production presentation launch**, then (same day)
one clean public URL in place of personal links. The event runs in production as the presentation (`preview`):
anyone can open `https://premarket.homes/yourday` without signing in (never indexed: noindex meta, `X-Robots-Tag`, not
in the sitemap); it is marked "Proposed partnership, pending Harcourts approval"; registration / activation /
leadership accounts / event emails / founder alerts are all off, and the leadership demonstration
(`/yourday/demo/leadership`) shows invented data only. Opening to the public (Gate 5) needs
Harcourts' approval of the partnership and Luke's final activation approval, then the typed confirmation in the console
(Overview › Open to the public › "OPEN YOUR DAY"; the server refuses the change without `confirmPublicLaunch: true`).

Event statuses: `draft` = hidden from everyone; `preview` = the presentation (anyone with the URL; nobody can take
part); `open` / `paused` / `closed` = public; `archived` = gone.

## Gate 0 — Commercial and Harcourts approvals (outside engineering)
- [ ] Harcourts approves the partnership, the branding (logo, name usage, colours, "Powered by Premarket", emails,
      QR / sharing assets, kiosk) and the public wording; then set `yourdayBranding.approval` to approved (C14).
- [ ] Commercial terms confirmed: fully managed service, 100 places, A$199 standard value (A$19,900 total, headline
      "Approximately A$20,000"), $0 payable, no per-agent limit by default (decisions register C0–C6).
- [ ] Harcourts' **written permission** to reproduce listing content and photography (including photographers'
      licences), and an authorised feed / CRM export or firewall allow-listing for the importer (I2). Until then the
      Harcourts source stays off and every real listing is prepared by hand.
- [ ] Legal review: the price-basis rules for the buyer opinion range (AU and NZ price-indication rules) and the
      "opinions are not valuations" wording (C5a), together with the terms (C11).
- [ ] Separately: decide the platform-wide A$199 pricing migration plan (C1b). Your Day does not depend on it.
- [ ] Dave Manby decision on HPH participation (C8); eligibility rules (C9); event dates (C10).
- [ ] Participation terms reviewed and finalised (C11), including the leaderboard disclosure (C13); `termsVersion`
      bumped from `yourday-2027-draft-2` and added to `namedReportingTermsVersions`.
- [ ] Leadership access list: who gets ALL / AU-only / NZ-only; "Leading Your Day Agents" on or off per grant (C13).
- [ ] The authorised Harcourts roster (names, emails, office, country) and who at Premarket imports it.

## Gate 1 — Security fixes (separate PRs, merged and deployed first)
- [x] `fix/emails-endpoint-auth` (647033f): merged into this branch and released with the presentation launch.
- [ ] `fix/property-field-hardening` (e2b42ad): confirm the mobile app still creates campaigns (it sends a phone-clock
      `createdAt`), merge, then deploy the rules with separate approval. Rollback ruleset: 443434ef (never 4c3d9c84).
- [ ] Decide the vendor `clientEmail` recipient question (S3).

## Gate 2 — External dependencies
- [ ] Google Maps: identify the owner of the GCP project holding both Maps keys; confirm billing, quotas and referrer
      restrictions; verify New Zealand Places results (suburb / city / region labelling) on a real NZ address.
- [ ] Optional: a staging Maps key (restricted to the staging domain) so Places can be demonstrated on staging.
- [ ] Bunny: a staging upload key if real photo uploads are wanted on staging (production uploads are unaffected).
- [ ] Importer photo storage in production: the importer copies approved listing photos into Premarket's storage
      (`BUNNY_STORAGE_*`); confirm the zone / folder and expected volume (estimate: about US$4–5 per 150 GB delivered).
      `LISTING_IMPORT_AUTHORISED_SOURCES=harcourts` only after the Gate 0 permission; `LISTING_IMPORT_PHOTO_HOSTS` as
      Harcourts specifies.
- [ ] Manual photo upload in the submissions console (not built: today a listing without usable photos needs
      "Request information"). **Required before Gate 5** (Luke, 17 Dec). Production can use the existing Bunny zone;
      a separate staging zone needs a cost / account decision first.
- [ ] New Zealand for ordinary (non-event) campaigns stays off in production (`NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED` unset):
      the `country` on a property is owner-writable under the live rules, so it never decides billing there. Sponsored
      Your Day campaigns take their country from Premarket's reviewed submission (`trustedCountry`) and are never
      invoiced either way. Before NZ opens to ordinary campaigns, the country must come from a source owners can't edit.
- [ ] Email deliverability for the branded activation and password-reset emails (Resend, sender, SPF/DKIM) checked
      with a test address before Gate 6; Firebase Auth's own reset email is not used for Your Day.

## Gate 3 — Merge the branch dark (no behaviour change in production)
- [ ] PR from `feat/yourday-2027`, reviewed. With the flags unset production behaves as today:
  - `/yourday` (including `/yourday/sign-in`, `/activate`, `/forgot-password`, `/reset-password`),
    `/dashboard/yourday`, event console, every `/api/events/*` route (including `submissions`, `qr/prop…`), every
    `/api/admin/events/*` route (including `submissions`, `email-preview`, `coaching`, `offices`), the roster route
    and `/api/public/campaign-event-brand` return 404 or nothing;
  - the standard dashboard sign-out still goes home; Premarket, HPH and office branding are unchanged;
  - the Add Campaign wizard shows no New Zealand option (`NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED` unset);
  - billing for Australian campaigns is byte-identical (record-charge, sweep, invoice run, Xero unchanged for AU);
  - new hourly cron `/api/cron/events-maintenance` returns `skipped: events-disabled`.
- [ ] Deploy Firestore indexes (`firestore.indexes.json`: allocations, places, eventCampaigns, participants, audit).
      No rules change is needed (the new collections, including `eventInvitations`, `eventAuthThrottle`,
      `eventSubmissions` and `eventSubmissionKeys`, are server-only under default-deny).
- [ ] Optional: a Firestore TTL policy on `eventAuthThrottle.expiresAt` so old throttle counters delete themselves.
- [ ] Post-deploy checks: `/yourday` 404; a normal AU campaign still creates a `pending` charge; Charges screen,
      invoice run preview and founder notifications unchanged; Sentry quiet.
- [ ] Rollback: the previous production deployment (Vercel "Promote") — no data migration to undo.

## Gate 4 — Production configuration (approval needed; nothing public yet)
- [ ] Create the event document via the console with `status: 'draft'` (or `preview` for a private check).
- [ ] Settings: eligibility, approval policy, reservation hours, per-agent limit, price sentiment, notifications (all
      email types stay OFF until Gate 6).
- [ ] Leadership grants for the agreed Harcourts accounts (leadership-only accounts get no agent access or billing).
- [ ] Roster: Check, then Import the authorised roster; confirm no duplicate accounts and that existing agents were
      matched (the result table). Activation links are sent only once Gate 6 allows the activation email.
- [ ] `EVENTS_ENABLED=1` / `NEXT_PUBLIC_EVENTS_ENABLED=1` in production, with the event still `draft` / `preview`:
      only superAdmins can see the console; agents see nothing until the event is `open`.

## Presentation launch (approved 17 Dec 2026; replaces "dark" Gates 3–4 for the presentation)
- [ ] Production env (Production only, never Preview): `EVENTS_ENABLED=1`, `NEXT_PUBLIC_EVENTS_ENABLED=1`. Preview
      deployments point at live data, so they keep events off.
- [ ] Indexes deployed (additive); rules unchanged (the event collections are server-only under default deny).
- [ ] Console › Overview › Show presentation (`preview`): creates the event document and the 100 places.
- [ ] Console › Presentation: the one URL to share (`https://premarket.homes/yourday`). Personal links were withdrawn
      17 Dec 2026; an old `/yourday/access/…` link just redirects to `/yourday` and clears its cookie.
- [ ] Founder alerts (Settings): recipients chosen, switch left OFF; nothing is sent while private anyway.
- Privacy (independent review, 17 Dec): page metadata (titles, descriptions) is gated like the pages, so a hidden
  event's client-navigation (RSC) payloads carry nothing; every move from a non-public status (archived included) to
  a public one needs the typed confirmation; Sentry strips old presentation-link paths, the `yd_presentation` cookie
  and the activation token from every event (`src/app/utils/sentryScrub.js`). The public pages show aggregate,
  anonymous figures and synthetic demo data only (no buyer, vendor or agent details).

## Gate 5 — Go live (Harcourts approval in writing + Luke's final activation approval)
- [ ] Manual photo upload fallback built and released (see Gate 2).
- [ ] Console › Overview › Open to the public, typing "OPEN YOUR DAY". Founder alerts on if wanted (Settings).
- [ ] Event `open`; the 100-place pool already exists (created at `preview`; idempotent, never more than 100).
- [ ] Ledger check in the console reads "consistent"; places 100; nothing reserved.
- [ ] Monitor hourly: maintenance results (`expired`, `waitlistPromoted`, `importsRetried`, `ledgerConsistent`),
      billing records of sponsored campaigns (`excluded`, `$0 payable`), and the Your Day founder alerts (Gate 6).
- [ ] Staff the review queue: every campaign is approved by a person (never auto-published). Watch the console's
      measured median review time against the 1–2 minute target.

## Gate 6 — Notifications
- [ ] Review each email in the console preview; switch types on one at a time; every send is once-only and goes
      only to verified recipients who haven't unsubscribed. No event email is sent while the event is private
      (`event-not-public`), whatever the switches say.
- [ ] Founder alerts (Settings › Founder alerts): event opened, new application, property submitted (with import
      outcome), more information needed, campaign live, places in use at 50 / 75 / 90 / 100. Recipients are super
      admin accounts only; each alert reaches each recipient once (emailLog claim + Resend idempotency key); each links
      to the right console tab. Sponsored campaigns no longer trigger the general "campaign launched" founder email.
- [ ] Activation invitations (`activationInvitation`) and password resets: send to a test address first; confirm the
      links open premarket.homes (never a staging or request-supplied host) and expire as stated.

## Evidence (managed model, 2026-12-17)
- End-to-end (Firestore + Auth emulators, real transactions): 22/22 in the rewritten Your Day suite. CAP: 50 agents ×
  3 properties = 150 reservations at once → exactly 100 places, 50 waitlisted, no errors; a later wave of 30 all
  waitlisted; agents held several places (no per-agent limit). ONE PLACE PER PROPERTY (10 simultaneous → 1). OPTIONAL
  LIMIT (limit 2, 4 simultaneous → exactly 2). SUBMIT (fixture import, nothing inferred, duplicates, failures →
  manual). PIPELINE (blockers → 409; request info / reply; approve → campaign, excluded A$199/$0 record with event,
  allocation, campaign, agent, office and country; links; QR PNG; campaign-ready email captured once). IDEMPOTENT
  approve ×5, NZ, DELETION, DEFENCE IN DEPTH, NZ NOT INVOICED, WAITLIST, EXPIRY, CLOSE, REASSIGNMENT, RULES (retired
  routes 410), APPLY (registration and approval take no place), COACHING, LEADERSHIP, LEADING YOUR DAY AGENTS,
  ROSTER → ACTIVATION (no place), PASSWORD RECOVERY, FLAG (new routes 404).
- Importer: 118 unit tests (SSRF, redirects, limits, parsing, photos). No real-site measurements: Harcourts' firewall
  refused the two identified requests (HTTP 403), and the site terms require written permission.
- Seed: the synthetic staging set runs end to end on the emulator, is repeatable, and removes cleanly.

## Evidence (on the branch, 2026-12-16)
- Unit: 3,367 pass, 1 skipped; 5 pre-existing failures (leadership-hub ×2, leadership-invites ×3) that also fail on
  origin/main.
- End-to-end (Firestore emulator, real transactions): 34/34 in six of seven full runs (see the HPH note below). Includes:
  CAP (150 simultaneous agents → exactly 100 places, 50 told "full"; a late wave of 30 all refused), ONE PER AGENT,
  REDEEM, NZ, IDEMPOTENT, ONE CAMPAIGN PER PLACE, DELETION, DEFENCE IN DEPTH, NZ NOT INVOICED, WAITLIST, REASSIGNMENT,
  EXPIRY, RULES, APPLY, LEADERSHIP, FLAG.
- Firestore rules tests: 785 pass (security branch).
- New Zealand: 135 tests; Australian output byte-identical.
- Pre-existing test flake (origin/main too): hph-promo "RETRIES" sends one request 6 times at once and expects exactly
  5 "duplicate" answers. The emulator sometimes cuts off competing transactions with error code 3, so a run sees e.g.
  3 duplicates + 2 errors. Measured 2026-12-16, 20 trials each: main 3/20 and branch 6/20 trials had such errors, and
  in all 40 trials the guarantee held (exactly one campaign, one redemption, no pending charge). Failed 1 of 7 full
  runs on the branch. Worth a separate fix on main: either accept "duplicate or busy" in the test, or retry that error.
- Hosted staging browser check (dpl_6mmVaCce…, 5a83732): 15/15, including a real buyer opinion saved on staging
  (no "preview mode"), NZ$ on an NZ campaign report, named agents for the AU+NZ grant only, distributions = 100%.
- Pre-existing, unrelated: the emailed report shows "Registered" dates one day early on UTC servers (AU).
