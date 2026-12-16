import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json } from '../../../services/events/eventRoute';
import { loadEvent, publicEventView } from '../../../services/events/eventStore';
import { placeSummary } from '../../../services/events/eventLedger';

export const dynamic = 'force-dynamic';

/** GET — public event summary (no auth): status, countries, sponsorship terms and places remaining (≤30 s old). */
export const GET = eventHandler(async ({ eventId }) => {
  const config = await loadEvent(adminDb, eventId);
  // Until the event is at least in preview, nothing about it is public.
  if (config.status === 'draft' || config.status === 'archived') return json({ error: 'Not found' }, 404);
  const summary = await placeSummary(adminDb, eventId, config, { maxAgeMs: 30000 });
  return json({ event: publicEventView(config, summary) });
}, { auth: 'none' });
