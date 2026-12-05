# Campaign privacy: what buyers can and cannot reach

## The rule

A buyer reaches a campaign **only through its link** (`/prop{number}`, legacy `/p/{code}`, `/find-property?propertyId=`),
without signing in. What they receive is the campaign's **allowlisted buyer-facing view**, built on the server:
`src/app/api/services/publicCampaign.js` (`toPublicCampaign`). Nothing else about a campaign is public.

- The `properties` document is readable only by its listing agent (owner) and superAdmins (`firestore.rules`). Office
  admins, BSOs and team managers work through server routes that check their role (`propertyAccessService`,
  `managedCampaignService`).
- Campaigns cannot be listed, searched or browsed by the public or by an ordinary signed-in account, whether private or
  public. Any account can be created with the public web key, so "signed in" grants nothing about other people's data.
- Never in the public view: vendor contact details (`clientName`, `clientEmail`, `clientPhone`), internal account ids other
  than the selling agent's `userId` (needed for the agent's public profile), billing, stats, integrations, or any field
  not on the allowlist. A new field on a property document is private until it is deliberately added there.
- "Suburb only" (`showSuburbOnly`): the view carries no street address, street parts, Google place id or coordinates, and a
  title that repeats the street address is replaced. That applies to the page source, link-preview metadata and the API.

## Where the view is used

| Surface | How it gets the campaign |
|---|---|
| Campaign page, server render and metadata (`find-property/propertyPage.js` `getProperty`) | Admin SDK, then `toPublicCampaign` |
| Campaign page in the browser (`PropertyPageClient`) | `GET /api/public/campaign?propertyId=` (the same view) |
| iPad kiosk (`?mode=ipad`), branding previews | the campaign page above |
| Open-home check-in (`/open-home/[code]`) | its own allowlisted server view (`openHomePilot.js`) |
| Agent report (`/dashboard/property/[id]`) | `/api/properties/[id]/report` (server checks access) |
| Edit form, listing agent | client read of their own document (allowed by the rules) |
| Edit form, managing BSO / office admin / team manager | `GET /api/properties/[id]/managed` returns `editFormView` (no vendor contact details) |

## Related restrictions

- `/api/v1/*` accepts an approved API key, or a bearer token **from a superAdmin only**. Accounts cannot give themselves
  `apiAccess` (users create rule).
- `likes` and `propertyEngagement` are readable only by their own account (each record names a campaign).
- `agents` (one document by id is public; the list is the account's own), `agencyBrands` and `offices` (list: superAdmin).
- `displays` is superAdmin-only.

## Retired (Dec 2026)

Buyer sign-up (`/signup`, which now redirects to `/join`), the buyer dashboard, `/listings`, the public TV display pages
(`/tv/*`), the like button and `/api/buyer/*`. Old addresses redirect (`next.config.mjs`). Buyer accounts and their
history are kept; a legacy buyer-only account that signs in lands on the home page. Anonymous price opinions and serious
buyer registrations need no account and are unchanged.

## Deploying a change to this

The app must not depend on a rule that is not live yet, and the rules must not refuse a read the live app still makes:
deploy the app first, then `firestore.rules` (`npx firebase deploy --only firestore:rules --project premarket-homes`),
after comparing the repo rules with the live release. Rolling the app back while the closed rules are live breaks
nothing that reads through the server, but an app version from before this change reads campaigns with a public REST
call and would show "Property not found" on every campaign link.
