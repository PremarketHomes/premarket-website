/**
 * Listing importer (Your Day Submit Property). Server-only.
 *
 *   classifyListingUrl(url, env)                 → { ok, source, normalizedUrl, listingKey, sourceListingId, country, authorised, reason }
 *   importListing(url, { env, fetchImpl, lookup, now, assetOrigin })
 *       → { ok: true, adapter, listing, missing, warnings, durationMs }
 *       | { ok: false, code, message, retryable, durationMs }
 *   persistListingPhotos({ photos, source, keyPrefix, env, assetOrigin, fetchImpl, lookup, upload })
 *   addressKey(address), listingKeyFromUrl(url)  duplicate detection
 *
 * Deterministic (no AI, no paid services). The importer prepares a DRAFT for Premarket's review: it never publishes,
 * never invents a field, never infers a price, and only contacts a site that is approved AND authorised.
 */
import { classifyListingUrl, listingKeyFromUrl, isSourceAuthorised, SOURCES, FIXTURE_HOST } from './sources';
import { ADAPTERS } from './adapters';
import { readStructuredData } from './structuredData';
import { normaliseListing, addressKey, REQUIRED_FIELDS, parsePublishedPrice, timeZoneFor } from './normalise';
import { persistListingPhotos, validateImage, sniffImage, storageAvailable } from './photos';

export { classifyListingUrl, listingKeyFromUrl, isSourceAuthorised, addressKey, REQUIRED_FIELDS, persistListingPhotos, validateImage, sniffImage, storageAvailable, parsePublishedPrice, timeZoneFor, SOURCES, FIXTURE_HOST };

export const IMPORT_ERROR_CODES = Object.freeze([
  'unsupported-url', 'not-authorised', 'blocked', 'not-found', 'too-large', 'timeout', 'not-a-listing', 'fetch-failed', 'parse-failed',
]);

const MESSAGES = {
  'invalid-url': 'That isn’t a valid link.',
  'https-only': 'Only secure (https) listing links can be imported.',
  'unsupported-url': 'That link can’t be imported automatically.',
  'not-a-listing-page': 'That link isn’t a property listing page.',
  'not-a-sale-listing': 'That link is a rental listing, not a property for sale.',
  'unsupported-source': 'Listings from that website can’t be imported automatically. Premarket will prepare it manually.',
  'not-authorised': 'Automatic import from this website isn’t switched on. Premarket will prepare it manually.',
};

/** Imports one listing link into a normalised draft for review. Never throws. */
export async function importListing(url, opts = {}) {
  const env = opts.env || process.env;
  const clock = opts.now || Date.now;
  const started = clock();
  const done = (r) => ({ ...r, durationMs: Math.max(0, clock() - started) });
  const fail = (code, message, retryable = false) => done({ ok: false, code, message, retryable });

  try {
    const c = classifyListingUrl(url, env);
    if (!c.ok) return fail(c.reason === 'not-a-listing-page' || c.reason === 'not-a-sale-listing' ? 'not-a-listing' : 'unsupported-url', MESSAGES[c.reason] || MESSAGES['unsupported-url']);
    if (c.source === 'other' || !ADAPTERS[c.source]) return fail('unsupported-url', MESSAGES['unsupported-source']);
    if (!c.authorised) return fail('not-authorised', MESSAGES['not-authorised']); // no network call is made

    const adapter = ADAPTERS[c.source];
    const loaded = await adapter.load(c, { fetchImpl: opts.fetchImpl, lookup: opts.lookup, now: opts.now, sleep: opts.sleep, timeoutMs: opts.timeoutMs, maxBytes: opts.maxBytes, minIntervalMs: opts.minIntervalMs });
    if (!loaded.ok) return fail(loaded.code, loaded.message, !!loaded.retryable);

    let parsed;
    try {
      const sd = readStructuredData(loaded.html);
      parsed = normaliseListing(sd, { pageUrl: loaded.pageUrl, country: c.country, sourceUrl: c.normalizedUrl, sourceListingId: c.sourceListingId, source: c.source });
    } catch {
      return fail('parse-failed', 'The listing page couldn’t be read. Premarket will prepare it manually.');
    }
    if (!parsed.listingLike) return fail('not-a-listing', 'No property details could be found on that page. Premarket will prepare it manually.');

    const result = adapter.finish({ listing: parsed.listing, missing: parsed.missing, warnings: parsed.warnings }, c, { assetOrigin: opts.assetOrigin });
    return done({ ok: true, adapter: adapter.id, listing: result.listing, missing: result.missing, warnings: result.warnings, listingKey: c.listingKey });
  } catch {
    return fail('parse-failed', 'The listing couldn’t be imported. Premarket will prepare it manually.');
  }
}
