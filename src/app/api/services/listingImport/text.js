/**
 * Untrusted-text handling for imported listing content. Everything that comes from a listing page is DATA: it is decoded,
 * stripped of all markup (scripts and styles removed with their content), cleaned of control characters, length-capped
 * and returned as plain text. Nothing here (or anywhere in the importer) interprets imported text as an instruction:
 * there is no AI step, and no imported value decides a status, a permission or an action.
 */

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', deg: '°', sup2: '²', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™', times: '×',
  eacute: 'é', egrave: 'è', aacute: 'á', amacr: 'ā', emacr: 'ē', imacr: 'ī', omacr: 'ō', umacr: 'ū',
};

/** Decodes HTML entities (named subset + numeric). Unknown named entities are left as-is (harmless text). */
export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,15});/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return ' ';
      return String.fromCodePoint(code);
    }
    const v = NAMED[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

// C0/C1 control characters except tab/newline, plus bidi overrides and zero-width characters.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

/**
 * Plain text from (possibly) HTML. `multiline` keeps paragraph / line breaks (for descriptions); otherwise one line.
 * Markup is removed, never rendered; scripts/styles/templates and their contents are dropped entirely.
 */
export function plainText(input, { max = 500, multiline = false } = {}) {
  if (input === null || input === undefined) return null;
  let s = String(input);
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(script|style|template|noscript|iframe|object|svg)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  s = s.replace(/<(script|style|template|noscript|iframe|object|svg)\b[^>]*>/gi, ' ');
  if (multiline) s = s.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, '\n');
  s = s.replace(/<[^>]*>/g, ' ');
  s = decodeEntities(s);
  // A second pass catches markup that was entity-encoded in the source (&lt;b&gt;): still only text afterwards.
  s = s.replace(/<[^>]*>/g, ' ');
  s = s.replace(CONTROL, ' ').normalize('NFKC');
  if (multiline) {
    s = s.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  } else {
    s = s.replace(/\s+/g, ' ').trim();
  }
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** A positive finite number from structured data ("3", 3, "3.0"), or null. Never parses free prose. */
export function toCount(v, { max = 100 } = {}) {
  if (v === null || v === undefined || v === '') return null;
  const raw = typeof v === 'object' ? (v.value ?? v['@value'] ?? null) : v;
  if (raw === null || raw === undefined) return null;
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  return Math.round(n * 2) / 2; // bathrooms can be 1.5
}

const MAX_URL = 1000;

/**
 * An absolute https URL (resolved against `base`), or null. Refuses other schemes (data:, javascript:, http:),
 * credentials in the URL, whitespace/quotes, and anything longer than campaigns accept.
 */
export function safeHttpsUrl(raw, base) {
  if (typeof raw !== 'string') return null;
  const t = decodeEntities(raw.trim());
  if (!t || t.length > MAX_URL * 2) return null;
  let u;
  try { u = base ? new URL(t, base) : new URL(t); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const s = u.toString();
  if (s.length > MAX_URL || /[\s"'<>]/.test(s)) return null;
  return s;
}

/** A tidy display string for a published price ("Auction", "$1,250,000", "Offers over $950k"). */
export const priceDisplay = (v) => plainText(v, { max: 120 });
