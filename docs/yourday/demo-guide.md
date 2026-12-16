# Harcourts Your Day 2027: private demonstration guide (staging)

Proposed partnership concept: subject to Harcourts approval. Not a public offer. Every figure in the demo is
**synthetic** (the screens say so) and lives only in the isolated staging project; nothing touches production.

## Before you start
- Private link (sets a pass so staging opens without a Vercel sign-in):
  `~/Desktop/Premarket - Harcourts Your Day 2027/PRIVATE - staging preview link.txt`. Open it once per browser.
- Demo logins (passwords shown once when created):
  `~/Desktop/Premarket - Harcourts Your Day 2027/PRIVATE - staging demo logins.txt`.
- Use a private / incognito window per login so you can switch roles quickly.
- Address search is off on staging (Google Maps key restriction): use "Enter it manually". Photo uploads are off on
  staging: press "Use sample photos" on the media step. Emails are never sent (recorded in the console's outbox).

## The story (about 15 minutes)

1. **The offer** (signed out) — `/yourday`. The landing page: what Your Day is, 100 sponsored campaigns across
   Australia and New Zealand, A$200 value, $0 to pay, how it works. `/yourday/terms` shows the draft terms.
2. **Registration** — `/yourday/register`. An agent creates their Premarket account and applies in one step
   (country, office, mobile, terms). Their office membership is never changed.
3. **Approval** — log in as *Premarket Admin (demo)* → `/dashboard/admin/events`. Applications, approve, places
   (100 in the pool), the ledger check, campaigns with billing "excluded · $0 payable", audit trail, email outbox.
4. **The agent's workspace** — log in as *Sarah Demo (AU)* → `/dashboard/yourday`. Place reserved, countdown,
   A$200 value / you pay $0. Press **Create my sponsored campaign**: the normal Add Campaign steps, ending with
   "Sponsored Your Day campaign: A$200 value, you pay $0" (no fee, no promo code). It lands back in the workspace.
5. **New Zealand** — log in as *Tama Demo (NZ)*: the same journey with a New Zealand address (suburb, town/city,
   region), Auckland time, NZ$ prices on the buyer page.
6. **The buyer's view** — open a campaign's buyer page (from the workspace's "Buyer page" link) signed out: the
   anonymous price-opinion slider and the separate "register interest" step.
7. **Results** — log in as *Emma Demo (results)* → `/dashboard/yourday`: views, price opinions and registered
   buyers for her sponsored campaign (counts only, never buyer details next to a price).
8. **Harcourts leadership** — log in as *Leadership AU + NZ (demo)* → `/dashboard/yourday/leadership`:
   participation, places used of 100, weekly activity, activation, by region / office, price sentiment per currency
   (with its method and minimum group sizes). Switch ALL / Australia / New Zealand. This account is also allowed to
   see named agents, so "Agents who consented to be named" lists the top six of the agents who ticked consent.
   Then *Leadership Australia (demo)*: New Zealand isn't available to that account at all, and no agent is named.
   A new campaign starts **Private** (the workspace says so): open it and switch Private to Public to show buyers.

## Points worth making
- One platform: the sponsored campaign is an ordinary Premarket campaign; no separate app, data or logins.
- The cap is exact: 150 agents reserving at the same moment get exactly 100 places (automated test).
- Sponsored campaigns can never be invoiced: the billing record is created "excluded" with the campaign, and six
  separate billing checks refuse it. HPH's own pricing and invoicing are untouched.
- Buyer privacy: price opinions are anonymous; leadership sees aggregates only, with minimum group sizes.
- AUD and NZD are never mixed.

## Reset after a demo
The demo data can be removed and recreated exactly (staging only):
`node scripts/yourday/seed-staging.mjs --project premarket-ows-staging-dbf1 --remove --execute`, then run again
with `--execute --logins <private file>` (needs the staging service account in `FIREBASE_SERVICE_ACCOUNT`).
Accounts made during a demo through `/yourday/register` are separate and can be deleted from Firebase Auth.
