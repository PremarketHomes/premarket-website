import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../services/events/eventRoute';
import { getAdminOverview, updateEventSettings } from '../../../services/events/eventAdmin';

export const dynamic = 'force-dynamic';

/** GET — event console overview (superAdmin). */
export const GET = eventHandler(async ({ eventId }) => json(await getAdminOverview(adminDb, eventId)), { auth: 'admin' });

/** PATCH — change event settings (status, sponsorship rules, eligibility, notifications). The 100 cap never changes. */
export const PATCH = eventHandler(async ({ request, eventId, uid }) => {
  const patch = await readJson(request);
  const event = await updateEventSettings(adminDb, { eventId, patch, actorUid: uid });
  return json({ event });
}, { auth: 'admin' });
