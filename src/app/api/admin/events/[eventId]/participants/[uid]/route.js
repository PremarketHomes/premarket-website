import { adminDb } from '../../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../../services/events/eventRoute';
import { decideParticipant } from '../../../../../services/events/eventParticipants';
import { queueEventEmail } from '../../../../../services/events/eventEmails';

export const dynamic = 'force-dynamic';

/** POST { action: approve|decline|waitlist|remove, note } — decide an application (superAdmin). */
export const POST = eventHandler(async ({ request, eventId, params, uid }) => {
  const body = await readJson(request);
  const target = String(params.uid || '');
  const result = await decideParticipant(adminDb, { eventId, uid: target, action: body.action, note: body.note, actorUid: uid });
  if (result.to === 'approved' && result.from !== 'approved') queueEventEmail({ eventId, type: 'applicationApproved', uid: target, key: 'application' });
  if (result.allocation) queueEventEmail({ eventId, type: 'allocationConfirmed', uid: target, key: result.allocation.id, ctx: { expiresAtMs: result.allocation.expiresAtMs, country: result.allocation.country } });
  return json({ from: result.from, to: result.to, allocationId: result.allocation?.id || null });
}, { auth: 'admin' });
