import { NextResponse } from 'next/server';
import { adminDb } from '../../../firebase/adminApp';
import { eventsEnabled } from '../../../api/services/environmentGuard';
import {
  findPresentationLink, recordPresentationOpen, cookieMaxAgeSeconds, PRESENTATION_COOKIE, linksWork, isPublicStatus,
} from '../../../api/services/events/eventPresentation';
import { loadEvent } from '../../../api/services/events/eventStore';
import { YOURDAY } from '../../../utils/events/yourday';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  // The token is in this URL: never pass it on as a referrer.
  'Referrer-Policy': 'no-referrer',
};

// Deliberately plain: it names no partner and confirms nothing about the link.
const INVALID_HTML = `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Link not available</title></head>
<body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f5f7fa;color:#0f172a;margin:0">
<main style="max-width:32rem;margin:15vh auto;padding:2rem;background:#fff;border:1px solid #e2e8f0;border-radius:1rem">
<h1 style="font-size:1.4rem;margin:0 0 .75rem">This link isn’t available</h1>
<p style="line-height:1.6;color:#475569;margin:0">The presentation link may have expired or been withdrawn. Please contact the Premarket team for a new one.</p>
</main></body></html>`;

/**
 * GET /yourday/access/{token}: a personal presentation link (created in the event console's Presentation tab). A live
 * link sets an httpOnly cookie for the presentation pages and redirects to the overview; anything else gets a plain
 * "not available" page. Nothing is revealed about whether a link ever existed.
 */
export async function GET(request, { params }) {
  if (!eventsEnabled()) return new Response('Not Found', { status: 404, headers: HEADERS });
  const { token } = await params;
  let link = null;
  try {
    // While the event is hidden ('draft') or archived, no link opens anything (and none is recorded as opened).
    const { status } = await loadEvent(adminDb, YOURDAY.id);
    if (linksWork(status) || isPublicStatus(status)) link = await findPresentationLink(adminDb, YOURDAY.id, token);
  } catch (e) {
    console.error('presentation link check failed:', e?.message);
  }
  if (!link) return new Response(INVALID_HTML, { status: 404, headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' } });

  await recordPresentationOpen(link.ref);
  const res = NextResponse.redirect(new URL(`/${YOURDAY.slug}`, request.url), 303);
  for (const [k, v] of Object.entries(HEADERS)) res.headers.set(k, v);
  res.cookies.set(PRESENTATION_COOKIE, token, {
    httpOnly: true,
    secure: new URL(request.url).protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    maxAge: cookieMaxAgeSeconds(link.data),
  });
  return res;
}
