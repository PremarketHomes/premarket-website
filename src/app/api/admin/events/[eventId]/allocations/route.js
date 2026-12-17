import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { listAllocations } from '../../../../services/events/eventAdmin';
import { releaseAllocation, extendAllocation, sweepExpired } from '../../../../services/events/eventLedger';
import { EventError } from '../../../../services/events/eventStore';
import { promoteWaitlistedSubmissions, reserveSubmission } from '../../../../services/events/eventSubmissions';
import { queueEventEmail } from '../../../../services/events/eventEmails';

export const dynamic = 'force-dynamic';

/** GET — every sponsored place and its state (superAdmin). */
export const GET = eventHandler(async ({ eventId }) => json(await listAllocations(adminDb, eventId)), { auth: 'admin' });

/**
 * POST { action: reserve|release|extend|sweep, ... } — manage places (superAdmin). A place always belongs to a
 * property submission: `reserve` takes { submissionId }. (Moving a submission and its place to another agent is the
 * submission's 'assign' action.)
 */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const b = await readJson(request);
  switch (b.action) {
    case 'reserve': {
      const res = await reserveSubmission(adminDb, { eventId, submissionId: String(b.submissionId || ''), actorUid: uid });
      return json({ waitlisted: res.waitlisted, allocation: res.allocation ? { id: res.allocation.id, expiresAt: new Date(res.allocation.expiresAtMs).toISOString() } : null }, res.waitlisted ? 200 : 201);
    }
    case 'release': return json(await releaseAllocation(adminDb, { eventId, allocationId: String(b.allocationId || ''), actorUid: uid, actorRole: 'superAdmin', reason: 'released' }));
    case 'extend': return json(await extendAllocation(adminDb, { eventId, allocationId: String(b.allocationId || ''), hours: b.hours, actorUid: uid }));
    // Releases lapsed reservations (their submissions go back to review), then offers free places to waitlisted
    // submissions, earliest first. A plain 'release' leaves the place free for any submission.
    case 'sweep': {
      const swept = await sweepExpired(adminDb, eventId);
      const promoted = await promoteWaitlistedSubmissions(adminDb, { eventId });
      for (const p of promoted) queueEventEmail({ eventId, type: 'allocationConfirmed', uid: p.uid, key: p.allocationId, ctx: { country: p.country, address: p.address } });
      return json({ ...swept, waitlistPromoted: promoted.length });
    }
    case 'reassign': throw new EventError('Places move with their property: use the submission’s “Assign to another agent”.', 410, 'managed');
    default: throw new EventError('Unknown action', 400, 'invalid');
  }
}, { auth: 'admin' });
