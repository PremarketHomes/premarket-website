/**
 * Who may see the Your Day pages on this request (server components and routes only).
 *
 * - Events switched off (EVENTS_ENABLED unset): nobody (every page is a 404).
 * - Event private ('draft' or 'preview', the presentation phase before Harcourts approval): only visitors holding a live
 *   personal presentation link (the httpOnly cookie set by /yourday/access/{token}).
 * - Event public ('open', then 'paused' or 'closed'): everyone.
 * - 'archived', or the check itself failing: nobody.
 *
 * `yourDayAccess` is cached per request, so the layout and the page share one check (one or two document reads).
 * Route handlers use `accessForCookie` with the request's cookie.
 */
import { cache } from 'react';
import { cookies } from 'next/headers';
import { adminDb } from '../../firebase/adminApp';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { loadEvent } from '../../api/services/events/eventStore';
import { presentationAccess, isPublicStatus, PRESENTATION_COOKIE } from '../../api/services/events/eventPresentation';
import { YOURDAY } from '../../utils/events/yourday';

const NONE = Object.freeze({ allowed: false, private: true, presentation: false, status: null });

export async function accessForCookie(cookieToken) {
  if (!eventsEnabled()) return NONE;
  try {
    const config = await loadEvent(adminDb, YOURDAY.id);
    const access = await presentationAccess(adminDb, { eventId: YOURDAY.id, status: config.status, cookieToken: cookieToken || null });
    return { ...access, status: config.status };
  } catch (e) {
    console.error('Your Day access check failed:', e?.message);
    return NONE;
  }
}

export const yourDayAccess = cache(async () => {
  if (!eventsEnabled()) return NONE;
  let token = null;
  try { token = (await cookies()).get(PRESENTATION_COOKIE)?.value || null; } catch { token = null; }
  return accessForCookie(token);
});

/**
 * For the signed-in Your Day dashboards (/dashboard/yourday, /dashboard/yourday/leadership): they exist only once the
 * event is public. While it is a private presentation nobody can take part, so the pages are a 404 for everyone (the
 * leadership demonstration with synthetic data is /yourday/demo/leadership).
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
