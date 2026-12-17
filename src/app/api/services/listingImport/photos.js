/**
 * Listing photos → Premarket's own storage. Never hotlinked as a substitute: a campaign only ever shows photos stored by
 * Premarket (or, on isolated staging without storage, Premarket's own sample photos, clearly marked).
 *
 * persistListingPhotos downloads each photo with the same SSRF protections as the page fetch, checks it really is an
 * image (content type AND file signature: JPEG / PNG / WebP), its size and dimensions, then uploads it with the existing
 * Bunny upload (storageConfig.js: the same PUT the app's /api/upload-image route makes), in the listing's order.
 *
 * It only runs for an AUTHORISED source with storage configured. A staging deployment must use its own storage zone:
 * it refuses to upload into the live zone.
 */
import { createHash } from 'node:crypto';
import dnsDefault from 'node:dns';
import { bunnyUploadUrl, cdnUrlFor, bunnyStorageZone, DEFAULT_STORAGE_ZONE } from '../storageConfig';
import { isIsolatedStaging, stagingFlagSet, deploymentEnv } from '../environmentGuard';
import { isRefusedAddress, readCapped, USER_AGENT } from './fetchPage';
import { photoHostAllowed, isSourceAuthorised } from './sources';
import { STAGING_SAMPLE_PHOTOS } from './fixtures';

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const MIN_DIMENSION = 200;
export const MAX_DIMENSION = 12000;
const PHOTO_TIMEOUT_MS = 15_000;

/** Reads width/height from a JPEG / PNG / WebP header (no decoding). Null when unreadable. */
export function imageDimensions(buf, type) {
  try {
    if (type === 'png' && buf.length >= 24) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (type === 'webp' && buf.length >= 30) {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (chunk === 'VP8 ' && buf.length >= 30) return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (chunk === 'VP8L' && buf.length >= 25) {
        const b = buf.readUInt32LE(21);
        return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) };
      }
      return null;
    }
    if (type === 'jpeg') {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i += 1; continue; }
        const marker = buf[i + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
        const len = buf.readUInt16BE(i + 2);
        if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
    }
  } catch { /* unreadable */ }
  return null;
}

/** The image kind from the file's own signature ('jpeg' | 'png' | 'webp'), or null. */
export function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

const TYPE_FOR = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const EXT_FOR = { jpeg: 'jpg', png: 'png', webp: 'webp' };

/**
 * { ok: true, kind, contentType, width, height } or { ok: false, reason }. The declared content type must agree with
 * the file's signature; SVG, GIF, HTML or anything else is refused.
 */
export function validateImage(buf, declaredType) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return { ok: false, reason: 'empty' };
  if (buf.length > MAX_PHOTO_BYTES) return { ok: false, reason: 'too-large' };
  const kind = sniffImage(buf);
  if (!kind) return { ok: false, reason: 'not-an-image' };
  const declared = String(declaredType || '').split(';')[0].trim().toLowerCase();
  if (declared && declared !== TYPE_FOR[kind] && !(kind === 'jpeg' && declared === 'image/jpg')) return { ok: false, reason: 'type-mismatch' };
  const dim = imageDimensions(buf, kind);
  if (dim && (dim.width < MIN_DIMENSION || dim.height < MIN_DIMENSION)) return { ok: false, reason: 'too-small' };
  if (dim && (dim.width > MAX_DIMENSION || dim.height > MAX_DIMENSION)) return { ok: false, reason: 'too-big-dimensions' };
  return { ok: true, kind, contentType: TYPE_FOR[kind], width: dim?.width ?? null, height: dim?.height ?? null };
}

/** Whether this deployment can store imported photos, and why not. Staging must never write to the live zone. */
export function storageAvailable(env = process.env) {
  if (!env.BUNNY_STORAGE_ACCESS_KEY) return { ok: false, reason: 'no-storage-key' };
  const staging = stagingFlagSet(env) || deploymentEnv(env) !== 'production';
  if (staging && bunnyStorageZone(env) === DEFAULT_STORAGE_ZONE) return { ok: false, reason: 'staging-would-use-live-zone' };
  return { ok: true };
}

async function downloadPhoto(url, { sourceId, env, fetchImpl, lookup }) {
  let current = url;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PHOTO_TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= 3; hop += 1) {
      let u;
      try { u = new URL(current); } catch { return { ok: false, reason: 'unsupported-url' }; }
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return { ok: false, reason: 'unsupported-url' };
      if (!photoHostAllowed(sourceId, u.hostname, env)) return { ok: false, reason: 'host-not-approved' };
      let addrs;
      try { addrs = await lookup(u.hostname, { all: true, verbatim: true }); } catch { return { ok: false, reason: 'unreachable' }; }
      if (!addrs?.length || addrs.some(({ address }) => isRefusedAddress(address))) return { ok: false, reason: 'non-public-address' };
      let res;
      try {
        res = await fetchImpl(u.toString(), { redirect: 'manual', signal: controller.signal, credentials: 'omit', headers: { 'User-Agent': USER_AGENT, Accept: 'image/jpeg,image/png,image/webp' } });
      } catch { return { ok: false, reason: controller.signal.aborted ? 'timeout' : 'unreachable' }; }
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location');
        if (!loc || hop === 3) return { ok: false, reason: 'bad-redirect' };
        try { current = new URL(loc, u).toString(); } catch { return { ok: false, reason: 'bad-redirect' }; }
        continue;
      }
      if ([401, 403, 407, 429, 451].includes(res.status)) return { ok: false, reason: 'blocked' };
      if (res.status !== 200) return { ok: false, reason: `http-${res.status}` };
      let body;
      try { body = await readCapped(res, MAX_PHOTO_BYTES); } catch { return { ok: false, reason: controller.signal.aborted ? 'timeout' : 'unreachable' }; }
      if (body.tooLarge) return { ok: false, reason: 'too-large' };
      return { ok: true, buf: body.buf, declaredType: res.headers.get('content-type') };
    }
    return { ok: false, reason: 'too-many-redirects' };
  } finally {
    clearTimeout(timer);
  }
}

