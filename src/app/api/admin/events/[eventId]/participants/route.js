import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json } from '../../../../services/events/eventRoute';
import { listParticipants } from '../../../../services/events/eventAdmin';
import { PARTICIPANT_STATUSES } from '../../../../services/events/eventStore';

export const dynamic = 'force-dynamic';

/** GET ?status= — applications and participants (superAdmin). */
export const GET = eventHandler(async ({ request, eventId }) => {
  const s = new URL(request.url).searchParams.get('status');
  return json(await listParticipants(adminDb, eventId, { status: PARTICIPANT_STATUSES.includes(s) ? s : null }));
}, { auth: 'admin' });
