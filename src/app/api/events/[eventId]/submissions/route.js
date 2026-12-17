import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../services/events/eventRoute';
import {
  createSubmission, runImport, listAgentSubmissions, agentSubmissionView, getAdminSubmission,
} from '../../../services/events/eventSubmissions';
import { alertNewSubmission } from '../../../services/events/eventFounderAlerts';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** GET — the signed-in agent's own property submissions (newest first). */
export const GET = eventHandler(async ({ eventId, uid }) => json({ submissions: await listAgentSubmissions(adminDb, { eventId, uid }) }));

/**
 * POST { url, note?, confirmAuthorised: true } — submit a property by the link to its online listing. The agent is
 * always the caller. Idempotent per agent + listing. The import runs straight away (automatic only for authorised
 * sources); nothing is published until Premarket has reviewed it.
 */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const body = await readJson(request);
  const res = await createSubmission(adminDb, {
    eventId, uid, url: body.url, note: body.note, confirmAuthorised: body.confirmAuthorised === true,
    submittedBy: { uid, role: 'agent' },
  });
  if (res.created && !res.duplicate) {
    try { await runImport(adminDb, { eventId, submissionId: res.id }); } catch (e) { console.error('submission import failed to start', res.id, e?.message); }
    // Founder alert (off unless switched on, never while the event is private), with the import's outcome.
    alertNewSubmission(adminDb, { eventId, submissionId: res.id, getView: () => getAdminSubmission(adminDb, { eventId, submissionId: res.id }) });
  }
  const list = await listAgentSubmissions(adminDb, { eventId, uid });
  const submission = list.find((s) => s.id === res.id) || agentSubmissionView(res.id, res.submission);
  return json({ submission, ...(res.existing ? { existing: true } : {}) }, res.created ? 201 : 200);
});
