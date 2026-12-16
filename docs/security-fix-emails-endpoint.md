# Security fix: `POST /api/emails` (2026-12-16)

Branch `fix/emails-endpoint-auth`. Not deployed.

## Finding

`POST /api/emails` (`src/app/api/emails/route.js`) took `{ email, name, address, visibility }` from the request and
sent either the "Your property is now live" email (default) or the "New Prospect Added" agent email (`?type=agent`)
from `no-reply@mail.premarket.homes`. The only check was "signed in", and anyone can self-register at `/join`.

- **Recipient:** any address.
- **Content:** `name` and `address` were put into the HTML without escaping (`greeting()` / `p()` do not escape),
  and the agent email also put `address` into the subject line. So a caller controlled real markup, including
  `<a href>` links, inside a Premarket-branded email. The two buttons themselves are fixed
  (`premarket.homes/dashboard` and Calendly).
- Net effect: any account could use the server to send Premarket-branded phishing to anyone.

**Callers.** No page in this repo calls the route. Josh Reilly added it on 2026-03-04 (commit `c1e865f`, "updae").
It ports the legacy Firebase `api` function's `/send-approval` and `/send-agent`
(`premarket-functions/routes/emailRoutes.js`, which had no auth at all). Josh added sign-in on 2026-03-29
(`0c45e14`). The likely caller is an old build of the Flutter app, whose code we don't have.

**Traffic.** Vercel request logs cover 2026-11-15 to 2026-12-16, which is the 32-day maximum. They show **0
requests** to `/api/emails` or `/api/emails/`, for any method or environment. As a check that the filter works, the
same query for `/api/send-report` returned 23. Among 7,104 POST requests in that window there were no Dart or Flutter
user agents. Runtime logs had no `/api/emails` entries either.

## Fix

The route now does the following:

1. It requires `propertyId` in the body. The caller must be the property's owner (`property.userId`) or a superAdmin.
   This uses the same `getPropertyReportAccess` check as `send-report`. Office admins, BSOs and team members have
   read-only access and are refused (403).
2. It sends only to the caller's **own account email**, taken from the verified ID token. `email` is optional; any
   other address gets 403. A superAdmin may send to any address.
3. Name, address and visibility come from the stored records: the owner's `firstName`, and the property's
   `formattedAddress || address` and `visibility`. The request's `name`, `address` and `visibility` are ignored.
4. It allows 20 sends per account per day. The counter is stored in the server-only `emailLog` collection, the same
   pattern `send-link` uses.
5. The two templates (`resendService.js`) now escape the name and address. Line breaks are removed from the subject
   and preview text.

**Why the vendor's email (`clientEmail`) is not an allowed recipient.** `clientEmail` is a field the owner types
freely, on the edit page or straight into Firestore. Allowing it would keep a "send to any address" path open: the
attacker owns a property, sets `clientEmail` to the victim's address, and calls the route. Neither template's wording
suits a vendor anyway ("change visibility from your dashboard", "added to your Premarket profile"). If the owner
decides vendors should get this email, add `clientEmail` as a second allowed recipient. The escaping and rate limit
then keep it to fixed wording with plain text only.

## Trade-off and risk

- **An old mobile-app build that calls without `propertyId` now gets 400** and no email is sent. One that sends
  someone else's address gets 403. The logs show no calls in the last 32 days, so we expect no visible effect.
- The "vendor adds a home to an agent's profile, so the agent gets an email" flow can't be sent by the vendor any
  more. It already couldn't work under today's Firestore rules, because a vendor can't create a property owned by
  the agent. The only web form for it, `src/app/components/FormBranded.js`, is not imported anywhere.
- **Remaining risk:** someone who self-registers with another person's email address (Firebase doesn't require
  verification) can send that person up to 20 emails a day. Those emails use fixed wording, with escaped plain text
  from a property the sender owns. That is far less than before. Removing it completely would mean checking
  `email_verified` or deleting the route.
- **Simplest option to consider:** if the owner confirms no app build still uses the route, deleting it is safer
  still.

## Tests

- `tests/unit/emails-endpoint-security.test.js` (13 tests) covers: 401, 400 without `propertyId`, 404, 403 for a
  stranger, 403 for an office admin, owner sends to their own address, owner refused for another address or
  `clientEmail`, superAdmin may send to any address, request text ignored, `?type=agent`, 429 after 20 sends, and
  template escaping.
- The `/api/emails` cases in `tests/unit/email-routes.test.js` now use the new request shape.

## Deploy and rollback

This is an app-only change, with no rules or data changes. To roll back, redeploy the previous production deployment.
