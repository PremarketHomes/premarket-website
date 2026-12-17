#!/usr/bin/env node
/**
 * Measures the listing importer. STATISTICS ONLY: no listing content, text, photos, addresses or URLs are printed,
 * written, logged or kept. Results exist in memory for the run and only aggregates are printed.
 *
 *   node scripts/yourday/measure-importer.mjs --fixtures
 *       The synthetic demonstration listings (no network). Measures the extraction path.
 *
 *   LISTING_IMPORT_AUTHORISED_SOURCES=harcourts node scripts/yourday/measure-importer.mjs --urls-file <file>
 *       Real listings from an AUTHORISED source only (set the variable only with the source's written permission).
 *       At most 20 Australian + 10 New Zealand links, at least 4 seconds apart, one request each (no retries).
 *       Stops immediately on any refusal (401/403/429, captcha or firewall page) and reports it.
 *       The URL file is read, never copied; keep it out of the repository.
 */
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

// The app's source uses extensionless relative imports (resolved by Next.js / Vite); resolve them the same way here.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (e) {
      if (!/^\.{1,2}\//.test(specifier)) throw e;
      for (const suffix of ['.js', '/index.js']) {
        try { return nextResolve(specifier + suffix, context); } catch { /* try next */ }
      }
      throw e;
    }
  },
});

const root = new URL('../../', import.meta.url);
const { importListing, classifyListingUrl } = await import(new URL('src/app/api/services/listingImport/index.js', root).href);
const { FIXTURE_PAGES, FIXTURE_NOT_FOUND } = await import(new URL('src/app/api/services/listingImport/fixtures/index.js', root).href);

const args = process.argv.slice(2);
const MIN_GAP_MS = 4000;
const LIMITS = { AU: 20, NZ: 10 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (n, d) => (d ? `${Math.round((n / d) * 1000) / 10}%` : 'n/a');
const percentile = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};

const FIELDS = ['address.formatted', 'country', 'location', 'propertyType', 'bedrooms', 'bathrooms', 'carSpaces', 'landSize', 'floorArea', 'headline', 'description', 'photos', 'agents', 'office', 'price.display', 'auction.at', 'inspections'];
const present = (l, f) => {
  if (f === 'address.formatted') return !!l.address?.formatted;
  if (f === 'price.display') return !!l.price?.display;
  if (f === 'auction.at') return !!l.auction?.at;
  const v = l[f];
  return Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined;
};

async function run(urls, env, { network }) {
  const stats = { attempted: 0, ok: 0, codes: {}, durations: [], fields: Object.fromEntries(FIELDS.map((f) => [f, 0])), missingCounts: {}, complete: 0, photoCounts: [], priceKinds: {}, blocked: null };
  let last = 0;
  for (const url of urls) {
    if (network) {
      const wait = last + MIN_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
    }
    stats.attempted += 1;
    const r = await importListing(url, { env, minIntervalMs: network ? MIN_GAP_MS : 0 });
    stats.durations.push(r.durationMs);
    if (!r.ok) {
      stats.codes[r.code] = (stats.codes[r.code] || 0) + 1;
      if (r.code === 'blocked' || r.code === 'not-authorised') { stats.blocked = { code: r.code, afterRequests: stats.attempted, message: r.message }; break; }
      continue;
    }
    stats.ok += 1;
    for (const f of FIELDS) if (present(r.listing, f)) stats.fields[f] += 1;
    for (const m of r.missing) stats.missingCounts[m] = (stats.missingCounts[m] || 0) + 1;
    if (r.missing.length === 0) stats.complete += 1;
    stats.photoCounts.push(r.listing.photos.length);
    stats.priceKinds[r.listing.price.kind] = (stats.priceKinds[r.listing.price.kind] || 0) + 1;
  }
  return stats;
}

function report(label, s) {
  const lines = [];
  lines.push(`\n${label}`);
  lines.push(`  attempted ${s.attempted}, imported ${s.ok} (${pct(s.ok, s.attempted)}), complete with nothing missing ${s.complete} (${pct(s.complete, s.attempted)})`);
  if (Object.keys(s.codes).length) lines.push(`  failures: ${Object.entries(s.codes).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  if (s.durations.length) lines.push(`  time per import: median ${percentile(s.durations, 50)} ms, p90 ${percentile(s.durations, 90)} ms, max ${Math.max(...s.durations)} ms`);
  if (s.ok) {
    lines.push(`  field coverage (of imported): ${FIELDS.map((f) => `${f} ${pct(s.fields[f], s.ok)}`).join(', ')}`);
    lines.push(`  missing for review: ${Object.entries(s.missingCounts).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`);
    lines.push(`  photos per listing: median ${percentile(s.photoCounts, 50)}, max ${Math.max(...s.photoCounts)}`);
    lines.push(`  price kinds: ${Object.entries(s.priceKinds).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
  if (s.blocked) lines.push(`  STOPPED: ${s.blocked.code} after ${s.blocked.afterRequests} request(s): ${s.blocked.message}`);
  console.log(lines.join('\n'));
}

if (args.includes('--fixtures')) {
  const env = { ...process.env, PREMARKET_STAGING: '1', FIREBASE_PROJECT_ID: 'premarket-staging-measure', VITEST: 'true' };
  const urls = [];
  for (const id of Object.keys(FIXTURE_PAGES)) urls.push(`https://listings.yourday-demo.invalid/${id.startsWith('yd-demo-2') ? 'nz' : 'au'}/${id}`);
  for (const id of FIXTURE_NOT_FOUND) urls.push(`https://listings.yourday-demo.invalid/au/${id}`);
  const rounds = 200;
  const all = [];
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < rounds; i += 1) all.push(...urls);
  const s = await run(all, env, { network: false });
  const totalMs = Number(process.hrtime.bigint() - t0) / 1e6;
  report(`Synthetic fixtures (${urls.length} pages x ${rounds} rounds, no network)`, s);
  console.log(`  mean extraction time per page: ${(totalMs / all.length).toFixed(2)} ms`);
  process.exit(0);
}

const fileIdx = args.indexOf('--urls-file');
if (fileIdx === -1 || !args[fileIdx + 1]) {
  console.error('Usage: --fixtures | --urls-file <file>   (see the header of this script)');
  process.exit(2);
}
const lines = readFileSync(args[fileIdx + 1], 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const byCountry = { AU: [], NZ: [] };
let refused = 0;
for (const l of lines) {
  const c = classifyListingUrl(l, process.env);
  if (!c.ok || c.source === 'other' || c.source === 'fixture') { refused += 1; continue; }
  if (!c.authorised) {
    console.error(`The ${c.source} source is not authorised on this machine (LISTING_IMPORT_AUTHORISED_SOURCES). Nothing was fetched.`);
    process.exit(3);
  }
  const bucket = byCountry[c.country];
  if (bucket && bucket.length < LIMITS[c.country]) bucket.push(c.normalizedUrl);
}
console.log(`Links accepted: AU ${byCountry.AU.length}/${LIMITS.AU}, NZ ${byCountry.NZ.length}/${LIMITS.NZ} (${refused} not importable, skipped). Requests are ${MIN_GAP_MS / 1000}s apart.`);
for (const country of ['AU', 'NZ']) {
  if (!byCountry[country].length) continue;
  const s = await run(byCountry[country], process.env, { network: true });
  report(country === 'AU' ? 'Australia' : 'New Zealand', s);
  if (s.blocked) { console.log('\nStopped: the site refused automated access. No further requests were made.'); process.exit(4); }
}
