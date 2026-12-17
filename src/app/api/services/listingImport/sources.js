/**
 * Approved listing sources and URL classification. A submitted link is only ever fetched when it belongs to an approved
 * source AND that source is authorised for this deployment:
 *
 *   harcourts   official Harcourts listing pages (harcourts.net/au/…, harcourts.net/nz/…, and the harcourts.com.au /
 *               harcourts.co.nz hosts that redirect there). Harcourts' website terms prohibit reproducing site content
 *               (including property photographs) without Harcourts' written permission, and its CDN firewall refuses
 *               automated clients, so this source is OFF unless LISTING_IMPORT_AUTHORISED_SOURCES includes 'harcourts'
 *               (set only once Harcourts has authorised it in writing, e.g. as part of the partnership).
 *   fixture     synthetic demonstration listings (host listings.yourday-demo.invalid, which can never resolve): served
 *               from the repo, never from the network; authorised only on isolated staging and in tests.
 *   other       any other https link: accepted as a submission, never fetched (Premarket prepares it manually).
 *
 * Classification is pure (no network). It never accepts IP-literal hosts, localhost, ports, credentials or non-https.
 */
import { isIsolatedStaging } from '../environmentGuard';

export const FIXTURE_HOST = 'listings.yourday-demo.invalid';

const TRACKING_PARAMS = /^(utm_[a-z_]+|fbclid|gclid|dclid|msclkid|mc_[a-z]+|_ga|_gl|ref|referrer|source|igshid|yclid|cmp|campaign)$/i;

export const SOURCES = Object.freeze({
  harcourts: Object.freeze({
    id: 'harcourts',
    label: 'Harcourts',
    hosts: Object.freeze(['harcourts.net', 'harcourts.com.au', 'harcourts.co.nz']),
    // Where photo files for this source may be downloaded from (only when authorised and storage is configured).
    // Harcourts' image host is not yet confirmed (its pages refuse automated access): extra hosts can be added with
    // LISTING_IMPORT_PHOTO_HOSTS once Harcourts confirms them.
    photoHostSuffixes: Object.freeze(['harcourts.net']),
    network: true,
  }),
  fixture: Object.freeze({
    id: 'fixture',
    label: 'Synthetic demonstration listing',
    hosts: Object.freeze([FIXTURE_HOST]),
    photoHostSuffixes: Object.freeze([]),
    network: false,
  }),
});

const stripWww = (h) => h.replace(/^www\./, '');

/** The source id for a host, or null. */
export function sourceForHost(host) {
  const h = stripWww(String(host || '').toLowerCase());
  for (const s of Object.values(SOURCES)) if (s.hosts.includes(h)) return s.id;
  return null;
}

