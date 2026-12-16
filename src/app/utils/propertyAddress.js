// Property address rules, shared by the browser (campaign create / edit) and the server (validation). Pure: the only
// import is the (pure) campaign country helper.
//
// Google Places ASSISTS address entry; it never decides it. Rules:
//   - a unit / apartment / townhouse number is never silently dropped, reversed or changed;
//   - a unit typed before picking a building-level suggestion is kept;
//   - when Google's suggestion conflicts with what was typed, the person confirms which is right (never guessed);
//   - any legitimate address can be entered manually (validated, no Google match required);
//   - the confirmed display address is kept separately from the building's coordinates.
//
// Country: every function takes the campaign's country explicitly ({ country } option, or `country` on the parts);
// absent means Australia, and Australian results are exactly as before New Zealand support. New Zealand addresses:
//   parts      unitNumber, streetNumber, streetName, suburb, city (town / city), state (the REGION, full name, e.g.
//              "Bay of Plenty"; never shortened), postcode (4 digits), country 'NZ'
//   display    "12 Example Street, Ponsonby, Auckland 1011, New Zealand" (the suburb is left out when it is the town)
//   Google     suburb = sublocality_level_1 || sublocality || locality; town / city = locality || postal_town ||
//              suburb; region = administrative_area_level_1 long_name matched to NZ_REGIONS (macrons, apostrophes,
//              "Region" / "District" and the older "Manawatu-Wanganui" spelling tolerated). UNVERIFIED against live
//              Google data for New Zealand (the Maps key cannot be called from development): anything missing or
//              unrecognised opens the manual form, prefilled, rather than being guessed.
import { normalizeCountry } from './campaignCountry';

export const AU_STATES = ['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA'];
export const NZ_REGIONS = [
  'Northland', 'Auckland', 'Waikato', 'Bay of Plenty', 'Gisborne', "Hawke's Bay", 'Taranaki', 'Manawatū-Whanganui', 'Wellington',
  'Tasman', 'Nelson', 'Marlborough', 'West Coast', 'Canterbury', 'Otago', 'Southland',
];
const isNZ = (country) => normalizeCountry(country) === 'NZ';
// "Manawatū-Whanganui" / "Manawatu-Whanganui Region" / "Hawke’s Bay" -> one key per region.
const regionKey = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/\b(region|district)\b/g, '').replace(/[^a-z]/g, '');
const NZ_REGION_BY_KEY = new Map([...NZ_REGIONS.map((r) => [regionKey(r), r]), ['manawatuwanganui', 'Manawatū-Whanganui']]);
/** The New Zealand region's canonical full name ("Hawke's Bay"), or '' when it is not one of NZ_REGIONS. */
export const nzRegion = (name) => NZ_REGION_BY_KEY.get(regionKey(name)) || '';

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

/**
 * The parts of a Google Places result (address_components), plus its own text, id and building coordinates.
 * `country` is the campaign's country (default Australia: exactly as before); `country` in the result is Google's own.
 */
