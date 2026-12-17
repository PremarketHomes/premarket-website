import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json } from '../../../services/events/eventRoute';
import { loadEvent, publicEventView } from '../../../services/events/eventStore';
import { placeSummary } from '../../../services/events/eventLedger';
import { nextWebinarPublic } from '../../../services/events/eventCoaching';
import { presentationAccess } from '../../../services/events/eventPresentation';

export const dynamic = 'force-dynamic';

/**
 * GET — public event summary (no auth): status, countries, sponsorship terms, the live place counter (≤30 s old) and
 * the next coaching session's title and time (never its join link).
 */
export const GET = eventHandler(async ({ eventId }) => {
  const config = await loadEvent(adminDb, eventId);
  // As the pages: visible during the presentation ('preview') and once public; 'draft' and 'archived' are a 404.
  if (!presentationAccess(config.status).allowed) return json({ error: 'Not found' }, 404);
  const summary = await placeSummary(adminDb, eventId, config, { maxAgeMs: 30000 });
  return json({ event: { ...publicEventView(config, summary), nextWebinar: nextWebinarPublic(config.coaching) } });
}, { auth: 'none' });
