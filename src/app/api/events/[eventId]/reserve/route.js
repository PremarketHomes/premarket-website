import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json } from '../../../services/events/eventRoute';
import { reserveAllocation, allocationView } from '../../../services/events/eventLedger';
import { queueEventEmail } from '../../../services/events/eventEmails';

export const dynamic = 'force-dynamic';

/** POST — an approved participant reserves their sponsored place. 409 with a reason when none can be reserved. */
export const POST = eventHandler(async ({ eventId, uid }) => {
  const a = await reserveAllocation(adminDb, { eventId, uid, actorUid: uid, actorRole: 'agent' });
  queueEventEmail({ eventId, type: 'allocationConfirmed', uid, key: a.id, ctx: { expiresAtMs: a.expiresAtMs, country: a.country } });
  return json({ allocation: allocationView(a.id, a) }, 201);
});