/** Whether a source may be imported on this deployment. */
export function isSourceAuthorised(sourceId, env = process.env) {
  if (sourceId === 'fixture') return isIsolatedStaging(env) || env.VITEST === 'true' || env.NODE_ENV === 'test';
  if (!SOURCES[sourceId] || sourceId === 'other') return false;
  const allowed = String(env.LISTING_IMPORT_AUTHORISED_SOURCES || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(sourceId);
}

/** Extra photo hosts for a source (comma list in LISTING_IMPORT_PHOTO_HOSTS, e.g. "harcourts:images.example.net"). */
export function photoHostAllowed(sourceId, host, env = process.env) {
  const h = String(host || '').toLowerCase();
  const s = SOURCES[sourceId];
  if (!s) return false;
  const extra = String(env.LISTING_IMPORT_PHOTO_HOSTS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
    .filter((x) => x.startsWith(`${sourceId}:`)).map((x) => x.slice(sourceId.length + 1));
  return [...s.photoHostSuffixes, ...extra].some((suf) => h === suf || h.endsWith(`.${suf}`));
}

// harcourts.net: /au/office/{office}/listing/l43616469-17-example-street-suburb-…  (also /au/listing/l…). The leading
// letter is the listing kind: l = for sale, r = rental. Other Harcourts hosts: the same id anywhere after /listing/.
const HARCOURTS_PATH = /^\/(au|nz)\/(?:office\/[a-z0-9-]{1,80}\/)?listing\/([lr])(\d{5,12})(?:-[a-z0-9-]{0,200})?$/i;
const HARCOURTS_LOOSE = /\/listings?\/([lr])(\d{5,12})(?:[-/][a-z0-9-]{0,200})?$/i;
const FIXTURE_PATH = /^\/(au|nz)\/(yd-demo-\d{4})$/i;

function normalisedHttpsUrl(raw) {
  if (typeof raw !== 'string') return { error: 'invalid-url' };
  const t = raw.trim();
  if (!t || t.length > 2000 || /[\s<>"']/.test(t)) return { error: 'invalid-url' };
  let u;
  try { u = new URL(t); } catch { return { error: 'invalid-url' }; }
  if (u.protocol !== 'https:') return { error: 'https-only' };
  if (u.username || u.password || u.port) return { error: 'unsupported-url' };
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  // No IP literals, no single-label or local hosts.
  if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[') || !host.includes('.') || /(^|\.)(localhost|local|internal|lan|home|corp)$/.test(host)) {
    return { error: 'unsupported-url' };
  }
  for (const k of [...u.searchParams.keys()]) if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
  u.hash = '';
  u.hostname = host;
  let path = u.pathname.replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/+$/, '');
  u.pathname = path;
  return { url: u, host };
}

/**
 * { ok, source, normalizedUrl, listingKey, sourceListingId, country, authorised, reason }
 *   ok false: reason 'invalid-url' | 'https-only' | 'unsupported-url' | 'not-a-sale-listing' | 'not-a-listing-page'
 *   ok true, source 'other': a valid https link to a site we don't import from (manual fallback).
 */
export function classifyListingUrl(raw, env = process.env) {
  const n = normalisedHttpsUrl(raw);
  if (n.error) return { ok: false, reason: n.error };
  const { url, host } = n;
  const sourceId = sourceForHost(host);

  if (sourceId === 'harcourts') {
    url.search = ''; // listing pages need no query string
    url.hostname = stripWww(host) === 'harcourts.net' ? 'harcourts.net' : host;
    const m = url.pathname.match(HARCOURTS_PATH) || (stripWww(host) !== 'harcourts.net' ? url.pathname.match(HARCOURTS_LOOSE) : null);
    if (!m) return { ok: false, reason: 'not-a-listing-page', source: 'harcourts' };
    const [kind, digits] = m.length === 4 ? [m[2], m[3]] : [m[1], m[2]];
    if (kind.toLowerCase() !== 'l') return { ok: false, reason: 'not-a-sale-listing', source: 'harcourts' };
    const country = m.length === 4 ? m[1].toUpperCase() : (stripWww(host) === 'harcourts.co.nz' ? 'NZ' : 'AU');
    const id = `l${digits}`;
    return {
      ok: true, source: 'harcourts', normalizedUrl: url.toString(), listingKey: `harcourts:${id}`, sourceListingId: id,
      country, authorised: isSourceAuthorised('harcourts', env),
      ...(isSourceAuthorised('harcourts', env) ? {} : { reason: 'not-authorised' }),
    };
  }

  if (sourceId === 'fixture') {
    url.search = '';
    const m = url.pathname.match(FIXTURE_PATH);
    if (!m) return { ok: false, reason: 'not-a-listing-page', source: 'fixture' };
    const id = m[2].toLowerCase();
    const authorised = isSourceAuthorised('fixture', env);
    return {
      ok: true, source: 'fixture', normalizedUrl: url.toString(), listingKey: `fixture:${id}`, sourceListingId: id,
      country: m[1].toUpperCase(), authorised, ...(authorised ? {} : { reason: 'not-authorised' }),
    };
  }

  url.hostname = stripWww(host);
  const normalizedUrl = url.toString();
  return { ok: true, source: 'other', normalizedUrl, listingKey: `url:${normalizedUrl.toLowerCase()}`, sourceListingId: null, country: null, authorised: false, reason: 'unsupported-source' };
}

/** The duplicate-detection key for a link ('' when the link isn't valid). */
export const listingKeyFromUrl = (raw, env = process.env) => classifyListingUrl(raw, env).listingKey || '';
