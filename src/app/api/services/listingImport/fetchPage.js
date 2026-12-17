/**
 * Hardened fetch of ONE listing page (HTML), for an approved + authorised source only.
 *
 *   - SSRF: the host is resolved and every address must be public (shared rules in safeExternalFetch.js, plus carrier-
 *     grade NAT and benchmark ranges here); re-checked on every redirect hop. Max 3 redirects, each of which must stay
 *     on the source's approved hosts.
 *   - 10 s overall timeout, 3 MB cap (streamed; never buffered past the cap), HTML content types only.
 *   - Honest User-Agent, no cookies, no credentials, no retries around a refusal: 401 / 403 / 407 / 429 / 451 or a
 *     challenge page is reported as `blocked` and the importer stops (we never try to get around access controls).
 *   - Per-host minimum interval between requests (in-process).
 *
 * Returns { ok: true, html, finalUrl, status, bytes } or { ok: false, code, message, retryable }.
 */
import dnsDefault from 'node:dns';
import net from 'node:net';
import { isPrivateOrReservedIp } from '../safeExternalFetch';

export const USER_AGENT = 'PremarketListingImporter/0.1 (+https://premarket.homes)';
export const FETCH_TIMEOUT_MS = 10_000;
export const MAX_HTML_BYTES = 3 * 1024 * 1024;
export const MAX_REDIRECTS = 3;
export const MIN_HOST_INTERVAL_MS = 1500;

const fail = (code, message, retryable = false) => ({ ok: false, code, message, retryable });

/** Extra ranges refused on top of the shared list (CGNAT 100.64/10, benchmarking 198.18/15, IPv6 unspecified, NAT64). */
export function isRefusedAddress(ip) {
  if (isPrivateOrReservedIp(ip)) return true;
  if (net.isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    return false;
  }
  const l = String(ip).toLowerCase();
  return l === '::' || l.startsWith('64:ff9b:') || l.startsWith('2001:db8:');
}

async function assertPublic(hostname, lookup) {
  let addrs;
  try { addrs = await lookup(hostname, { all: true, verbatim: true }); } catch { return fail('fetch-failed', 'The listing site could not be reached.', true); }
  if (!Array.isArray(addrs) || addrs.length === 0) return fail('fetch-failed', 'The listing site could not be reached.', true);
  if (addrs.some(({ address }) => isRefusedAddress(address))) return fail('unsupported-url', 'This link points to a non-public address.');
  return null;
}

const lastRequestAt = new Map();
/** Waits until this host's minimum interval has passed. `sleep` and `now` are injectable for tests. */
export async function waitForHost(host, { minIntervalMs = MIN_HOST_INTERVAL_MS, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const prev = lastRequestAt.get(host);
  const t = now();
  if (prev !== undefined && t - prev < minIntervalMs) await sleep(minIntervalMs - (t - prev));
  lastRequestAt.set(host, now());
}
export const _resetHostClock = () => lastRequestAt.clear();

// Bot-challenge / firewall pages (a 200 page with one of these is still a refusal). A site-wide reCAPTCHA script for
// contact forms is NOT a challenge, so it isn't listed.
const CHALLENGE = /(cf-chl-|challenge-platform|\/cdn-cgi\/challenge|Attention Required! \| Cloudflare|px-captcha|captcha-delivery\.com|Request blocked\.|The request could not be satisfied|Access Denied<\/title>|distil_r_captcha|_Incapsula_Resource)/i;

/** Reads a response body, stopping (and cancelling the stream) as soon as it exceeds `max` bytes. */
export async function readCapped(response, max) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) return { tooLarge: true };
  const reader = response.body?.getReader?.();
  if (!reader) {
    const buf = Buffer.from(await response.arrayBuffer());
    return buf.length > max ? { tooLarge: true } : { buf };
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) { try { await reader.cancel(); } catch { /* ignore */ } return { tooLarge: true }; }
    chunks.push(Buffer.from(value));
  }
  return { buf: Buffer.concat(chunks) };
}

/**
 * @param {string} url  an already-classified, normalised https URL
 * @param {object} o    { allowedHost(host) → boolean, fetchImpl, lookup, now, sleep, timeoutMs, maxBytes, minIntervalMs }
 */
export async function fetchListingPage(url, o = {}) {
  const fetchImpl = o.fetchImpl || globalThis.fetch;
  const lookup = o.lookup || dnsDefault.promises.lookup;
  const allowedHost = o.allowedHost || (() => false);
  const timeoutMs = o.timeoutMs || FETCH_TIMEOUT_MS;
  const maxBytes = o.maxBytes || MAX_HTML_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let current = url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      let u;
      try { u = new URL(current); } catch { return fail('unsupported-url', 'Not a valid link.'); }
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return fail('unsupported-url', 'Only standard https links can be imported.');
      if (!allowedHost(u.hostname.toLowerCase())) return fail('unsupported-url', 'The link left the approved listing site.');
      const unsafe = await assertPublic(u.hostname, lookup);
      if (unsafe) return unsafe;
      await waitForHost(u.hostname.toLowerCase(), { minIntervalMs: o.minIntervalMs, now: o.now, sleep: o.sleep });
      let res;
      try {
        res = await fetchImpl(u.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          credentials: 'omit',
          headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml;q=0.9', 'Accept-Language': 'en-AU,en;q=0.8' },
        });
      } catch (e) {
        if (controller.signal.aborted || e?.name === 'AbortError') return fail('timeout', 'The listing page took too long to respond.', true);
        return fail('fetch-failed', 'The listing site could not be reached.', true);
      }
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location');
        if (!loc) return fail('fetch-failed', 'The listing site sent an incomplete redirect.', true);
        if (hop === MAX_REDIRECTS) return fail('fetch-failed', 'Too many redirects.');
        try { current = new URL(loc, u).toString(); } catch { return fail('fetch-failed', 'The listing site sent an invalid redirect.'); }
        continue;
      }
      if ([401, 403, 407, 429, 451].includes(res.status)) return fail('blocked', `The listing site refused automated access (HTTP ${res.status}). Prepare this one manually.`);
      if (res.status === 404 || res.status === 410) return fail('not-found', 'That listing is no longer online.');
      if (res.status >= 500) return fail('fetch-failed', `The listing site had a problem (HTTP ${res.status}).`, true);
      if (res.status !== 200) return fail('fetch-failed', `Unexpected response (HTTP ${res.status}).`);
      const type = String(res.headers.get('content-type') || '').toLowerCase();
      if (!/^(text\/html|application\/xhtml\+xml)\b/.test(type)) return fail('not-a-listing', 'That link isn’t a web page.');
      let body;
      try { body = await readCapped(res, maxBytes); } catch (e) {
        if (controller.signal.aborted || e?.name === 'AbortError') return fail('timeout', 'The listing page took too long to respond.', true);
        return fail('fetch-failed', 'The listing page could not be read.', true);
      }
      if (body.tooLarge) return fail('too-large', 'The listing page is too large to import.');
      const html = body.buf.toString('utf8');
      if (CHALLENGE.test(html.slice(0, 20000))) return fail('blocked', 'The listing site showed an access check. Prepare this one manually.');
      return { ok: true, html, finalUrl: u.toString(), status: res.status, bytes: body.buf.length };
    }
    return fail('fetch-failed', 'Too many redirects.');
  } finally {
    clearTimeout(timer);
  }
}
