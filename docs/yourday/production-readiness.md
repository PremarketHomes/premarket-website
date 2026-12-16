# Harcourts Your Day 2027: production-readiness checklist

Nothing below is approved for production. Each gate needs its own approval from Luke / Phil; Harcourts approval is
needed before anything is public. Production keeps every event page and route switched off (404) until Gate 5.

## Gate 0 — Commercial and Harcourts approvals (outside engineering)
- [ ] Harcourts approves the partnership, the branding (logo, name usage) and the public wording.
- [ ] Commercial terms confirmed: 100 places, A$200 value, $0 payable, one per agent (decisions register C1–C6).
- [ ] Dave Manby decision on HPH participation (C8); eligibility rules (C9); event dates (C10).
- [ ] Participation terms reviewed and finalised (C11); `termsVersion` bumped from `yourday-2027-draft-1`.
- [ ] Leadership access list: who gets ALL / AU-only / NZ-only; named-agent reporting yes/no (C13).

## Gate 1 — Security fixes (separate PRs, merged and deployed first)
- [ ] `fix/emails-endpoint-auth` (647033f): open PR, review, merge, deploy. **Required before any public registration.**
- [ ] `fix/property-field-hardening` (e2b42ad): confirm the mobile app still creates campaigns (it sends a phone-clock
      `createdAt`), merge, then deploy the rules with separate approval. Rollback ruleset: 443434ef (never 4c3d9c84).
- [ ] Decide the vendor `clientEmail` recipient question (S3).

## Gate 2 — External dependencies
- [ ] Google Maps: identify the owner of the GCP project holding both Maps keys; confirm billing, quotas and referrer
      restrictions; verify New Zealand Places results (suburb / city / region labelling) on a real NZ address.
- [ ] Optional: a staging Maps key (restricted to the staging domain) so Places can be demonstrated on staging.
- [ ] Bunny: a staging upload key if real photo uploads are wanted on staging (production uploads are unaffected).

## Gate 3 — Merge the branch dark (no behaviour change in production)
- [ ] PR from `feat/yourday-2027`, reviewed. With the flags unset production behaves as today:
  - `/yourday`, `/dashboard/yourday`, event console and every `/api/events/*` route return 404;
  - the Add Campaign wizard shows no New Zealand option (`NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED` unset);
  - billing for Australian campaigns is byte-identical (record-charge, sweep, invoice run, Xero unchanged for AU);
  - new hourly cron `/api/cron/events-maintenance` returns `skipped: events-disabled`.
- [ ] Deploy Firestore indexes (`firestore.indexes.json`: allocations, places, eventCampaigns, participants, audit).
      No rules change is needed (the new collections are server-only under default-deny).
- [ ] Post-deploy checks: `/yourday` 404; a normal AU campaign still creates a `pending` charge; Charges screen,
      invoice run preview and founder notifications unchanged; Sentry quiet.
- [ ] Rollback: the previous production deployment (Vercel "Promote") — no data migration to undo.

## Gate 4 — Production configuration (approval needed; nothing public yet)
- [ ] Create the event document via the console with `status: 'draft'` (or `preview` for a private check).
- [ ] Settings: eligibility, approval policy, reservation hours, per-agent limit, price sentiment, notifications (all
      email types stay OFF until Gate 6).
- [ ] Leadership grants for the agreed Harcourts accounts (leadership-only accounts get no agent access or billing).
- [ ] `EVENTS_ENABLED=1` / `NEXT_PUBLIC_EVENTS_ENABLED=1` in production, with the event still `draft` / `preview`:
      only superAdmins can see the console; agents see nothing until the event is `open`.

## Gate 5 — Go live (Harcourts approval in writing)
- [ ] Event `open`; the 100-place pool is created automatically on opening (idempotent, never more than 100).
- [ ] Ledger check in the console reads "consistent"; places 100; nothing reserved.
- [ ] Monitor hourly: maintenance results (`expired`, `waitlistPromoted`, `ledgerConsistent`), billing records of
      sponsored campaigns (`excluded`, `$0 payable`), founder notifications labelled "Sponsored: Your Day".

## Gate 6 — Notifications
- [ ] Review each email in the console preview; switch types on one at a time; every send is once-only and goes
      only to verified recipients who haven't unsubscribed.

## Evidence (on the branch, 2026-12-16)
- Unit: 3,362+ pass; 5 pre-existing failures (leadership-hub ×2, leadership-invites ×3) that also fail on origin/main.
- End-to-end (Firestore emulator, real transactions): 34/34, four consecutive full runs. Includes:
  CAP (150 simultaneous agents → exactly 100 places, 50 told "full"; a late wave of 30 all refused), ONE PER AGENT,
  REDEEM, NZ, IDEMPOTENT, ONE CAMPAIGN PER PLACE, DELETION, DEFENCE IN DEPTH, NZ NOT INVOICED, WAITLIST, REASSIGNMENT,
  EXPIRY, RULES, APPLY, LEADERSHIP, FLAG.
- Firestore rules tests: 785 pass (security branch).
- New Zealand: 135 tests; Australian output byte-identical.
- Known test-environment flake: hph-promo "RETRIES" could fail when run straight after the 150-request CAP test in
  the same emulator; passes 10/10 in isolation on both main and the branch; mitigated (the event test file leaves the
  emulator settled) and green in the last four full runs.
- Pre-existing, unrelated: the emailed report shows "Registered" dates one day early on UTC servers (AU).
