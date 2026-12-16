import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json } from '../../../services/events/eventRoute';
import { loadEvent } from '../../../services/events/eventStore';
import { getLeadershipView } from '../../../services/events/eventLeadership';
import { getCachedEventCampaigns } from '../../../services/events/eventSnapshot';

export const dynamic = 'force-dynamic';

/**
 * GET ?country=ALL|AU|NZ — Harcourts leadership intelligence (aggregates only). The account's server-side event grant
 * decides which countries it may see; a request for any other country is refused.
 */
export const GET = eventHandler(async ({ request, eventId, uid }) => {
  const country = new URL(request.url).searchParams.get('country');
  const config = await loadEvent(adminDb, eventId);
  const payload = await getLeadershipView(adminDb, {
    eventId, uid, country, config,
    loadCampaigns: () => getCachedEventCampaigns(adminDb, { eventId, holds: config.opinionHolds }),
  });
  return json(payload);
});
