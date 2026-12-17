import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json } from '../../../services/events/eventRoute';
import { loadEvent, publicEventView } from '../../../services/events/eventStore';
import { placeSummary } from '../../../services/events/eventLedger';
import { nextWebinarPublic } from '../../../services/events/eventCoaching';
import { presentationAccess, PRESENTATION_COOKIE } from '../../../services/events/eventPresentation';

export const dynamic = 'force-dynamic';

/**
 * GET — public event summary (no auth): status, countries, sponsorship terms, the live place counter (≤30 s old) and
 * the next coaching session's title and time (never its join link).
 */
export const GET = eventHandler(async ({ request, eventId }) => {
  const config = await loadEvent(adminDb, eventId);
  // Nothing about the event is public until it is opened. During the private presentation ('draft', 'preview') only a
  // visitor holding a live presentation link (its cookie) gets the summary; 'archived' is gone for everyone.
  const access = await presentationAccess(adminDb, { eventId, status: config.status, cookieToken: request.cookies?.get?.(PRESENTATION_COOKIE)?.value || null });
  if (!access.allowed) return json({ error: 'Not found' }, 404);
  const summary = await placeSummary(adminDb, eventId, config, { maxAgeMs: 30000 });
  return json({ event: { ...publicEventView(config, summary), nextWebinar: nextWebinarPublic(config.coaching) } });
}, { auth: 'none' });