export function parseGooglePlace(place, { country } = {}) {
  const comps = Array.isArray(place?.address_components) ? place.address_components : [];
  const get = (type, key = 'long_name') => comps.find((c) => (c.types || []).includes(type))?.[key] || '';
  const lat = typeof place?.geometry?.location?.lat === 'function' ? place.geometry.location.lat() : place?.geometry?.location?.lat;
  const lng = typeof place?.geometry?.location?.lng === 'function' ? place.geometry.location.lng() : place?.geometry?.location?.lng;
  if (isNZ(country)) {
    const suburb = clean(get('sublocality_level_1') || get('sublocality') || get('locality') || get('postal_town'), 80);
    return {
      unitNumber: clean(get('subpremise'), 8),
      streetNumber: clean(get('street_number'), 15),
      streetName: clean(get('route'), 80),
      suburb,
      city: clean(get('locality') || get('postal_town'), 80) || suburb,
      state: nzRegion(get('administrative_area_level_1')),
      postcode: clean(get('postal_code'), 4),
      country: get('country', 'short_name'),
      formatted: clean(place?.formatted_address, 300),
      placeId: clean(place?.place_id, 300) || null,
      location: Number.isFinite(lat) && Number.isFinite(lng) ? { latitude: lat, longitude: lng } : null,
    };
  }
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

// New Zealand: the suburb is only written when it differs from the town / city (rural addresses have just the town).
const nzSuburb = ({ suburb, city }) => (suburb && city && norm(suburb) !== norm(city) ? suburb : (!city ? suburb : ''));

/**
 * "Mermaid Beach QLD Australia": the suburb line campaigns already store as `address` (used for suburb-only display).
 * New Zealand (`country: 'NZ'` on the parts): "Ponsonby, Auckland, New Zealand".
 */
export const areaLine = ({ suburb, state, city, country }) => (isNZ(country)
  ? [nzSuburb({ suburb, city }), city, 'New Zealand'].filter(Boolean).join(', ')
  : [suburb, state, 'Australia'].filter(Boolean).join(' '));

/**
 * "7/2311 Gold Coast Highway, Mermaid Beach QLD 4218, Australia" from parts (unit always BEFORE the street number).
 * New Zealand (`country: 'NZ'` on the parts): "2/15 Example Road, Riccarton, Christchurch 8011, New Zealand".
 */
export function composeAddress({ unitNumber, streetNumber, streetName, suburb, state, postcode, city, country }) {
  const street = [unitNumber ? `${unitNumber}/${streetNumber}` : streetNumber, streetName].filter(Boolean).join(' ');
  if (isNZ(country)) {
    return [street, nzSuburb({ suburb, city }), [city, postcode].filter(Boolean).join(' '), 'New Zealand'].filter(Boolean).join(', ');
  }
  const locality = [suburb, state, postcode].filter(Boolean).join(' ');
  return [street, locality, 'Australia'].filter(Boolean).join(', ');
}

/**
 * The display address for a Google pick: Google's own text when nothing was added (so ordinary addresses look exactly as
 * before), or Google's text with the unit put in front of its street number, or a composed address.
 * New Zealand: Google's text is only used when it agrees with the parts (suburb and postcode in it); otherwise composed.
 */
export function displayAddressFor(parts, google) {
  if (isNZ(parts?.country)) {
    const g = google?.formatted || '';
    let shown = '';
    if (g && google && parts.streetNumber === google.streetNumber) {
      if (!parts.unitNumber && !google.unitNumber) shown = g;
      else if (parts.unitNumber && !google.unitNumber && g.startsWith(`${google.streetNumber} `)) shown = `${parts.unitNumber}/${g}`;
      else if (parts.unitNumber === google.unitNumber) shown = g;
    }
    return shown && displayAddressMatchesParts(shown, parts) ? shown : composeAddress(parts);
  }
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
 * `country`: the campaign's country (default Australia). `parts.country` is always that country ('AU' or 'NZ'); for
 * New Zealand the parts also carry `city`.
 */
export function reconcileSelection({ typed, place, country }) {
  const c = normalizeCountry(country);
  const g = typeof place?.formatted === 'string' && 'streetNumber' in place ? place : parseGooglePlace(place, { country: c });
  const t = parseTypedAddress(typed);
  const parts = { unitNumber: g.unitNumber, streetNumber: g.streetNumber, streetName: g.streetName, suburb: g.suburb, state: g.state, postcode: g.postcode, ...(c === 'NZ' ? { city: g.city || '' } : {}), country: c };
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

/**
 * Validates and cleans manually entered (or confirmed) parts. Returns { ok, parts, errors: {field: message} }.
 * `country`: the campaign's country, given explicitly (default Australia: exactly as before, and the parts carry no
 * country). New Zealand: the region must be one of NZ_REGIONS (kept as its full name), a 4-digit postcode and a town /
 * city are required, the suburb is optional (the town is used when there is none), and the parts carry country 'NZ'.
 */
export function validateAddressParts(input = {}, { country } = {}) {
  if (isNZ(country)) return validateNzAddressParts(input);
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

function validateNzAddressParts(input) {
  const city = clean(input.city, 80);
  const parts = {
    unitNumber: clean(input.unitNumber, 8),
    streetNumber: clean(input.streetNumber, 15).replace(/\s+/g, ''),
    streetName: clean(input.streetName, 80),
    suburb: clean(input.suburb, 80) || city,
    city,
    state: nzRegion(input.state) || clean(input.state, 40),
    postcode: clean(input.postcode, 4),
    country: 'NZ',
  };
  const errors = {};
  if (parts.unitNumber && !UNIT_RE.test(parts.unitNumber)) errors.unitNumber = 'Use letters and numbers only (e.g. 2 or 3B).';
  if (!STREET_NO_RE.test(parts.streetNumber)) errors.streetNumber = 'Enter the street number (e.g. 15, 12A or 9-13).';
  if (!NAME_RE.test(parts.streetName) || !HAS_LETTER.test(parts.streetName)) errors.streetName = 'Enter the street name.';
  if (parts.suburb && (!NAME_RE.test(parts.suburb) || !HAS_LETTER.test(parts.suburb))) errors.suburb = 'Enter the suburb.';
  if (!NAME_RE.test(parts.city) || !HAS_LETTER.test(parts.city)) errors.city = 'Enter the town or city.';
  if (!NZ_REGIONS.includes(parts.state)) errors.state = 'Choose the region.';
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
 * New Zealand (`country: 'NZ'`): "12 Example Street, Ponsonby, Auckland 1011, New Zealand" -> { …, suburb: 'Ponsonby',
 * city: 'Auckland', postcode: '1011', state: '' (the region is not part of a New Zealand display address) }.
 */
export function partsFromDisplayAddress(formatted, { country } = {}) {
  if (isNZ(country)) {
    const segs = clean(formatted, 300).split(',').map((s) => s.trim()).filter((s) => s && !/^new zealand$/i.test(s));
    const first = parseTypedAddress(segs[0] || '');
    const last = segs.length > 1 ? segs[segs.length - 1] : '';
    const m = last.match(/^(.*?)\s*(\d{4})$/);
    const city = m ? m[1].trim() : last;
    return {
      unitNumber: first.unit || '',
      streetNumber: first.streetNumber || '',
      streetName: first.rest || '',
      suburb: segs.length > 2 ? segs[segs.length - 2] : city,
      city,
      state: '',
      postcode: m?.[2] || '',
      country: 'NZ',
    };
  }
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
