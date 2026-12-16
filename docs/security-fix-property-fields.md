# Security fix: campaign (`properties`) field protection in `firestore.rules` (2026-12-16)

Branch `fix/property-field-hardening`. The rules are **not deployed**. Production is still on ruleset
`443434ef-1e05-4648-be51-76a4cfd2489a`.

## Finding

The current rules check only two things:

- **Create:** `request.resource.data.userId == request.auth.uid`.
- **Update:** the *existing* `userId == request.auth.uid`.

There is no field check. Any account can create a campaign, because self-registration is open. Once it owns one, its
own browser (or a script using the public web config) can write anything to it:

| Field | Why it matters |
|---|---|
| `userId` | Moves the campaign to another account. Only `/api/admin/reassign-properties` should do this. |
| `createdAt` (create or update) | **Billing bypass.** A campaign is charged only if `createdAt >= billingActivatedAt` (`billingService.isPropertyBillable`). A back-dated, missing, or later-deleted `createdAt` means `record-charge` and the reconciliation sweep both return `not-billable`: a free campaign. |
| `stats.*` | View counters (`/api/property-visit`). These feed agent reports, leaderboards and the weekly report. |
| `managedByUid` | Gives a BSO in the agent's office "manager" report access (`getPropertyReportAccess`). |
| `managedCreation`, `createdByUid`, `createdByRole`, `termsAcceptedBy` | Managed-campaign attribution and the terms-acceptance record. |
| `testCampaign` (+`By`/`ApprovedBy`) | `testCampaign: true` skips founder notifications (`founderNotificationService`). Billing uses the server-only charge record, not this field. |
| `ownership` | Reassignment record. Its `seq` is used to avoid sending the reassignment email twice. |
| `campaignLinkSeq`, `campaignLinkResentAtMs` | Stop the campaign-link resend going out twice, and enforce its cooldown. |

There are no `charge*`, billing, `event*` or `sponsor*` fields on campaign documents today. Charges live in
`propertyCharges`, and the Your Day event attribution lives in its own collection. The names the server uses for
those concepts are reserved anyway (see the rule below).

## Every legitimate client write to `properties` (this repo)

| Writer | Operation | Fields |
|---|---|---|
| `dashboard/add/page.js` (Add Campaign, no promo) | `addDoc` | address, formattedAddress, unit/street/suburb/state/postcode, addressSource, googlePlaceId, locationSource, bathrooms, bedrooms, carSpaces, **createdAt: serverTimestamp()**, description, imageUrls, heroFocalPoint, imageUploadProgress, features, location, offPlan, priceHistory, price, toPrice, showPriceRange, squareFootage, title, active, visibility, acceptingOffers, campaignId, isEager, clientName/Email/Phone (null), propertyType, listingStatus, showSuburbOnly, wantsPremiumListing, agent, vendorUploaded, agentManaged, userId, agentId/Name/Avatar, **stats: { views: 0 }**, termsAcceptedAt: serverTimestamp() |
| `dashboard/page.js` | `updateDoc` | visibility; archived+visibility; unarchive (archived, active, visibility, deleteField of archivedReason/soldPrice/soldAt/archivedAt/preSoldVisibility); hidden |
| `dashboard/property/[id]/page.js` | `updateDoc` / `deleteDoc` | visibility; archived (± visibility); mark sold (soldPrice, soldAt, archived, active, visibility, archivedAt, archivedReason, preSoldVisibility); restore (same deleteFields as unarchive); delete |
| `dashboard/property/[id]/sold/page.js` | `updateDoc` | soldPrice, soldAt, soldNotes, archived, active, archivedAt, archivedReason |
| `dashboard/edit/[id]/page.js` (owner) | `updateDoc` | bathrooms, bedrooms, carSpaces, description, imageUrls, heroFocalPoint, features, price, squareFootage, title, propertyType, listingStatus, showSuburbOnly, clientName/Email/Phone, agentId/Name/Avatar, updatedAt, videoUrl, imageUploadProgress. A changed address goes through `/api/properties/{id}/address` on the server. |
| `dashboard/agents/page.js` | `writeBatch.update` | agentId: null |
| `utils/mediaUploadManager.js` | `updateDoc` | imageUrls (arrayUnion), `imageUploadProgress.{uploaded,total,inProgress,interrupted}`, videoUrl |
| `components/Form.js`, `components/FormBranded.js` | `addDoc` + `updateDoc` | **Not imported anywhere (dead code).** Both re-stamp `createdAt: serverTimestamp()` on update, which the new rule refuses. |

