# Your Day 2027: API contract (UI ⇄ server)

The UI is built against these shapes. The server returns exactly these keys. Event id: `yourday-2027` (`src/app/utils/events/yourday.js`).

Ground rules:
- Every route returns **404 unless `EVENTS_ENABLED=1`**. That setting is on in staging only and never in production.
- Authenticated routes use `authFetch` (Firebase ID token). Every permission is decided on the server.
- Money is always `{ amount, currency }`. AUD and NZD are never added together.
- Synthetic data: any payload built from demo data carries `synthetic: true`. The UI then shows a "Synthetic demonstration data" label.

## Public

`GET /api/events/yourday-2027/public` (no auth)
```json
{ "event": { "id": "yourday-2027", "name": "Harcourts Your Day 2027", "status": "preview|open|paused|closed",
  "countries": ["AU","NZ"],
  "sponsorship": { "cap": 100, "valueAmount": 199, "valueCurrency": "AUD", "payableAmount": 0, "perAgentLimit": 1 },
  "placesRemaining": 63, "datesPlaceholder": true,
  "dates": { "AU": { "registrationOpens": "2027-02-01", "campaignsOpen": "2027-02-08", "yourDay": "2027-03-20", "closes": "2027-04-30" }, "NZ": { } } } }
```

## Agent

`GET /api/events/yourday-2027/me` (auth)
```json
{ "event": { ...same as public... },
  "eligibility": { "canApply": true, "reason": null },
  "participant": null | { "status": "invited|applied|approved|waitlisted|declined|withdrawn|removed", "country": "AU|NZ",
      "declaredOffice": { "name": "Harcourts Example", "city": "Brisbane" }, "officeId": null,
      "verification": { "method": "email-domain|office|admin|roster|null" }, "appliedAt": "ISO", "decidedAt": "ISO|null",
      "termsVersion": "yourday-2027-draft-2", "leadershipReporting": true, "prepared": false },
  "allocations": [ { "id": "yourday-2027_<uid>_1", "uid": "<uid>", "status": "reserved|redeemed|expired|released|revoked",
      "reservedAt": "ISO", "expiresAt": "ISO", "redeemedAt": "ISO|null", "propertyId": "p_…|null" } ],
  "sponsorship": { "limit": 1, "used": 0, "reservedActive": 1, "valuePerCampaign": { "amount": 199, "currency": "AUD" }, "payable": { "amount": 0, "currency": "AUD" } },
  "campaigns": [ { "propertyId": "p_…", "address": "12 Example St, Suburb", "country": "AU", "currency": "AUD",
      "status": "live|hidden|archived|sold", "createdAt": "ISO", "thumbnail": "url|null", "campaignUrl": "/find-property?propertyId=…",
      "metrics": { "views": 120, "priceOpinions": 9, "registrations": 2 } } ],
  "synthetic": false }
```
`POST /api/events/yourday-2027/apply` body:
`{ country: 'AU'|'NZ', officeName, officeCity, mobile, acceptTerms: true, termsVersion }`.
Returns `{ participant }`. Error responses are `{ error, reason }`. There is no leaderboard opt-in: appearing in
leadership reporting is part of the participation terms (`termsVersion` `yourday-2027-draft-2`), disclosed next to the
acceptance box. Earlier records keep their earlier choice (see Leadership below).

`participant.leadershipReporting` is true when the agent can be named in leadership reporting (terms version listed in
`namedReportingTermsVersions`, or an earlier explicit opt-in). `prepared` is true for roster-prepared participation.

### Prepared onboarding (roster) and the branded auth journey

- `POST /api/events/yourday-2027/invitation` (no auth) takes `{ token }` and returns
  `{ firstName, officeName, country, needsPassword, existingAccount, emailHint, hasPhoto, activated, status }`. Opening
  a link changes nothing. With `{ token, intent: 'password' }` it returns `{ oobCode }` (a fresh Firebase password
  code, prepared accounts only) or `{ alreadyActive: true }`. Errors are generic `{ error, reason }` (`invalid-link`,
  `expired`, `not-participating`).
- `POST /api/events/yourday-2027/activate` (auth) takes `{ acceptTerms: true, termsVersion, token? }` and returns
  `{ participant, activated, allocation|null }`. It is authorised by the signed-in account's own `invited`
  participation; it reserves a place (or waitlists) through the ordinary ledger.
- `POST /api/events/yourday-2027/password-recovery` (no auth) takes `{ email, returnTo? }` and always returns
  `{ ok: true }`. The work runs after the response, throttled per client and per email; the email links to
  `/yourday/reset-password` (on staging it is recorded in the outbox, never sent).
