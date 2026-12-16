import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json } from '../../../../services/events/eventRoute';
import { listAudit } from '../../../../services/events/eventAdmin';

export const dynamic = 'force-dynamic';

/** GET ?limit= — the event's audit trail, newest first (superAdmin). */
export const GET = eventHandler(async ({ request, eventId }) => {
  const limit = Number(new URL(request.url).searchParams.get('limit')) || 200;
  return json(await listAudit(adminDb, eventId, { limit }));
}, { auth: 'admin' });
