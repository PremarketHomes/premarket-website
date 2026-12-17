/**
 * Who may see the Your Day pages on this request (server components and routes only). No sign-in, link or cookie is
 * involved: the event's status decides (api/services/events/eventPresentation.js).
 *
 * - Events switched off (EVENTS_ENABLED unset): nobody (every page is a 404).
 * - 'preview' (the presentation): everyone; nobody can register or take part yet.
 * - 'open', then 'paused' or 'closed': everyone.
 * - 'draft', 'archived', or the check itself failing: nobody.
 *
 * `yourDayAccess` is cached per request, so the layout and the page share one check (one document read).
 */
import { cache } from 'react';
import { adminDb } from '../../firebase/adminApp';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { loadEvent } from '../../api/services/events/eventStore';
import { presentationAccess, isPublicStatus } from '../../api/services/events/eventPresentation';
import { YOURDAY } from '../../utils/events/yourday';

const NONE = Object.freeze({ allowed: false, private: true, presentation: false, status: null });

/** The access decision now (route handlers, which are outside the /yourday layout). */
export async function yourDayAccessNow() {
  if (!eventsEnabled()) return NONE;
  try {
    const config = await loadEvent(adminDb, YOURDAY.id);
    return { ...presentationAccess(config.status), status: config.status };
  } catch (e) {
    console.error('Your Day access check failed:', e?.message);
    return NONE;
  }
}

export const yourDayAccess = cache(yourDayAccessNow);

/**
 * For the signed-in Your Day dashboards (/dashboard/yourday, /dashboard/yourday/leadership): they exist only once the
 * event is public. During the presentation nobody can take part, so the pages are a 404 for everyone (the leadership
 * demonstration with synthetic data is /yourday/demo/leadership).
 */
export const yourDayDashboardsOpen = cache(async () => {
  if (!eventsEnabled()) return false;
  try {
    const config = await loadEvent(adminDb, YOURDAY.id);
    return isPublicStatus(config.status);
  } catch (e) {
    console.error('Your Day status check failed:', e?.message);
    return false;
  }
});
