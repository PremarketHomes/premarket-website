import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json } from '../../../services/events/eventRoute';
import { getMyEventView, getMyEventNav } from '../../../services/events/eventParticipants';

export const dynamic = 'force-dynamic';

/**
 * GET — the signed-in agent's own Your Day participation, places and campaigns (a 404 for non-participants while the
 * event is a private presentation). `?view=nav` answers only whether the Premarket dashboard shows the Your Day menu.
 */
export const GET = eventHandler(async ({ request, eventId, uid }) => {
  if (new URL(request.url).searchParams.get('view') === 'nav') return json(await getMyEventNav(adminDb, { eventId, uid }));
  return json(await getMyEventView(adminDb, { eventId, uid }));
});
