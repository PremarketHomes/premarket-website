import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json } from '../../../services/events/eventRoute';
import { getMyEventView } from '../../../services/events/eventParticipants';

export const dynamic = 'force-dynamic';

/** GET — the signed-in agent's own Your Day participation, places and campaigns. */
export const GET = eventHandler(async ({ eventId, uid }) => json(await getMyEventView(adminDb, { eventId, uid })));
