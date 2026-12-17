import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../services/events/eventRoute';
import { getAdminOverview, updateEventSettings } from '../../../services/events/eventAdmin';
import { loadEvent } from '../../../services/events/eventStore';
import { isPublicStatus } from '../../../services/events/eventPresentation';
import { queueFounderAlert, sendFounderAlert } from '../../../services/events/eventFounderAlerts';

export const dynamic = 'force-dynamic';

/** GET — event console overview (superAdmin). */
export const GET = eventHandler(async ({ eventId }) => json(await getAdminOverview(adminDb, eventId)), { auth: 'admin' });

/**
 * PATCH — change event settings (status, sponsorship rules, eligibility, notifications). The 100 cap never changes.
 * Leaving the private presentation for a public status needs { confirmPublicLaunch: true } (the official launch).
 */
export const PATCH = eventHandler(async ({ request, eventId, uid }) => {
  const patch = await readJson(request);
  const before = patch.status !== undefined ? (await loadEvent(adminDb, eventId)).status : null;
  const event = await updateEventSettings(adminDb, { eventId, patch, actorUid: uid });
  if (before && !isPublicStatus(before) && isPublicStatus(event.status)) {
    // Founder alert (only if switched on): the event is now public.
    queueFounderAlert(() => sendFounderAlert(adminDb, { eventId, kind: 'activated', key: `${event.status}_${Date.now()}`, data: { status: event.status } }));
  }
  return json({ event });
}, { auth: 'admin' });
