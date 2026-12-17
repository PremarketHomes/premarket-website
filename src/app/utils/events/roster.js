/**
 * Harcourts roster import for an event (e.g. Your Day 2027): parsing and validating an authorised agent roster.
 * Pure and client-safe, so the console previews exactly what the server will accept; the server re-validates every row
 * with these same functions and never trusts the browser's preview.
 *
 * Columns (header names are matched loosely; order doesn't matter):
 *   First name, Last name, Email, Office, Office city (optional), Country (AU/NZ), Mobile (optional),
 *   Entitlement (optional: sponsored campaigns for this agent, 1–5; blank = the event's per-agent limit)
 */

export const MAX_ROSTER_ROWS = 500;

const HEADERS = {
  firstName: ['first name', 'firstname', 'given name', 'first'],
  lastName: ['last name', 'lastname', 'surname', 'family name', 'last'],
  email: ['email', 'email address', 'e-mail'],
  officeName: ['office', 'office name', 'harcourts office', 'branch'],
  officeCity: ['office city', 'city', 'town', 'suburb', 'office town', 'location'],
  country: ['country'],
  mobile: ['mobile', 'phone', 'mobile number', 'phone number'],
  entitlement: ['entitlement', 'campaigns', 'sponsored campaigns', 'places'],
};

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

const cleanText = (v, max) => String(v ?? '')
  .normalize('NFKC')
  .replace(/[\u0000-\u001f\u007f<>{}\\^`|]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, max);

/** Splits CSV text into rows of cells (RFC 4180 quotes, CRLF or LF). Blank lines are dropped. */
export function splitCsv(text) {
  const rows = [];
  let row = []; let cell = ''; let quoted = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

/** Maps a header row to field names; null when the required columns aren't all there. */
export function mapHeaders(headerRow) {
  const map = {};
  (headerRow || []).forEach((h, i) => {
    const key = String(h || '').toLowerCase().replace(/[_*]/g, ' ').replace(/\s+/g, ' ').trim();
    for (const [field, names] of Object.entries(HEADERS)) if (map[field] === undefined && names.includes(key)) map[field] = i;
  });
  const required = ['firstName', 'lastName', 'email', 'officeName', 'country'];
  return required.every((f) => map[f] !== undefined) ? map : null;
}

/** "AU" | "NZ" | null, from "AU", "Australia", "nz", "New Zealand", "Aotearoa". */
export function rosterCountry(v) {
  const s = String(v || '').trim().toLowerCase();
  if (['au', 'aus', 'australia'].includes(s)) return 'AU';
  if (['nz', 'nzl', 'new zealand', 'aotearoa', 'aotearoa new zealand'].includes(s)) return 'NZ';
  return null;
}

/** One roster row → { value, errors } (errors keyed by field, plain English). Never throws. */
export function validateRosterRow(raw) {
  const value = {
    firstName: cleanText(raw?.firstName, 60),
    lastName: cleanText(raw?.lastName, 60),
    email: cleanText(raw?.email, 254).toLowerCase(),
    officeName: cleanText(raw?.officeName, 120),
    officeCity: cleanText(raw?.officeCity, 80),
    country: rosterCountry(raw?.country),
    mobile: String(raw?.mobile ?? '').replace(/[^\d+]/g, '').slice(0, 16),
    entitlement: null,
  };
  const errors = {};
  if (value.firstName.length < 1) errors.firstName = 'First name is missing.';
  if (value.lastName.length < 1) errors.lastName = 'Last name is missing.';
  if (!EMAIL_RE.test(value.email)) errors.email = 'Email address isn’t valid.';
  if (value.officeName.length < 2) errors.officeName = 'Office is missing.';
  if (!value.country) errors.country = 'Country must be AU or NZ.';
  if (value.mobile && (value.mobile.replace('+', '').length < 8 || value.mobile.replace('+', '').length > 15)) errors.mobile = 'Mobile number isn’t valid.';
  const ent = String(raw?.entitlement ?? '').trim();
  if (ent) {
    const n = Number(ent);
    // Optional cap on sponsored places held at once for this agent (blank = no individual limit, the default).
    if (Number.isInteger(n) && n >= 1 && n <= 100) value.entitlement = n;
    else errors.entitlement = 'Place limit must be a whole number from 1 to 100 (or blank for no limit).';
  }
  return { value, errors };
}

/**
 * CSV text → { rows: [{ line, value, errors }], fileError }. Rows repeating an earlier email are marked as duplicates;
 * the first one wins. `line` is the 1-based line in the file (the header is line 1).
 */
export function parseRoster(text) {
  const cells = splitCsv(text);
  if (cells.length < 2) return { rows: [], fileError: 'Add a header row and at least one agent.' };
  const map = mapHeaders(cells[0]);
  if (!map) return { rows: [], fileError: 'The header row needs these columns: First name, Last name, Email, Office, Country (Office city, Mobile and Entitlement are optional).' };
  if (cells.length - 1 > MAX_ROSTER_ROWS) return { rows: [], fileError: `Import at most ${MAX_ROSTER_ROWS} agents at a time.` };
  const seen = new Set();
  const rows = cells.slice(1).map((r, i) => {
    const raw = Object.fromEntries(Object.entries(map).map(([field, idx]) => [field, r[idx]]));
    const { value, errors } = validateRosterRow(raw);
    if (!errors.email) {
      if (seen.has(value.email)) errors.email = 'This email appears earlier in the file.';
      seen.add(value.email);
    }
    return { line: i + 2, value, errors };
  });
  return { rows, fileError: null };
}

/** A small, clearly synthetic sample roster for staging demonstrations (reserved .invalid domain: never deliverable). */
export const SAMPLE_ROSTER_CSV = [
  'First name,Last name,Email,Office,Office city,Country,Mobile,Entitlement',
  'Ava,Roster (synthetic),ava.roster@yourday-demo.invalid,Harcourts Demo Brisbane,Brisbane,AU,+61400000101,',
  'Noah,Roster (synthetic),noah.roster@yourday-demo.invalid,Harcourts Demo Sydney,Sydney,AU,+61400000102,',
  'Mia,Roster (synthetic),mia.roster@yourday-demo.invalid,Harcourts Demo Auckland,Auckland,NZ,+64210000103,',
].join('\n');
