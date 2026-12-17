import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { EventError } from '../../../../services/events/eventStore';
import { getAlertSettings, saveAlertSettings } from '../../../../services/events/eventFounderAlerts';

export const dynamic = 'force-dynamic';

/** GET — the founder alert switch, its recipients and the super admins who can be chosen (superAdmin). */
export const GET = eventHandler(async ({ eventId }) => json(await getAlertSettings(adminDb, eventId)), { auth: 'admin' });

/**
 * POST { action: 'save', enabled, recipientUids } (superAdmin). Recipients must be super admins. Nothing is sent while
 * the event is a private presentation, whatever the switch says.
 */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const b = await readJson(request);
  if (b.action !== 'save') throw new EventError('Unknown action', 400, 'invalid');
  return json(await saveAlertSettings(adminDb, { eventId, enabled: b.enabled === true, recipientUids: b.recipientUids, actorUid: uid }));
}, { auth: 'admin' });
