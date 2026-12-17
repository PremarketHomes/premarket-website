/**
 * Source adapters. Each takes a classified link and returns the page's normalised listing, or a coded failure. New
 * authorised sources (an official Harcourts feed, another CRM) are added here as another entry with its own fetch step;
 * extraction stays the shared, deterministic structured-data path (normalise.js).
 *
 *   adapter.load(classified, opts) → { ok: true, html, pageUrl } | { ok: false, code, message, retryable }
 *   adapter.finish(result, classified, opts) → result (source-specific touches, e.g. fixture photo locations)
 */
import { fetchListingPage } from './fetchPage';
import { SOURCES, FIXTURE_HOST } from './sources';
import { FIXTURE_PAGES, FIXTURE_NOT_FOUND } from './fixtures';

const harcourts = {
  id: 'harcourts',
  async load(c, opts) {
    const r = await fetchListingPage(c.normalizedUrl, {
      ...opts,
      allowedHost: (h) => SOURCES.harcourts.hosts.includes(h.replace(/^www\./, '')),
    });
    if (!r.ok) return r;
    return { ok: true, html: r.html, pageUrl: r.finalUrl };
  },
  finish(result, c) {
    // The listing link is the authority for the country (harcourts.net/au/… or /nz/…) and the listing id.
    if (result.listing) {
      result.listing.sourceListingId = c.sourceListingId;
      if (!result.listing.country) result.listing.country = c.country;
    }
    return result;
  },
};

/** Fixture pages come from the repo, never the network. Photo paths are made absolute with `assetOrigin` when given. */
const fixture = {
  id: 'fixture',
  async load(c) {
    const id = c.sourceListingId;
    if (FIXTURE_NOT_FOUND.includes(id)) return { ok: false, code: 'not-found', message: 'That listing is no longer online.', retryable: false };
    const html = Object.prototype.hasOwnProperty.call(FIXTURE_PAGES, id) ? FIXTURE_PAGES[id] : null;
    if (!html) return { ok: false, code: 'not-found', message: 'That listing is no longer online.', retryable: false };
    return { ok: true, html, pageUrl: c.normalizedUrl };
  },
  finish(result, c, opts = {}) {
    const origin = typeof opts.assetOrigin === 'string' && /^(https:\/\/[^/\s]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/.test(opts.assetOrigin) ? opts.assetOrigin : null;
    const relocate = (p) => {
      let u;
      try { u = new URL(p.url); } catch { return p; }
      if (u.hostname !== FIXTURE_HOST || !u.pathname.startsWith('/prototype-homepage/')) return p;
      return { ...p, url: origin ? `${origin}${u.pathname}` : u.pathname, origin: 'staging-fixture' };
    };
    if (result.listing) {
      result.listing.photos = result.listing.photos.map(relocate);
      result.listing.floorPlans = result.listing.floorPlans.map(relocate);
      if (!result.listing.country) result.listing.country = c.country;
    }
    return result;
  },
};

export const ADAPTERS = Object.freeze({ harcourts, fixture });
