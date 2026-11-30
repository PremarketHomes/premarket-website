// Property address rules, shared by the browser (campaign create / edit) and the server (validation). Pure: no imports.
//
// Google Places ASSISTS address entry; it never decides it. Rules:
//   - a unit / apartment / townhouse number is never silently dropped, reversed or changed;
//   - a unit typed before picking a building-level suggestion is kept;
//   - when Google's suggestion conflicts with what was typed, the person confirms which is right (never guessed);
//   - any legitimate address can be entered manually (validated, no Google match required);
//   - the confirmed display address is kept separately from the building's coordinates.

export const AU_STATES = ['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA'];

const clean = (v, max = 120) => String(v ?? '')
  .normalize('NFKC')
  .replace(/[\u0000-\u001f\u007f<>{}[\]\\^`|"]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, max);

const UNIT_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,7}$/;            // 7, 3B, G01, 12-14
const STREET_NO_RE = /^[0-9]{1,6}[A-Za-z]?(-[0-9]{1,6}[A-Za-z]?)?$/; // 2311, 12A, 9-13
const POSTCODE_RE = /^[0-9]{4}$/;
const NAME_RE = /^[\p{L}\p{M}0-9 .'’&()/-]{2,80}$/u;        // street names and suburbs (letters, digits, common punctuation)
const HAS_LETTER = /\p{L}/u;

const norm = (s) => String(s ?? '').trim().toUpperCase();

/** Pulls a leading unit and street number out of what someone typed ("7/2311 Gold Coast Highway", "Unit 7, 2311 …"). */
export function parseTypedAddress(text) {
  const t = clean(text, 200);
  let m = t.match(/^(?:unit|apartment|apt|townhouse|villa|flat|suite)\b\.?\s*([A-Za-z0-9-]{1,8})\s*[,/ ]\s*([0-9]{1,6}[A-Za-z]?(?:-[0-9]{1,6}[A-Za-z]?)?)\s+(.+)$/i);
  if (m) return { unit: m[1], streetNumber: m[2], rest: m[3] };
  // "7/2311 …", "3B/45 …", and the shorthand "u7/2311 …" (u only when a digit follows)
  m = t.match(/^(?:u(?=\d))?([A-Za-z0-9-]{1,8})\s*\/\s*([0-9]{1,6}[A-Za-z]?(?:-[0-9]{1,6}[A-Za-z]?)?)\s+(.+)$/i);
  if (m) return { unit: m[1], streetNumber: m[2], rest: m[3] };
  m = t.match(/^([0-9]{1,6}[A-Za-z]?(?:-[0-9]{1,6}[A-Za-z]?)?)\s+(.+)$/);
  if (m) return { unit: '', streetNumber: m[1], rest: m[2] };
  return { unit: '', streetNumber: '', rest: t };
}

/** The parts of a Google Places result (address_components), plus its own text, id and building coordinates. */
export function parseGooglePlace(place) {
  const comps = Array.isArray(place?.address_components) ? place.address_components : [];
  const get = (type, key = 'long_name') => comps.find((c) => (c.types || []).includes(type))?.[key] || '';
  const lat = typeof place?.geometry?.location?.lat === 'function' ? place.geometry.location.lat() : place?.geometry?.location?.lat;
  const lng = typeof place?.geometry?.location?.lng === 'function' ? place.geometry.location.lng() : place?.geometry?.location?.lng;
  return {
    unitNumber: clean(get('subpremise'), 8),
    streetNumber: clean(get('street_number'), 15),
    streetName: clean(get('route'), 80),
    suburb: clean(get('locality') || get('sublocality') || get('postal_town'), 80),
    state: clean(get('administrative_area_level_1', 'short_name'), 3).toUpperCase(),
    postcode: clean(get('postal_code'), 4),
    country: get('country', 'short_name'),
    formatted: clean(place?.formatted_address, 300),
    placeId: clean(place?.place_id, 300) || null,
    location: Number.isFinite(lat) && Number.isFinite(lng) ? { latitude: lat, longitude: lng } : null,
  };
}

/**
 * An imported (AgentBox) listing's street line. A unit always goes immediately before its street number ("7/2311 …"),
 * never as a loose "7 2311 …" that reads as a different address.
 */
export function importedStreet(listing = {}) {
  if (listing.streetAddress) return listing.streetAddress;
  const num = listing.unitNumber && listing.streetNumber ? `${listing.unitNumber}/${listing.streetNumber}` : (listing.unitNumber || listing.streetNumber);
  return [num, listing.streetName].filter(Boolean).join(' ');
}

/** "Mermaid Beach QLD Australia": the suburb line campaigns already store as `address` (used for suburb-only display). */
export const areaLine = ({ suburb, state }) => [suburb, state, 'Australia'].filter(Boolean).join(' ');

/** "7/2311 Gold Coast Highway, Mermaid Beach QLD 4218, Australia" from parts (unit always BEFORE the street number). */
export function composeAddress({ unitNumber, streetNumber, streetName, suburb, state, postcode }) {
  const street = [unitNumber ? `${unitNumber}/${streetNumber}` : streetNumber, streetName].filter(Boolean).join(' ');
  const locality = [suburb, state, postcode].filter(Boolean).join(' ');
  return [street, locality, 'Australia'].filter(Boolean).join(', ');
}

/**
 * The display address for a Google pick: Google's own text when nothing was added (so ordinary addresses look exactly as
 * before), or Google's text with the unit put in front of its street number, or a composed address.
 */
export function displayAddressFor(parts, google) {
  const g = google?.formatted || '';
  if (g && google && !parts.unitNumber && parts.streetNumber === google.streetNumber && !google.unitNumber) return g;
  if (g && google && parts.unitNumber && !google.unitNumber && parts.streetNumber === google.streetNumber && g.startsWith(`${google.streetNumber} `)) {
    return `${parts.unitNumber}/${g}`;
  }
  if (g && google && parts.unitNumber === google.unitNumber && parts.streetNumber === google.streetNumber) return g;
  return composeAddress(parts);
}

/**
 * Combines what was typed with the Google suggestion that was picked. Returns:
 *   parts      the address parts to use (Google's, plus a unit kept from what was typed)
 *   conflict   null, or { kind, typed: {unitNumber, streetNumber}, google: {unitNumber, streetNumber} } — must be confirmed
 *   keptUnit   the unit taken from what was typed (when Google's suggestion had none), for a short notice
 *   incomplete true when the suggestion is not a street address (no street number or street): enter it manually
 */
export function reconcileSelection({ typed, place }) {
  const g = typeof place?.formatted === 'string' && 'streetNumber' in place ? place : parseGooglePlace(place);
  const t = parseTypedAddress(typed);
  const parts = { unitNumber: g.unitNumber, streetNumber: g.streetNumber, streetName: g.streetName, suburb: g.suburb, state: g.state, postcode: g.postcode };
  const result = { google: g, parts, conflict: null, keptUnit: null, incomplete: !g.streetNumber || !g.streetName };
  if (result.incomplete) {
    if (t.streetNumber) { parts.streetNumber = t.streetNumber; parts.unitNumber = t.unit || parts.unitNumber; }
    return result;
  }
  const typedVersion = { unitNumber: t.unit || '', streetNumber: t.streetNumber || '' };
  const googleVersion = { unitNumber: g.unitNumber || '', streetNumber: g.streetNumber };
  if (!t.streetNumber) return result; // typed nothing number-like: nothing to compare
  if (g.unitNumber && t.unit && norm(t.unit) === norm(g.streetNumber) && norm(t.streetNumber) === norm(g.unitNumber)) {
    result.conflict = { kind: 'reversed', typed: typedVersion, google: googleVersion };
  } else if (norm(t.streetNumber) !== norm(g.streetNumber)) {
    result.conflict = { kind: 'street-number', typed: typedVersion, google: googleVersion };
  } else if (t.unit && !g.unitNumber) {
    parts.unitNumber = t.unit;
    result.keptUnit = t.unit;
  } else if (t.unit && g.unitNumber && norm(t.unit) !== norm(g.unitNumber)) {
    result.conflict = { kind: 'unit', typed: typedVersion, google: googleVersion };
  }
  return result;
}

/** Validates and cleans manually entered (or confirmed) parts. Returns { ok, parts, errors: {field: message} }. */
export function validateAddressParts(input = {}) {
  const parts = {
    unitNumber: clean(input.unitNumber, 8),
    streetNumber: clean(input.streetNumber, 15).replace(/\s+/g, ''),
    streetName: clean(input.streetName, 80),
    suburb: clean(input.suburb, 80),
    state: clean(input.state, 3).toUpperCase(),
    postcode: clean(input.postcode, 4),
  };
  const errors = {};
  if (parts.unitNumber && !UNIT_RE.test(parts.unitNumber)) errors.unitNumber = 'Use letters and numbers only (e.g. 7 or 3B).';
  if (!STREET_NO_RE.test(parts.streetNumber)) errors.streetNumber = 'Enter the street number (e.g. 2311, 12A or 9-13).';
  if (!NAME_RE.test(parts.streetName) || !HAS_LETTER.test(parts.streetName)) errors.streetName = 'Enter the street name.';
  if (!NAME_RE.test(parts.suburb) || !HAS_LETTER.test(parts.suburb)) errors.suburb = 'Enter the suburb.';
  if (!AU_STATES.includes(parts.state)) errors.state = 'Choose the state.';
  if (!POSTCODE_RE.test(parts.postcode)) errors.postcode = 'Enter the 4-digit postcode.';
  return { ok: Object.keys(errors).length === 0, parts, errors };
}

const STREET_TYPES = {
  ST: 'STREET', RD: 'ROAD', DR: 'DRIVE', AVE: 'AVENUE', AV: 'AVENUE', HWY: 'HIGHWAY', PDE: 'PARADE', BVD: 'BOULEVARD', BLVD: 'BOULEVARD',
  CT: 'COURT', CRES: 'CRESCENT', CR: 'CRESCENT', PL: 'PLACE', TCE: 'TERRACE', CCT: 'CIRCUIT', CL: 'CLOSE', ESP: 'ESPLANADE', LN: 'LANE',
  LA: 'LANE', WY: 'WAY', GR: 'GROVE', SQ: 'SQUARE', PKWY: 'PARKWAY', MWY: 'MOTORWAY', CNR: 'CORNER', TRL: 'TRAIL', BLV: 'BOULEVARD',
};
const normStreet = (s) => norm(s).replace(/[.,]/g, '').split(/\s+/).map((w) => STREET_TYPES[w] || w).join(' ');

/**
 * True when the BUILDING changes (street number, street, suburb or postcode), so its coordinates must be found again.
 * A unit change alone is not material: every unit shares the building's coordinates.
 */
export function addressMateriallyChanged(before = {}, after = {}) {
  return norm(before.streetNumber) !== norm(after.streetNumber)
    || normStreet(before.streetName) !== normStreet(after.streetName)
    || norm(before.suburb) !== norm(after.suburb)
    || norm(before.postcode) !== norm(after.postcode);
}

/**
 * Best-effort parts for an EXISTING campaign that only has a display address (older campaigns), e.g.
 * "2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia" -> { streetNumber: '2311', streetName: 'Gold Coast Hwy', … }.
 */
export function partsFromDisplayAddress(formatted) {
  const segs = clean(formatted, 300).split(',').map((s) => s.trim()).filter((s) => s && !/^australia$/i.test(s));
  const first = parseTypedAddress(segs[0] || '');
  const loc = (segs[1] || '').match(/^(.*?)\s+(ACT|NSW|NT|QLD|SA|TAS|VIC|WA)\s*(\d{4})?$/i);
  return {
    unitNumber: first.unit || '',
    streetNumber: first.streetNumber || '',
    streetName: first.rest || '',
    suburb: loc ? loc[1] : (segs[1] || ''),
    state: loc ? loc[2].toUpperCase() : '',
    postcode: loc?.[3] || '',
  };
}

/**
 * Server-side check that a display address agrees with its parts: the street number is in it, a unit comes immediately
 * before the street number ("7/2311"), and the suburb and postcode appear. Stops a reversed or unit-less address from
 * being saved against parts that say otherwise.
 */
export function displayAddressMatchesParts(formatted, parts) {
  const f = norm(formatted);
  if (!f || !parts?.streetNumber) return false;
  const sn = norm(parts.streetNumber);
  if (parts.unitNumber) {
    const u = norm(parts.unitNumber);
    if (!new RegExp(`(^|[\\s,])(UNIT\\s+)?${escapeRe(u)}\\s*[/,]?\\s*${escapeRe(sn)}\\b`).test(f) && !f.startsWith(`${u}/${sn}`)) return false;
  } else if (!new RegExp(`(^|[\\s,/])${escapeRe(sn)}\\b`).test(f)) return false;
  if (parts.suburb && !f.includes(norm(parts.suburb))) return false;
  if (parts.postcode && !f.includes(norm(parts.postcode))) return false;
  return true;
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
