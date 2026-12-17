import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../services/events/eventRoute';
import { applyToEvent } from '../../../services/events/eventParticipants';
import { queueEventEmail } from '../../../services/events/eventEmails';
import { queueFounderAlert, sendFounderAlert } from '../../../services/events/eventFounderAlerts';

export const dynamic = 'force-dynamic';

/** POST — apply to take part. Idempotent: applying again returns the existing application. */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const body = await readJson(request);
  const result = await applyToEvent(adminDb, { eventId, uid, input: body });
  if (result.created) {
    queueEventEmail({ eventId, type: result.autoApproved ? 'applicationApproved' : 'applicationReceived', uid, key: 'application' });
    // Founder alert (off unless switched on, never while the event is private).
    queueFounderAlert(async () => {
      const u = await adminDb.collection('users').doc(uid).get();
      const name = u.exists ? `${u.data().firstName || ''} ${u.data().lastName || ''}`.trim() : '';
      await sendFounderAlert(adminDb, { eventId, kind: 'application', key: uid, data: { agentName: name || null, officeName: result.participant?.declaredOffice?.name || null, autoApproved: result.autoApproved === true } });
    });
    if (result.allocation) queueEventEmail({ eventId, type: 'allocationConfirmed', uid, key: result.allocation.id, ctx: { expiresAtMs: result.allocation.expiresAtMs, country: result.participant.country } });
  }
  return json({ participant: result.participant, created: result.created, autoApproved: result.autoApproved }, result.created ? 201 : 200);
});
