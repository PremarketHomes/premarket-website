import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { agentSubmissionAction } from '../../../../services/events/eventSubmissions';

export const dynamic = 'force-dynamic';

/**
 * POST { action: 'reply', message } (only while Premarket has asked for more information) | { action: 'withdraw' }
 * (only before the campaign exists; releases a held place). Only the submitting agent's own submissions.
 */
export const POST = eventHandler(async ({ request, eventId, uid, params }) => {
  const body = await readJson(request);
  return json({ submission: await agentSubmissionAction(adminDb, { eventId, uid, submissionId: params.submissionId, body }) });
});
