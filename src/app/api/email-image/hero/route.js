// GET /api/email-image/hero?src=<listing photo>&sig=<signature>
// Public (email clients and their image proxies fetch it), but it only serves photos the weekly HPH report signed.
// Returns the photo centre-cropped to 16:9 as a JPEG, cached for a year. See services/hphWeeklyHero.js.
import { isAllowedHeroSource, verifyHeroSignature, renderHeroJpeg, placeholderJpeg, MAX_SOURCE_BYTES } from '../../services/hphWeeklyHero';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const YEAR = 'public, max-age=31536000, s-maxage=31536000, immutable';
const BRIEF = 'public, max-age=300, s-maxage=300';

const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' } });
const jpeg = (body, cache, kind) => new Response(body, {
  status: 200,
  headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(body.length), 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', 'X-Hero-Image': kind },
});

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const src = params.get('src');
  const sig = params.get('sig');
  // Exactly src + sig: extra parameters would only create uncached copies.
  if ([...params.keys()].length !== 2 || !isAllowedHeroSource(src) || !verifyHeroSignature(src, sig)) return notFound();

  try {
    const res = await fetch(src, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !/^image\//i.test(type)) throw new Error(`source answered ${res.status} ${type}`);
    if (Number(res.headers.get('content-length') || 0) > MAX_SOURCE_BYTES) throw new Error('source too large');
    const input = Buffer.from(await res.arrayBuffer());
    if (input.length > MAX_SOURCE_BYTES) throw new Error('source too large');
    const { buffer } = await renderHeroJpeg(input);
    return jpeg(buffer, YEAR, 'photo');
  } catch (err) {
    console.error('[email-image/hero] could not render', { src, error: String(err?.message || err).slice(0, 200) });
    // A navy 16:9 block instead of a broken image; cached briefly so it recovers once the photo is back.
    return jpeg(await placeholderJpeg(), BRIEF, 'placeholder');
  }
}
