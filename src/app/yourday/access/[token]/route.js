import { NextResponse } from 'next/server';
import { eventsEnabled } from '../../../api/services/environmentGuard';
import { PRESENTATION_COOKIE } from '../../../api/services/events/eventPresentation';
import { yourDayAccessNow } from '../../_lib/access';
import { YOURDAY } from '../../../utils/events/yourday';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' };

/**
 * GET /yourday/access/{anything}: personal presentation links were withdrawn on 17 Dec 2026 (the page is open to anyone
 * at /yourday). An old link simply goes to /yourday while the page is visible, and clears the old cookie. The value in
 * the path is never read or checked.
 */
export async function GET(request) {
  if (!eventsEnabled() || !(await yourDayAccessNow()).allowed) return new Response('Not Found', { status: 404, headers: HEADERS });
  const res = NextResponse.redirect(new URL(`/${YOURDAY.slug}`, request.url), 303);
  for (const [k, v] of Object.entries(HEADERS)) res.headers.set(k, v);
  res.cookies.set(PRESENTATION_COOKIE, '', { httpOnly: true, secure: new URL(request.url).protocol === 'https:', sameSite: 'lax', path: '/', maxAge: 0 });
  return res;
}