Promo, managed (BSO / office admin), event, AgentBox/Rex and admin writes all go through the Admin SDK, which these
rules don't apply to. None of the client writers above touches `userId` after create, `createdAt` after create,
`stats` after create, or any server-owned field.

**The mobile (Flutter) app is unknown.** Its code isn't available. Any build that writes `properties` directly is
affected (see "Residual risk" below).

## The rule change

- **Create** now also requires:
  - `createdAt == request.time`, which means the client must use `serverTimestamp()`.
  - None of `propertyServerOwnedKeys()`.
  - `stats` either absent or exactly `{ views: 0 }`. This is what the wizard writes.
- **Update** now also refuses any change, addition or removal of `userId`, `createdAt`, `stats` or
  `propertyServerOwnedKeys()`. It does this with `diff(resource.data).affectedKeys()`. Unchanged keys are not
  "affected", so a merge write that repeats the same `userId` still works. Editing a managed campaign that already
  holds these fields also still works.
- Read and delete are unchanged.

`propertyServerOwnedKeys()` contains:

- managedByUid, managedCreation, createdByUid, createdByRole, termsAcceptedBy
- testCampaign, testCampaignBy, testCampaignApprovedBy
- ownership, campaignLinkSeq, campaignLinkResentAtMs
- Reserved names: chargeId, chargeStatus, charged, promoCode, promoRedemptionId, billingEntityKey, eventId, sponsored,
  sponsorship, sponsorshipValue

**Why a denylist and not an allowlist.** Clients write about 50 distinct fields here, and the mobile app may write
more. An allowlist that missed a single field would break a live flow for every agent. The denylist covers exactly
the fields that matter. Its weakness is that rules can't match a prefix: any **new** server-owned field must be added
to the list or kept off the campaign document. The rules file says so.

## Tests

The rules tests run with the emulator:

```
JAVA_HOME=… firebase emulators:exec --only firestore,storage --project demo-premarket-rules 'npx vitest run tests/rules/'
```

- `tests/rules/property-field-hardening.test.js` is new. It replays each web writer's exact payload against a seeded
  managed, viewed campaign, and checks each of these is blocked:
  - createdAt missing, past, client clock, future, string or null
  - foreign userId
  - stats other than `{ views: 0 }`
  - every server-owned key on create, and on update (add, change or remove)
  - userId change or removal
  - createdAt back-date, re-stamp or removal
  - full overwrite that drops createdAt or stats
  - stats edits
  - a protected change hidden inside a normal edit
- `properties.test.js` and `offers.test.js` now create campaigns with `createdAt: serverTimestamp()`, like the app.
- Whole rules suite: 14 files, 785 tests passing.

## Residual risk

- **The mobile app.** If any build creates campaigns with a client `DateTime` (or no `createdAt`), or rewrites
  `createdAt`, `stats` or `userId` on update, those writes will now fail. Before deploying, check the app source or
  the shape of recently created production campaigns (read-only). The web app is unaffected. A fallback is to accept
  `createdAt` within a few minutes of `request.time`, which still blocks meaningful back-dating.
- **Still owner-writable, by design:** address and location fields, price, details, `clientEmail`/`clientName`/
  `clientPhone`, `visibility`/`active`/`archived`/`hidden`, `soldAt`, and `termsAcceptedAt`. These are legitimate
  owner edits. Note that the address-correction route audits changes, but a direct client write to the address still
  bypasses that audit. Tightening that is a separate change.
- **Delete is unchanged.** An owner can still delete a campaign. Its charge record is server-only and stays.
- **Existing data isn't checked.** A campaign created before this fix with a back-dated `createdAt`, or edited
  counters, stays as it is. Auditing that would be a separate read-only job.

## Deployment order and rollback

1. No app change is needed. All web writers already comply. Deploy the rules alone:
   `firebase deploy --only firestore:rules` from this branch, after it is merged.
2. Afterwards, watch for `permission-denied` on campaign create or edit, from the web and from any mobile use.
3. **Rollback:** re-release the previous ruleset, `443434ef-1e05-4648-be51-76a4cfd2489a`, which is live today.
   **Do not** restore `4c3d9c84`: it predates the private-campaign exposure fix. Alternatively, fix forward by
   adjusting the rule.
