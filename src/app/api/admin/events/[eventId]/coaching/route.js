import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { loadEvent } from '../../../../services/events/eventStore';
import { coachingAdminView, updateCoaching } from '../../../../services/events/eventCoaching';

export const dynamic = 'force-dynamic';

/** GET — the coaching schedule and resources, with every link (superAdmin). */
export const GET = eventHandler(async ({ eventId }) => json(coachingAdminView((await loadEvent(adminDb, eventId)).coaching)), { auth: 'admin' });

/** POST { action: 'upsert', webinar } | { action: 'delete', id } | { action: 'resources', resources } (audited). */
export const POST = eventHandler(async ({ request, eventId, uid }) => json(await updateCoaching(adminDb, { eventId, body: await readJson(request), actorUid: uid })), { auth: 'admin' });
