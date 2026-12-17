# Harcourts Your Day 2027: demonstration guide

Proposed partnership concept: subject to Harcourts approval (including all Harcourts and Your Day branding). Not a
public offer.

## Production presentation (premarket.homes, for Harcourts leadership)
The event runs in production as the presentation (status `preview`). Use it for anything shown to Harcourts.

1. Share the one URL, `https://premarket.homes/yourday`, by email, text or in the proposal (Admin › Your Day ›
   **Presentation** › Copy link). No sign-in, no personal link, no expiry; search engines don't index it. (Never send
   founder logins or Vercel bypass links.)
2. The viewer sees the offer (approximately A$20,000; exactly 100 × A$199 = A$19,900; $0 to pay), how it works,
   coaching, and the "Proposed partnership, pending Harcourts approval" band. Register / Activate show "opens once the
   partnership is approved" (no form, no account, no email).
3. **Leadership dashboard demo** (button in the header, hero and closing section) → `/yourday/demo/leadership`: the
   leadership dashboard with invented agents, offices and figures (labelled "Demonstration" and "Synthetic
   demonstration data"); ALL / Australia / New Zealand views; Leading Your Day Agents. No real data is reachable.
4. Premarket side (super admins, your own login): Admin › Your Day: Overview (status, 100 places), Property
   submissions, Presentation (the URL to copy), Settings (founder alerts, off).
5. To take the page down at any time: Overview › "Hide (back to draft)" (a 404 for everyone; "Show presentation" brings
   it back).

For the full agent journey (activation, submitting a property, review and approval, campaign-ready email, workspace)
use the staging demonstration below: production has no agents taking part until the event opens.

## Staging demonstration (full agent and admin journey)
Every figure in the staging demo is **synthetic** (the screens say so) and lives only in the isolated staging project;
nothing touches production.

## Before you start
- Private link (sets a pass so staging opens without a Vercel sign-in):
  `~/Desktop/Premarket - Harcourts Your Day 2027/PRIVATE - staging preview link.txt`. Open it once per browser.
- Demo logins and activation links (passwords shown once when created; each activation link is personal):
  `~/Desktop/Premarket - Harcourts Your Day 2027/PRIVATE - staging demo logins.txt`.
- Use a private / incognito window per login so you can switch roles quickly.
- Address search is off on staging (Google Maps key restriction): use "Enter it manually". Photo uploads go to a
  small copy on the demo profile (file storage isn't connected on staging). Emails are never sent: they are recorded
  in the console's **Emails → Outbox**, where you can open them (including password-reset and activation emails).
- Staging runs on Firebase's free plan, which allows roughly 50,000 database reads a day. A normal demo uses a small
  part of that; several full re-seeds plus automated testing in one day can use it up, and signed-in pages then show
  errors until the daily reset at **6 pm Brisbane** (5 pm from mid-March to early November). Re-seed at most once a day.

## The story (about 20 minutes)

1. **The offer** (signed out): `/yourday`. "Approximately A$20,000 in campaign sponsorship", with the exact figure
   beside it: 100 sponsored campaigns × A$199 standard value = A$19,900, $0 to pay. `/yourday/terms` shows the draft
   terms (including how leadership reporting works).
2. **Prepared onboarding** (Premarket admin): log in as *Premarket Admin (demo)* → `/dashboard/admin/events` →
   **Roster**. Paste or upload the authorised Harcourts roster (or press "Use the synthetic sample roster"), **Check
   against Premarket** (shows new accounts, existing agents, problems; nothing is written), then **Import**. Each
   agent gets a personal activation link (copy it from the table; emails stay off). Importing never reserves a place.
3. **Activation, new agent**: open *Ruby Roster*'s activation link from the logins file → choose a password → add a
   profile photo or **Skip for now** (never blocks activation) → accept the terms → straight into the Your Day
   workspace, ready to submit a property (activation uses no place). *Nikau Roster* is the New Zealand equivalent.
4. **Activation, existing Premarket agent**: open *Grace Demo (existing agent)*'s link → sign in with her existing
   password (never reset, no second account, nothing asked twice) → photo (optional) → terms → workspace.
5. **Agents not on the roster**: *Daniel Demo (office)* signs in at `/yourday/sign-in` and lands on the short
   registration (office, town, mobile, terms); his office membership is never changed. New agents can create their
   Premarket account and register in one step at `/yourday/register`.
6. **Sign-in and password help**: `/yourday/sign-in` takes every account to the right Your Day screen (workspace,
   activation or leadership). "Forgotten your password?" sends a branded reset email (open it from the console's
   Outbox); the link opens `/yourday/reset-password`, then the dashboard. **Sign out** in the Your Day workspace or
   leadership dashboard returns to `/yourday`; signing out of the standard Premarket dashboard still goes home.
7. **Submit Property** (the agent): log in as *Sarah Demo (AU)* → `/dashboard/yourday`. There is no campaign to
   build: the agent pastes the link to their online listing, ticks that they're the listing agent, and submits. Try
   the complete AU fixture link in the logins file (a synthetic listing page, `…/au/yd-demo-1005`): it is imported in a
   few seconds and shows "Under review"; then approve it as the admin (step 7a) and it becomes "Campaign ready". The
   logins file lists the other fixtures and what each one demonstrates (partial, no photos, no listing data). Sarah's list already has one property at each stage: under review,
   additional information required (reply to Premarket from the card), awaiting sponsorship approval, campaign ready
   (with its Email and SMS links, QR code and copy-ready CRM wording), and one being prepared by Premarket (a website
   we don't import from). An agent can submit several properties. *Tama Demo (NZ)* shows an imported NZ listing and a
   live NZ campaign in NZ$.
7a. **The review queue** (Premarket): as *Premarket Admin (demo)* → console → **Property submissions**. Open Sarah's
   "awaiting approval" property: imported details beside the listing, missing fields, photo order, the confirmed
   price basis (never taken from the listing) and the derived opinion range, content-reuse and auction confirmations.
   **Approve** creates the campaign, its excluded billing record (A$199 value, $0 payable), the links and the QR code
   in one step, and the campaign-ready email appears in **Emails → Outbox** (captured, never sent). Open the newly
   submitted property to show the checklist blocking approval until the price basis and content rights are confirmed;
   "Request information" sends the agent a question. A second agent's copy of the same listing is marked duplicate.
   The queue shows the measured median review time as reviews happen.
7b. **Coaching**: console → **Coaching** (weekly sessions: date, time, time zone, join link, resources, recording).
   The agent workspace shows the next session prominently with Australian and New Zealand times and add-to-calendar;
   the public page shows only the next session's time (join links go to participants only). The links are
   placeholders on example.com; no webinar platform is connected.
8. **The buyer's view**: open a Your Day campaign's buyer page (workspace → "Buyer page"): the Harcourts Your Day
   lockup, the agent's own details unchanged, and a subtle "Powered by Premarket". Compare any non-Your-Day campaign:
   unchanged. The open-home kiosk and the campaign report carry the same Your Day branding.
9. **Results**: *Emma Demo (results)*: views, price opinions and registered buyers (counts only, never buyer details
   next to a price).
10. **Harcourts leadership**: *Leadership AU + NZ (demo)* → `/dashboard/yourday/leadership`. Participation, places
    used of 100, value utilised at A$199 each, weekly activity, regions and offices, price sentiment per currency, and
    **Leading Your Day Agents**: photo, name, office, country, campaigns activated, genuine buyer price opinions,
    campaign views and registered buyers (top 10). Then *Leadership Australia (demo)* (Australian agents only; New
    Zealand isn't available to that account) and *Leadership New Zealand (demo)* (New Zealand only).
11. **Branding settings**: console → **Branding**: the central Your Day configuration (colours, wordmark, "Powered
    by Premarket", email and QR settings) and where it applies. Status "Proposed: subject to Harcourts approval".

## Points worth making
- One platform: the sponsored campaign is an ordinary Premarket campaign; no separate app, data or logins. The same
  Premarket account works for Your Day and for everything else.
- Fully managed: agents only submit a link; Premarket imports, reviews and builds every campaign. Nothing is
  published without a person approving it, and the price range always comes from a confirmed figure.
- The cap is exact: 150 property reservations at the same moment (50 agents × 3) get exactly 100 places
  (automated test). Registration and activation never use a place.
- The importer is demonstrated with synthetic listing pages. Importing real Harcourts listings needs Harcourts'
  written permission and an authorised feed; until then real links are prepared by Premarket by hand.
- Sponsored campaigns can never be invoiced: the billing record is created "excluded" (A$199 value, $0 payable)
  with the campaign, and six separate billing checks refuse it. Live pricing and HPH invoicing are untouched.
- Leaderboard privacy: campaign totals only, never a buyer, an individual opinion or a vendor. Agents who joined
  under earlier terms without opting in, or who switched the leaderboard off on their account, are counted in every
  total but never named (two synthetic examples are in the demo data).
- AUD and NZD are never mixed.

## Reset after a demo
The demo data can be removed and recreated exactly (staging only):
`node node_modules/jiti/lib/jiti-cli.mjs scripts/yourday/seed-staging.mjs --project premarket-ows-staging-dbf1 --remove --execute`,
then run again with `--execute --logins <private file>` (needs the staging service account in
`FIREBASE_SERVICE_ACCOUNT`). This issues new passwords and new activation links. Removal also deletes accounts
prepared through the console's Roster tab. Accounts made during a demo through `/yourday/register` are separate and
can be deleted from Firebase Auth.
