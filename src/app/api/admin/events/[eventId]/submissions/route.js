import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { createSubmission, runImport, listAdminSubmissions, getAdminSubmission } from '../../../../services/events/eventSubmissions';
import { EventError } from '../../../../services/events/eventStore';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const STATUS = /^[a-z_]{3,20}$/;

/** GET ?status=&country= — the import / review queue with counts and review-time measures (superAdmin). */
export const GET = eventHandler(async ({ request, eventId }) => {
  const q = new URL(request.url).searchParams;
  const status = STATUS.test(q.get('status') || '') ? q.get('status') : null;
  const country = ['AU', 'NZ'].includes(q.get('country')) ? q.get('country') : null;
  return json(await listAdminSubmissions(adminDb, { eventId, status, country }));
}, { auth: 'admin' });

/** POST { uid, url, note? } — submit a property on an approved agent's behalf (e.g. a link they emailed in). */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const b = await readJson(request);
  if (typeof b.uid !== 'string' || !b.uid || b.uid.length > 128 || b.uid.includes('/')) throw new EventError('Choose the agent.', 400, 'invalid');
  const res = await createSubmission(adminDb, { eventId, uid: b.uid, url: b.url, note: b.note, submittedBy: { uid, role: 'superAdmin' } });
  if (res.created && !res.duplicate) {
    try { await runImport(adminDb, { eventId, submissionId: res.id, actorUid: uid }); } catch (e) { console.error('submission import failed to start', res.id, e?.message); }
  }
  return json({ submission: await getAdminSubmission(adminDb, { eventId, submissionId: res.id }), existing: res.existing === true }, res.created ? 201 : 200);
}, { auth: 'admin' });
