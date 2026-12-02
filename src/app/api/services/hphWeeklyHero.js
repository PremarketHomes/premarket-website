// HPH weekly report: the 16:9 hero photo for each featured case study.
//
// Each listing's primary photo lives on the Bunny CDN as an ~800x533 (3:2) JPEG, and that CDN does not resize or crop.
// Email clients can't crop reliably (object-fit and background images fail in Gmail and Outlook), so the email points
// at GET /api/email-image/hero, which centre-crops the photo to an exact 16:9 JPEG with sharp (already used in
// production) and is cached by Vercel's CDN for a year. The URL is signed, so the route only ever serves photos the
// report itself chose and can't be used as an open image proxy.
//
// While the report is built, every photo is checked (and the hero warmed into the cache). If the cropped hero isn't
// available, the email falls back to the original listing photo; if no photo can be fetched, the case study is
// shown without one. A missing photo never breaks the email.
import crypto from 'node:crypto';

export const HERO_ROUTE = '/api/email-image/hero';
export const HERO_BASE = 'https://premarket.homes';
/** Output: up to 1200x675, never upscaled. Shown at 600x338 (full card width) and scaled down on phones. */
export const HERO = { maxWidth: 1200, ratioW: 16, ratioH: 9, displayWidth: 600, displayHeight: 338 };
export const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
export const HERO_CANDIDATES = 3; // primary photo first, then the next listing photos as fallbacks

// Listing photos are uploaded to this pull zone; nothing else may be fetched through the hero route.
const SOURCE_HOSTS = new Set(['premarketvideos.b-cdn.net']);

export function isAllowedHeroSource(src) {
  if (typeof src !== 'string' || src.length > 600) return false;
  let u;
  try { u = new URL(src); } catch { return false; }
  return u.protocol === 'https:' && SOURCE_HOSTS.has(u.hostname) && !u.username && !u.password && !u.port && !u.search && !u.hash;
}

// A key derived from CRON_SECRET (present in production, never exposed) for this purpose only.
function signingKey(env = process.env) {
  const secret = env.CRON_SECRET;
  return secret ? crypto.createHmac('sha256', secret).update('hph-weekly-hero-image/v1').digest() : null;
}

export function heroSignature(src, env = process.env) {
  const key = signingKey(env);
  return key ? crypto.createHmac('sha256', key).update(src).digest('base64url').slice(0, 32) : null;
}

export function verifyHeroSignature(src, sig, env = process.env) {
  if (typeof sig !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(sig) || !isAllowedHeroSource(src)) return false;
  const expected = heroSignature(src, env);
  if (!expected) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

/** The signed, cacheable hero URL for a listing photo, or null (not an allowed source, or no signing key). */
export function heroUrl(src, { base = HERO_BASE, env = process.env } = {}) {
  if (!isAllowedHeroSource(src)) return null;
  const sig = heroSignature(src, env);
  return sig ? `${base}${HERO_ROUTE}?src=${encodeURIComponent(src)}&sig=${sig}` : null;
}

/** 16:9 size for a source of w x h: as wide as the source allows (max 1200), never upscaled. */
export function heroSize(w, h) {
  const width = Math.max(1, Math.min(HERO.maxWidth, w, Math.floor((h * HERO.ratioW) / HERO.ratioH)));
  return { width, height: Math.round((width * HERO.ratioH) / HERO.ratioW) };
}

async function loadSharp() {
  return (await import('sharp')).default;
}

/** Centre-crops an image buffer to an exact 16:9 progressive JPEG. */
export async function renderHeroJpeg(input) {
  const sharp = await loadSharp();
  const meta = await sharp(input, { failOn: 'error' }).metadata();
  const turned = (meta.orientation || 1) >= 5; // EXIF rotations that swap width and height
  const { width, height } = heroSize(turned ? meta.height : meta.width, turned ? meta.width : meta.height);
  const buffer = await sharp(input, { failOn: 'error' })
    .rotate()
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .flatten({ background: '#001f49' })
    .jpeg({ quality: 80, progressive: true, mozjpeg: true })
    .toBuffer();
  return { buffer, width, height };
}

/** Brand-navy 16:9 block, served (briefly cached) if a photo can't be fetched after the email went out. */
export async function placeholderJpeg() {
  const sharp = await loadSharp();
  return sharp({ create: { width: 640, height: 360, channels: 3, background: '#001f49' } }).jpeg({ quality: 70 }).toBuffer();
}

/** True if url answers 200 with a real image (GET, so a hero is also warmed into the CDN cache). */
export async function probeImage(url, { timeoutMs = 5000 } = {}) {
  try {
    const res = await globalThis.fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'image/jpeg,image/png,image/*' } });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !/^image\//i.test(type)) return false;
    if (res.headers.get('x-hero-image') === 'placeholder') return false; // the route's stand-in, not the photo
    const body = await res.arrayBuffer();
    return body.byteLength > 0;
  } catch {
    return false;
  }
}

/**
 * Sets f.hero on each featured case study:
 *   { src, width: 600, height: 338, kind: 'hero' }      the 16:9 crop (preferred)
 *   { src, width: 600, height: null, kind: 'original' } the listing photo as uploaded
 *   null                                                  no photo could be fetched: the case study shows without one
 * Case studies are checked in parallel; each check gives up after 5 s, so the worst case stays well inside the
 * scheduled run's time limit.
 */
export async function resolveHeroImages(featured, { probe = probeImage, base = HERO_BASE, env = process.env } = {}) {
  await Promise.all((featured || []).map(async (f) => {
    f.hero = null;
    const sources = [...new Set([...(f.imageUrls || []), f.imageUrl].filter(Boolean))].slice(0, HERO_CANDIDATES);
    for (const src of sources) {
      const hero = heroUrl(src, { base, env });
      if (hero && await probe(hero)) { f.hero = { src: hero, width: HERO.displayWidth, height: HERO.displayHeight, kind: 'hero' }; return; }
      if (await probe(src)) { f.hero = { src, width: HERO.displayWidth, height: null, kind: 'original' }; return; }
    }
  }));
  return featured;
}
