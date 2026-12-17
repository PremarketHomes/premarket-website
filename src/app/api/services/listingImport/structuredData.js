/**
 * Reads the machine-readable data a listing page publishes about itself, without executing anything:
 *   - JSON-LD blocks (<script type="application/ld+json">), parsed as JSON only (never evaluated), @graph flattened;
 *   - <meta property|name|itemprop content> tags (OpenGraph, Twitter, place:/og: location, schema.org microdata);
 *   - simple microdata elements (itemprop="…" with plain-text content);
 *   - the page <title>.
 * Size and count limits keep a hostile page from costing more than a bounded amount of work.
 */

const MAX_JSONLD_BLOCKS = 20;
const MAX_JSONLD_CHARS = 1_000_000;
const MAX_META = 400;
const MAX_NODES = 500;

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
};

/** Every JSON-LD node on the page (objects only), @graph and arrays flattened, nested nodes included. */
export function jsonLdNodes(html) {
  const out = [];
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
  let m;
  let blocks = 0;
  while ((m = re.exec(html)) && blocks < MAX_JSONLD_BLOCKS) {
    blocks += 1;
    const raw = m[1].trim();
    if (!raw || raw.length > MAX_JSONLD_CHARS) continue;
    let data;
    try { data = JSON.parse(raw.replace(/^\s*<!--|-->\s*$/g, '')); } catch { continue; }
    const stack = [data];
    while (stack.length && out.length < MAX_NODES) {
      const n = stack.shift();
      if (Array.isArray(n)) { stack.push(...n); continue; }
      if (!n || typeof n !== 'object') continue;
      out.push(n);
      if (Array.isArray(n['@graph'])) stack.push(...n['@graph']);
      for (const [k, v] of Object.entries(n)) {
        if (k === '@graph' || k === '@context') continue;
        if (v && typeof v === 'object') stack.push(v);
      }
    }
  }
  return out;
}

/** Meta tags → { key: [values in page order] } keyed by lower-cased property / name / itemprop. */
export function metaTags(html) {
  const out = {};
  const re = /<meta\b[^>]*>/gi;
  let m;
  let n = 0;
  while ((m = re.exec(html)) && n < MAX_META) {
    n += 1;
    const tag = m[0];
    const key = (attr(tag, 'property') || attr(tag, 'name') || attr(tag, 'itemprop') || '').toLowerCase().trim();
    const content = attr(tag, 'content');
    if (!key || content === null) continue;
    (out[key] = out[key] || []).push(content);
  }
  return out;
}

/** itemprop="x" elements with simple text content (or a content/href/src attribute) → { x: [values] }. */
export function microdata(html) {
  const out = {};
  const re = /<([a-z][a-z0-9]*)\b([^>]*\sitemprop\s*=\s*["']?([a-zA-Z]+)["']?[^>]*)>(?:([^<]{0,2000})<\/\1>)?/gi;
  let m;
  let n = 0;
  while ((m = re.exec(html)) && n < MAX_META) {
    n += 1;
    const tagAttrs = m[2];
    const prop = m[3];
    const value = attr(` ${tagAttrs}`, 'content') ?? attr(` ${tagAttrs}`, 'href') ?? attr(` ${tagAttrs}`, 'src') ?? m[4] ?? null;
    if (value === null || value === undefined) continue;
    (out[prop] = out[prop] || []).push(value);
  }
  return out;
}

export function pageTitle(html) {
  const m = html.match(/<title\b[^>]*>([\s\S]{0,500}?)<\/title>/i);
  return m ? m[1] : null;
}

const typesOf = (n) => (Array.isArray(n?.['@type']) ? n['@type'] : [n?.['@type']]).filter(Boolean).map(String);
export const hasType = (n, ...names) => typesOf(n).some((t) => names.includes(t));

/** Everything the extractors need from one page. */
export function readStructuredData(html) {
  const text = String(html || '');
  return { nodes: jsonLdNodes(text), meta: metaTags(text), micro: microdata(text), title: pageTitle(text) };
}