- Pages: `/yourday/sign-in`, `/yourday/forgot-password`, `/yourday/reset-password`, `/yourday/activate`. Return
  destinations are limited to `/yourday…` and `/dashboard/yourday…` (`safeYourDayReturnTo`). Signing out of the Your
  Day workspace or leadership dashboard goes to `/yourday`; the standard dashboard is unchanged.

`POST /api/events/yourday-2027/reserve`. Returns `{ allocation }`, or an error `{ error, reason }`:
409 `cap-reached` | `limit-reached` | `event-closed`; 403 `not-approved`; 503 `busy` (a momentary burst: try again).
Clients should go by `reason`, not the status code.

Waitlist: an approved agent who finds no free place is `waitlisted`. Freed places (expired or released reservations)
are offered by the hourly maintenance job, or the console's `sweep`, to waitlisted agents in application order: the
agent is approved and given the reservation in one transaction, so the place simply appears in their workspace.

`POST /api/events/yourday-2027/campaigns` body: `{ requestId, allocationId, input, acceptTerms: true, agentId?, pendingPhotos? }`. `input` is the same property fields the Add Campaign wizard sends. Returns `{ propertyId, duplicate }`.

## Leadership (event scope)

`GET /api/events/yourday-2027/leadership?country=ALL|AU|NZ` (auth; the server-side grant decides which countries this account may see)
```json
{ "event": { "id": "yourday-2027", "name": "Harcourts Your Day 2027" },
  "scope": { "allowed": ["AU","NZ"], "selected": "ALL", "canCombine": true },
  "generatedAt": "ISO", "timezone": "Australia/Sydney", "synthetic": true,
  "thresholds": { "minGroup": 3, "minPriceCampaigns": 5, "minOpinionsPerCampaign": 3 },
  "overview": { "participatingAgents": 74, "participatingOffices": 31, "campaignsCreated": 88, "activeCampaigns": 81,
      "sponsorship": { "cap": 100, "redeemed": 88, "reserved": 5, "remaining": 7, "valueUtilised": { "amount": 17512, "currency": "AUD" } },
      "views": 9123, "priceOpinions": 812, "registrations": 143,
      "engagementRate": 0.089, "registrationRate": 0.016 },
  "weekly": [ { "weekStart": "2027-02-08", "campaigns": 12, "views": 800, "priceOpinions": 60, "registrations": 11 } ],
  "activation": [ { "date": "2027-02-08", "campaigns": 3, "cumulative": 3 } ],
  "countries": [ { "country": "AU", "agents": 55, "offices": 22, "campaigns": 64, "views": 7000, "priceOpinions": 600, "registrations": 100, "engagementRate": 0.086 } ],
  "regions": [ { "country": "AU", "region": "QLD", "campaigns": 20, "views": 2100, "priceOpinions": 190, "registrations": 33, "engagementRate": 0.09 },
               { "country": "AU", "region": "Other regions (fewer than 3 campaigns each)", "suppressedGroup": true, "campaigns": 4, "views": 300, "priceOpinions": 20, "registrations": 3, "engagementRate": 0.067 } ],
  "pricing": { "method": "…plain-English methodology…",
      "byCurrency": [ { "currency": "AUD", "campaignsWithReference": 31, "campaignsUsed": 22, "opinionsUsed": 240,
          "medianGapPct": -3.4, "withinFivePctShare": 0.55,
          "distribution": [ { "bucket": "More than 10% below", "share": 0.1 }, { "bucket": "5–10% below", "share": 0.2 },
                            { "bucket": "Within 5%", "share": 0.55 }, { "bucket": "5–10% above", "share": 0.1 }, { "bucket": "More than 10% above", "share": 0.05 } ],
          "suppressed": false, "suppressedReason": null } ] },
  "topAgents": [ { "rank": 1, "name": "Example Agent", "avatarUrl": "https://…|null", "office": "Harcourts Example", "country": "AU", "campaigns": 1, "priceOpinions": 31, "views": 260, "registrations": 6 } ],
  "notes": [ "Views exclude suspected link scanners.", "…" ] }
```
`topAgents` is the "Leading Your Day Agents" leaderboard: up to 10 participating agents in the selected countries
only (an AU-only leader never sees an NZ agent), ranked by genuine price opinions, then registered buyers, then views.
An agent is listed when their accepted terms include leadership reporting (draft-2 onwards) or they opted in under
earlier terms, unless their account has `showLeaderboard: false` or the grant's `namedAgentReporting` is false.
`avatarUrl` is an https URL or a small inline image (staging), else null (the UI shows initials).
Never present, in any field: buyer identity or contact details, individual opinion amounts, vendor information, property addresses, unrelated campaigns, sign-in activity, or Premarket financials apart from sponsorship value.
Region rows with fewer than `minGroup` campaigns are merged into one `suppressedGroup` row. If that merged row would itself be fewer than `minGroup`, it is dropped and its figures appear only in the totals.

