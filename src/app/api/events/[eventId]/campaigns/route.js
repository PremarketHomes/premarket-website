import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../services/events/eventRoute';
import { createSponsoredCampaign } from '../../../services/events/eventCampaignService';
import { queueEventEmail } from '../../../services/events/eventEmails';
import { scheduleFounderNotification } from '../../../services/founderNotificationService';

export const dynamic = 'force-dynamic';

/**
 * POST — the signed-in approved participant creates their sponsored campaign. The campaign, its excluded billing record
 * and its event attribution are created together, server-side; the selling agent is always the caller. Idempotent on
 * requestId.
 */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const body = await readJson(request);
  const result = await createSponsoredCampaign(adminDb, {
    eventId, ownerUid: uid, actorUid: uid, actorRole: 'agent',
    requestId: body.requestId, allocationId: body.allocationId || null, input: body.input,
    acceptTerms: body.acceptTerms, agentId: body.agentId ?? null, pendingPhotos: body.pendingPhotos,
  });
  if (!result.duplicate) {
    scheduleFounderNotification(result.propertyId, 'event-create'); // labels it "Sponsored: Your Day"; idempotent
    queueEventEmail({ eventId, type: 'campaignActivated', uid, key: result.propertyId, ctx: { address: body.input?.formattedAddress || body.input?.address || null } });
  }
  return json({ propertyId: result.propertyId, duplicate: result.duplicate }, result.duplicate ? 200 : 201);
});
