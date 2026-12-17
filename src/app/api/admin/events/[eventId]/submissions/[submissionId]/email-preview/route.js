import { adminDb } from '../../../../../../../firebase/adminApp';
import { eventHandler, json } from '../../../../../../services/events/eventRoute';
import { previewReadyEmail } from '../../../../../../services/events/eventSubmissions';

export const dynamic = 'force-dynamic';

/** GET — the campaign-ready email this submission will send, rendered but NOT sent (superAdmin). */
export const GET = eventHandler(async ({ eventId, params }) => json(await previewReadyEmail(adminDb, { eventId, submissionId: params.submissionId })), { auth: 'admin' });