async function bunnyUpload({ filename, buf, contentType, env, fetchImpl }) {
  const res = await fetchImpl(bunnyUploadUrl(filename, env), {
    method: 'PUT',
    headers: { AccessKey: env.BUNNY_STORAGE_ACCESS_KEY, 'Content-Type': contentType },
    body: buf,
  });
  if (!res.ok) throw new Error(`upload failed (HTTP ${res.status})`);
  return cdnUrlFor(filename, env);
}

/**
 * @param o.photos      [{ url, order, kind }] from importListing (photos and/or floor plans)
 * @param o.source      the listing's source id ('harcourts', 'fixture', …)
 * @param o.keyPrefix   a stable, safe prefix for stored file names (e.g. the submission id)
 * @param o.assetOrigin the site's own origin, for the staging sample photos
 * @returns { ok: true, photos: [{ url, order, kind, origin }], warnings, failed } | { ok: false, code, message }
 */
export async function persistListingPhotos({ photos = [], source, keyPrefix = 'import', env = process.env, assetOrigin = '', fetchImpl = globalThis.fetch, lookup = dnsDefault.promises.lookup, upload = bunnyUpload, max = 40 } = {}) {
  const list = (Array.isArray(photos) ? photos : []).filter((p) => p && typeof p.url === 'string').slice(0, max);
  const prefix = String(keyPrefix).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) || 'import';
  // Premarket's own sample photos are site-relative; campaigns need absolute https URLs, so they're resolved against
  // the site's own origin when one is given.
  const origin = typeof assetOrigin === 'string' && /^(https:\/\/[^/\s]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/.test(assetOrigin) ? assetOrigin : '';
  const own = (u) => (typeof u === 'string' && u.startsWith('/prototype-homepage/') ? `${origin}${u}` : u);
  const sample = () => STAGING_SAMPLE_PHOTOS.map((p, i) => ({ url: own(p), order: i, kind: 'photo', origin: 'staging-fixture' }));

  // Synthetic demonstration listings already use Premarket's own sample photos (never anything else).
  if (source === 'fixture') {
    const mine = list.filter((p) => /^(https?:\/\/[^/]+)?\/prototype-homepage\/[a-z0-9-]+\.jpg$/i.test(p.url));
    return { ok: true, photos: mine.map((p, i) => ({ url: own(p.url), order: i, kind: p.kind || 'photo', origin: 'staging-fixture' })), warnings: [], failed: 0 };
  }
  if (!isSourceAuthorised(source, env)) return { ok: false, code: 'not-authorised', message: 'Photos from this site can’t be copied until the source is authorised.' };

  const store = storageAvailable(env);
  if (!store.ok) {
    if (isIsolatedStaging(env)) {
      return { ok: true, photos: sample(), failed: 0, warnings: ['Staging has no photo storage connected: Premarket’s sample photos stand in for the listing’s photos (the listing’s own photos are not copied or linked).'] };
    }
    return { ok: false, code: 'storage-not-configured', message: store.reason === 'staging-would-use-live-zone' ? 'This deployment would write to the live photo storage, so photos weren’t copied.' : 'Photo storage isn’t configured.' };
  }

  const out = [];
  const warnings = [];
  let failed = 0;
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i];
    const dl = await downloadPhoto(p.url, { sourceId: source, env, fetchImpl, lookup });
    if (!dl.ok) { failed += 1; warnings.push(`Photo ${i + 1} wasn’t copied (${dl.reason}).`); if (dl.reason === 'blocked') break; continue; }
    const v = validateImage(dl.buf, dl.declaredType);
    if (!v.ok) { failed += 1; warnings.push(`Photo ${i + 1} wasn’t copied (${v.reason}).`); continue; }
    const hash = createHash('sha256').update(dl.buf).digest('hex').slice(0, 12);
    const filename = `yourday-import-${prefix}-${String(i).padStart(2, '0')}-${hash}.${EXT_FOR[v.kind]}`;
    try {
      const url = await upload({ filename, buf: dl.buf, contentType: v.contentType, env, fetchImpl });
      out.push({ url, order: out.length, kind: p.kind || 'photo', origin: 'imported', width: v.width, height: v.height });
    } catch (e) {
      failed += 1;
      warnings.push(`Photo ${i + 1} couldn’t be stored (${e.message}).`);
    }
  }
  return { ok: true, photos: out, warnings, failed };
}
