# Your Day: managed property submissions, importer, coaching (API contract, staging)

Proposed partnership concept: subject to Harcourts approval. Everything here is server-enforced; the UI only displays.

## Model

- `eventSubmissions/{submissionId}` (server-only, default-deny rules). One property submitted by (or for) one
  participating agent. Statuses and agent labels: `src/app/utils/events/submissions.js`.
- `eventSubmissionKeys/{eventId}_{sha256(listingKey)}` (server-only): the duplicate lock. Created in the same
  transaction as the submission; a second submission of the same listing becomes `duplicate` (never imported, never
  allocated).
- `sponsorshipAllocations/{eventId}_sub_{submissionId}`: at most ONE allocation per submission (deterministic id).
  A place is reserved when Premarket confirms the property eligible (`reserve`, or as part of `approve`), and redeemed
  in the same transaction that creates the campaign, its excluded billing record and its attribution.
- Registration, roster import and activation never reserve a place. No per-agent / per-office / per-country limit by
  default (`sponsorship.perAgentLimit: null`); the 100-place pool (AU + NZ combined) is the only cap. An admin may set
  an event limit (1–100) or a per-agent roster "place limit" (1–100); when one applies it is exact (counted inside the
  reservation transaction, and the agent's participant record serialises their simultaneous claims). With no limit,
  one agent's properties never queue behind each other.
- A pool-full reservation puts the submission on the waitlist (`waitlisted`); a freed place goes to the earliest
  waitlisted submission (hourly maintenance, or the console's sweep). A lapsed reservation returns its submission to
  `review`.
- `events/{eventId}.coaching = { webinars: [Webinar], resources: [{ title, url }] }` (admin-managed).

## Normalised listing (importer output, `src/app/api/services/listingImport/`)

```
{
  sourceUrl, sourceListingId, source: 'harcourts' | 'fixture' | 'other',
  country: 'AU' | 'NZ' | null,
  address: { formatted, unitNumber, streetNumber, streetName, suburb, city, state, postcode } (null parts allowed),
  location: { lat, lng } | null,
  propertyType: string | null,             // as published ("House", "Townhouse", …)
  bedrooms, bathrooms, carSpaces: number | null,
  landSize: { value, unit } | null, floorArea: { value, unit } | null,
  headline: string | null, description: string | null,      // plain text (all markup removed)
  photos: [{ url, order, kind: 'photo' }], floorPlans: [{ url, order, kind: 'floorplan' }],
  agents: [{ name, phone, email }], office: { name, phone } | null,
  price: { display: string | null, kind: 'fixed'|'range'|'auction'|'contact'|'negotiation'|'tender'|'unknown',
           amount?: number, low?: number, high?: number },   // exactly as published, never inferred
  auction: { at: ISO | null, timeZone: string | null, venue: string | null, display: string | null } | null,
  inspections: [{ start: ISO, end: ISO | null, display }],
}
importListing(url, opts) → { ok: true, adapter, listing, missing: [field], warnings: [string], durationMs }
                         | { ok: false, code, message, retryable, durationMs }
classifyListingUrl(url, env) → { ok, source, normalizedUrl, listingKey, authorised, reason? }
```

Imported text is untrusted data: stored as plain text, rendered as text, never used to decide anything (no AI).

## Agent API (signed-in, approved participant)

- `GET /api/events/{id}/me` adds:
  - `submissions: [AgentSubmission]` (newest first)
  - `campaigns[].links: { buyer, email, sms }` (absolute URLs) and `campaigns[].submissionId`
  - `sponsorship: { perAgentLimit: number|null, used, reservedActive, valuePerCampaign, payable }`
  - `coaching: { next: Webinar|null, upcoming: [Webinar], past: [Webinar], resources: [{ title, url }] }`
  - `support: { email, hours }`
- `POST /api/events/{id}/submissions` `{ url, note?, confirmAuthorised: true }` →
  `201 { submission }` | `200 { submission, existing: true }` (same agent, same listing; also their earlier
  `duplicate` record while the original is open) |
  `200 { submission }` with status `duplicate` (someone else submitted it; nothing about them is revealed) |
  `400 invalid-url | unsupported-url | confirm-required` | `403 not-approved | not-activated` | `429 too-many`.
- `POST /api/events/{id}/submissions/{sid}` `{ action: 'reply', message }` (only while `needs_info`) |
  `{ action: 'withdraw' }` (only before a campaign exists; releases a reserved place).

```
AgentSubmission = { id, url, host, submittedAt, status, agentStatus: { key, label, detail },
  address: string | null, infoRequest: { message, at } | null, reply: { message, at } | null,
  canReply, canWithdraw, campaign: { propertyId, buyerUrl, links: { buyer, email, sms } } | null }
Webinar = { id, title, description, startsAt (ISO, UTC), endsAt (ISO), timeZone (IANA, the host's),
  joinUrl (participants only; never public), resources: [{ title, url }], recordingUrl | null,
  status: 'upcoming' | 'live' | 'past' }
```

Upsert accepts `durationMinutes` (10–240) or `endsAt` (the length is worked out from it); 45 minutes if neither.
The public event view carries `nextWebinar: { title, startsAt, endsAt, timeZone, status } | null` (never a join link).

## Public API

- `GET /api/events/{id}/public` adds `event.availability: { cap, reserved, redeemed, remaining, openNow }` (AU + NZ
  combined, from the place ledger; `remaining` = cap − reserved − redeemed) and `nextWebinar`.
- `GET /api/events/{id}/qr/prop{n}[e|s]` → PNG QR code for that campaign link (self-hosted; no third-party service).

## Admin API (superAdmin)

- `GET /api/admin/events/{id}` (summary) adds `availability` (same shape as public) and
  `submissions: { total, byStatus, byCountry }`; `counters.unallocated`. Allocation rows carry `submissionId`, `country`.
- `GET /api/admin/events/{id}/submissions?status=&country=` → `{ submissions: [AdminSubmissionRow], counts, measures }`
  - `AdminSubmissionRow` = `adminRow()` in `eventSubmissions.js`: `{ id, uid, agentName, office, country, url, host,
    status, agentStatus, address, submittedAt, importStatus, missing (count), possibleDuplicates (count),
    reservedUntil, waitlistedAt, propertyId }`
  - `measures` = `{ reviewsTimed, medianReviewMs, importsFinished, importsAutomatic, medianImportMs }` (measured from
    real console use only; seeded data carries no timings)
- `POST /api/admin/events/{id}/submissions` `{ uid, url, note? }` → `{ submission: AdminSubmission }` (on behalf)
- `GET /api/admin/events/{id}/submissions/{sid}` → `{ submission: AdminSubmission }`
- `GET /api/admin/events/{id}/submissions/{sid}/email-preview` → `{ subject, html, text }` (campaign-ready email)
- `POST /api/admin/events/{id}/submissions/{sid}` `{ action, ... }` → `{ submission, ... }`:
  `import` (run / retry the import now) · `save { review }` · `request-info { message }` · `reserve` · `release` ·
  `assign { uid }` · `reject { reason }` · `mark-duplicate { of }` · `archive` · `reopen` ·
  `approve { reviewStartedAt? }` → `{ submission, campaign: { propertyId, links }, email: { outcome } }`.
  `reviewStartedAt` is an ISO string (when the reviewer opened the submission); the server records
  `reviewDurationMs` when it is under 4 hours. Approving an incomplete review → `409 review-incomplete` with
  `blockers: [string]`. A pool-full approve/reserve → `{ waitlisted: true }` and no campaign.
- `GET|POST /api/admin/events/{id}/coaching` → `{ webinars, resources }`;
  POST `{ action: 'upsert', webinar }` | `{ action: 'delete', id }` | `{ action: 'resources', resources }`
- `GET /api/admin/events/{id}/offices` → `{ offices: [{ officeKey, name, city, country, agents, activatedAgents,
  submissions, campaigns, views, priceOpinions, registrations }], totals }` (the event as one "office")

```
AdminSubmission = AgentSubmission + {
  uid, agent: { name, email, office, country }, submittedBy: { uid, role }, note, source, sourceListingId,
  authorisedSource: boolean, duplicateOf, possibleDuplicates: [{ kind, id, reason }],
  import: { status: 'pending'|'running'|'done'|'failed'|'manual', attempts, durationMs, error, adapter, fetchedAt,
            missing: [field], warnings: [string] },
  extracted: NormalisedListing | null,
  review: {
    address: {...}, country, location, propertyType, propertyTypeCode, bedrooms, bathrooms, carSpaces,
    landSize, floorArea, headline, description,
    photos: [{ url, order, include, kind, origin: 'imported'|'staging-fixture'|'uploaded' }],
    priceBasis: { amount, source (PRICE_BASIS_SOURCES), note, rulesReviewed: boolean } | null,
    opinionRange: { min, max } | null,          // derived: amount ± 25% (computePriceOpinionRange)
    auction: { at, timeZone, venue } | null, auctionConfirmed: boolean,
    contentRightsConfirmed: boolean, contentRightsNote,
  },
  allocation: { id, status, expiresAt } | null, propertyId, readyAt, reviewDurationMs | null,
  checklist: { agentEligible, address, country, photos, priceBasis, auction, contentRights },
  blockers: [string], canApprove: boolean, history: [{ at, status|action, by }]
}
```

## Pipeline on approve (one server action, idempotent, retry-safe)

1. Agent still an approved participant; property country matches the agent's participation country.
2. Review complete (`blockers` empty): address and country, ≥ 1 photo, price basis with rules reviewed, content reuse
   confirmed, auction details confirmed (or "no auction").
3. Place: the submission's own reservation, or a new one now (none free → `waitlisted`, stop).
4. Campaign created through the event's server-side creation (`createSponsoredCampaign`, deterministic property id from
   the submission id): campaign + excluded billing record (A$199 value, A$0 payable, event, allocation, campaign,
   agent, office, country) + attribution + redemption + submission `ready`, in ONE transaction.
5. Public (visible) immediately; the Your Day branding applies automatically (the campaign is in `eventCampaigns`).
6. Email + SMS links (`prop{n}e`, `prop{n}s`) and the QR code are created/derived.
7. Campaign-ready email once (type `campaignActivated`, send-once key = property id; OFF unless
   `events/{id}.notifications.campaignActivated` is true; isolated staging captures it in `stagingEmailOutbox`, never
   sends). It goes only to the address on the agent's sign-in account, never to the agent's database.
8. Audit entries for every step.

Manual photo upload in the console is not built: an import that finds no usable photos needs "Request information"
(or, once storage is configured, an upload). See production-readiness.