## Admin (superAdmin only)

- `GET /api/admin/events/yourday-2027` returns:
  ```
  { event (full runtime config incl. status), counters: { reserved, redeemed, remaining, cap, availableNow },
    applications: { invited, applied, approved, waitlisted, declined },
    distribution: { byCountry: [{country, agents, campaigns}], byOffice: [{office, country, agents, campaigns}] },
    value: { utilised: {amount, currency:'AUD'}, payable: {amount:0, currency:'AUD'} }, synthetic }
  ```
- `GET /api/admin/events/yourday-2027/participants?status=` returns:
  ```
  { participants: [ { uid, name, email, country, declaredOffice, officeId, status, verification, appliedAt, decidedAt, allocations: n, campaigns: n } ] }
  ```
- `POST /api/admin/events/yourday-2027/participants/{uid}` takes `{ action: 'approve'|'decline'|'waitlist'|'remove', note }`.
- `GET /api/admin/events/yourday-2027/allocations` returns:
  ```
  { allocations: [ { id, uid, agentName, status, reservedAt, expiresAt, redeemedAt, propertyId } ] }
  ```
- `POST /api/admin/events/yourday-2027/allocations` takes one of:
  - `{ action: 'reserve', uid }`
  - `{ action: 'release', allocationId }`
  - `{ action: 'reassign', allocationId, toUid }`
  - `{ action: 'extend', allocationId, hours }`
  - `{ action: 'sweep' }`: releases expired reservations, then offers free places to the waitlist. Returns `{ expired, waitlistPromoted }`.
- `GET /api/admin/events/yourday-2027/campaigns` returns:
  ```
  { campaigns: [ { propertyId, address, agentName, office, country, currency, status, createdAt, metrics:{views, priceOpinions, registrations}, billing:{ status:'excluded', sponsored:true, value:{amount:199,currency:'AUD'}, payable:{amount:0,currency:'AUD'} } } ] }
  ```
  The excluded billing record itself also shows A$199 (`pricePerListing` and totals overridden to the sponsorship
  value); it is never billed. The live platform price (`settings/invoicing`) is not read or changed.
- `POST /api/admin/events/yourday-2027/roster` takes one of:
  - `{ action: 'preview', rows }`: what an import would do; changes nothing.
  - `{ action: 'import', rows }`: returns `{ summary: { total, newAccounts, existingAgents, alreadyParticipating, errors }, results: [ { line, email, name, country, office, outcome, uid?, activationUrl?, errors? } ] }`. `outcome` is `new-account|existing-agent|already-participating|error`. Activation links are returned once and never stored.
  - `{ action: 'reissue', uid }`: a new activation link (the previous one stops working).
  `rows` are `{ firstName, lastName, email, officeName, officeCity?, country, mobile?, entitlement? }` (at most 500).
- `GET /api/admin/events/yourday-2027/audit?limit=` returns:
  ```
  { entries: [ { id, at, action, actorName, actorRole, target, detail } ] }
  ```
- `PATCH /api/admin/events/yourday-2027` takes `{ status?, sponsorship?: { availableNow?, perAgentLimit?, reservationTtlHours?, requiresApproval? }, eligibility?: { emailDomains?, autoApproveVerified?, includeOfficeIds?, excludeOfficeIds? }, notifications?: { [type]: bool } }`.
- `GET|POST /api/admin/events/yourday-2027/leadership`:
  - GET returns `{ grants: [ { uid, name, email, countries:['AU','NZ'], namedAgentReporting:true, grantedAt, status } ], invitations: [...] }`.
  - POST takes `{ action: 'invite'|'revoke', email?, uid?, countries, namedAgentReporting? }` (the leaderboard is on unless `namedAgentReporting: false`).
- `GET /api/admin/events/yourday-2027/outbox` returns:
  ```
  { emails: [ { id, at, to, subject, type, suppressed:true } ] }
  ```
  This is staging only: emails are recorded, never sent.
