import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { listEventCampaigns } from '../../../../services/events/eventAdmin';
import { reassignEventCampaign } from '../../../../services/events/eventCampaignService';
import { EventError } from '../../../../services/events/eventStore';

export const dynamic = 'force-dynamic';

/** GET — sponsored campaigns with their figures and billing state (superAdmin). */
export const GET = eventHandler(async ({ eventId }) => json(await listEventCampaigns(adminDb, eventId)), { auth: 'admin' });

/**
 * POST { action: 'reassign', propertyId, toUid } — move a sponsored campaign to another approved participant. The
 * event-safe replacement for the generic reassign tool (which refuses event campaigns).
 */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const b = await readJson(request);
  if (b.action !== 'reassign') throw new EventError('Unknown action', 400, 'invalid');
  return json(await reassignEventCampaign(adminDb, { eventId, propertyId: String(b.propertyId || ''), toUid: String(b.toUid || ''), actorUid: uid }));
}, { auth: 'admin' });
