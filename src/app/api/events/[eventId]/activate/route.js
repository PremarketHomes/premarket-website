import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../services/events/eventRoute';
import { activateParticipation } from '../../../services/events/eventInvitations';
import { queueEventEmail } from '../../../services/events/eventEmails';

export const dynamic = 'force-dynamic';

/**
 * POST { acceptTerms: true, termsVersion, token? } — the signed-in agent activates the Your Day participation Premarket
 * prepared for them (roster import): accepts the terms, and a place is reserved (or they join the waitlist). Authorised
 * by the signed-in account's own participation record; the optional activation token only marks the link as used.
 */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const b = await readJson(request);
  const result = await activateParticipation(adminDb, {
    eventId, uid, token: typeof b.token === 'string' ? b.token : null, acceptTerms: b.acceptTerms === true, termsVersion: b.termsVersion,
  });
  if (result.activated && result.allocation) {
    queueEventEmail({ eventId, type: 'allocationConfirmed', uid, key: result.allocation.id, ctx: { expiresAtMs: result.allocation.expiresAtMs, country: result.participant.country } });
  }
  return json({ participant: result.participant, activated: result.activated, allocation: result.allocation || null });
});
