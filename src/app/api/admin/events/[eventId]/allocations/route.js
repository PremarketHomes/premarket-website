import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { listAllocations } from '../../../../services/events/eventAdmin';
import { reserveAllocation, releaseAllocation, reassignAllocation, extendAllocation, sweepExpired } from '../../../../services/events/eventLedger';
import { EventError } from '../../../../services/events/eventStore';

export const dynamic = 'force-dynamic';

/** GET — every sponsored place and its state (superAdmin). */
export const GET = eventHandler(async ({ eventId }) => json(await listAllocations(adminDb, eventId)), { auth: 'admin' });

/** POST { action: reserve|release|reassign|extend|sweep, ... } — manage places (superAdmin). */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const b = await readJson(request);
  switch (b.action) {
    case 'reserve': return json({ allocation: await reserveAllocation(adminDb, { eventId, uid: String(b.uid || ''), actorUid: uid, actorRole: 'superAdmin' }) }, 201);
    case 'release': return json(await releaseAllocation(adminDb, { eventId, allocationId: String(b.allocationId || ''), actorUid: uid, actorRole: 'superAdmin', reason: 'released' }));
    case 'reassign': return json(await reassignAllocation(adminDb, { eventId, allocationId: String(b.allocationId || ''), toUid: String(b.toUid || ''), actorUid: uid }));
    case 'extend': return json(await extendAllocation(adminDb, { eventId, allocationId: String(b.allocationId || ''), hours: b.hours, actorUid: uid }));
    case 'sweep': return json(await sweepExpired(adminDb, eventId));
    default: throw new EventError('Unknown action', 400, 'invalid');
  }
}, { auth: 'admin' });
