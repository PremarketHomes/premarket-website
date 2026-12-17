/**
 * Turns a page's structured data into the normalised listing (docs/yourday/submissions-contract.md). Rules:
 *   - only what the page publishes: nothing is guessed, estimated or derived from prose (no price, no price guide, no
 *     bedroom count read out of a description);
 *   - missing required fields are listed (`missing`) for Premarket's review, never filled in;
 *   - every value is plain text or a validated https URL (see text.js).
 */
import { plainText, toCount, safeHttpsUrl, priceDisplay } from './text';
import { hasType } from './structuredData';
import { partsFromDisplayAddress, parseTypedAddress, composeAddress, nzRegion, AU_STATES } from '../../../utils/propertyAddress';

const NZ_CITY_REGIONS = ['Auckland', 'Wellington', 'Nelson', 'Gisborne'];

/** Fields Premarket must have (or confirm) before a draft can be approved. 'headline' = a headline or a description. */
export const REQUIRED_FIELDS = Object.freeze(['address.formatted', 'country', 'photos', 'headline', 'bedrooms', 'bathrooms']);
export const MAX_PHOTOS = 60;

const first = (arr) => (Array.isArray(arr) ? arr.find((v) => v !== null && v !== undefined && v !== '') : arr) ?? null;
const asArray = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

const RESIDENCE_TYPES = ['Residence', 'SingleFamilyResidence', 'House', 'Apartment', 'Accommodation', 'Suite', 'ApartmentComplex', 'GatedResidenceCommunity', 'Place', 'LandmarksOrHistoricalBuildings'];
const LISTING_TYPES = ['RealEstateListing', 'Product', 'Offer', 'WebPage', 'ItemPage'];

const AU_TZ = { QLD: 'Australia/Brisbane', NSW: 'Australia/Sydney', ACT: 'Australia/Sydney', VIC: 'Australia/Melbourne', TAS: 'Australia/Hobart', SA: 'Australia/Adelaide', NT: 'Australia/Darwin', WA: 'Australia/Perth' };

/** The time zone of a property's location (country, then state). Null when the state is unknown in Australia. */
export function timeZoneFor(country, state) {
  if (country === 'NZ') return 'Pacific/Auckland';
  if (country === 'AU') return AU_TZ[String(state || '').toUpperCase()] || null;
  return null;
}

export function countryCode(v) {
  const s = String(typeof v === 'object' && v ? (v.name || v['@id'] || '') : v || '').trim().toLowerCase();
  if (['au', 'aus', 'australia'].includes(s)) return 'AU';
  if (['nz', 'nzl', 'new zealand', 'aotearoa new zealand', 'aotearoa'].includes(s)) return 'NZ';
  return null;
}

const auState = (v) => {
  const s = String(v || '').trim().toUpperCase();
  if (AU_STATES.includes(s)) return s;
  const map = { QUEENSLAND: 'QLD', 'NEW SOUTH WALES': 'NSW', VICTORIA: 'VIC', TASMANIA: 'TAS', 'SOUTH AUSTRALIA': 'SA', 'WESTERN AUSTRALIA': 'WA', 'NORTHERN TERRITORY': 'NT', 'AUSTRALIAN CAPITAL TERRITORY': 'ACT' };
  return map[s] || null;
};

/* ───────────── price (published text only) ───────────── */

const MONEY = /(?:NZ|A|AU)?\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|m|mil|million)?\b/gi;
function money(text) {
  const out = [];
  let m;
  MONEY.lastIndex = 0;
  while ((m = MONEY.exec(text)) && out.length < 4) {
    let n = Number(m[1].replace(/,/g, ''));
    const suf = (m[2] || '').toLowerCase();
    if (suf === 'k') n *= 1e3;
    if (suf === 'm' || suf === 'mil' || suf === 'million') n *= 1e6;
    if (Number.isFinite(n) && n >= 1000 && n <= 1e9) out.push(Math.round(n));
  }
  return out;
}

/**
 * { display, kind, amount?, low?, high? } from the price text a listing PUBLISHES. Amounts appear only when the text
 * itself contains them with a currency sign ("$1,250,000", "Offers over $950k", "$1.2m – $1.3m"). "Auction",
 * "Contact agent", "By negotiation", "Tender" carry no amount: none is ever inferred.
 */
export function parsePublishedPrice(text, { structuredAmount = null } = {}) {
  const display = priceDisplay(text);
  if (!display && !(structuredAmount >= 10000)) return { display: null, kind: 'unknown' };
  const t = display || '';
  let kind = 'unknown';
  if (/\bauction\b/i.test(t)) kind = 'auction';
  else if (/\btender\b|\bdeadline (?:sale|treaty)\b|\bexpressions? of interest\b|\bEOI\b/i.test(t)) kind = 'tender';
  else if (/\bnegotiation\b|\bBN\b/i.test(t)) kind = 'negotiation';
  else if (/\bcontact\b|\bP\.?O\.?A\b|price on application|enquire|price withheld|\bcall\b/i.test(t)) kind = 'contact';
  const amounts = money(t);
  const out = { display: display || null, kind };
  if (kind === 'unknown' || kind === 'contact') {
    if (amounts.length >= 2) Object.assign(out, { kind: 'range', low: Math.min(amounts[0], amounts[1]), high: Math.max(amounts[0], amounts[1]) });
    else if (amounts.length === 1 && /\b(over|from|above|offers? (?:over|above|from)|\+)\b|\+$/i.test(t)) Object.assign(out, { kind: 'range', low: amounts[0] });
    else if (amounts.length === 1) Object.assign(out, { kind: 'fixed', amount: amounts[0] });
    // A machine-readable Offer.price is published data, but placeholder values (0, 1, 999) are common: ignore them.
    else if (structuredAmount >= 10000 && !display) Object.assign(out, { kind: 'fixed', amount: Math.round(structuredAmount) });
  }
  return out;
}

/* ───────────── address ───────────── */

function addressFrom(postal, { country: hintCountry }) {
  if (!postal || typeof postal !== 'object') return { address: null, country: null };
  const country = countryCode(postal.addressCountry) || hintCountry || null;
  const street = plainText(postal.streetAddress, { max: 200 });
  const locality = plainText(postal.addressLocality, { max: 80 });
  const region = plainText(postal.addressRegion, { max: 80 });
  const postcode = plainText(postal.postalCode, { max: 10 });
  if (!street && !locality) return { address: null, country };
  const typed = street ? parseTypedAddress(street) : {};
  const parts = {
    unitNumber: typed.unit || null,
    streetNumber: typed.streetNumber || null,
    streetName: typed.rest || null,
    suburb: null, city: null, state: null,
    postcode: /^\d{4}$/.test(postcode || '') ? postcode : null,
  };
  if (country === 'NZ') {
    // NZ structured data: addressLocality is the suburb; addressRegion is the town/city or the region. A region name
    // that is also its main city (Auckland, Wellington, Nelson, Gisborne) is both; another region name leaves the
    // town/city unknown (for review) rather than guessed.
    const reg = nzRegion(region || '');
    parts.suburb = locality;
    parts.state = reg || null;
    parts.city = !reg ? (region || null) : (NZ_CITY_REGIONS.includes(reg) ? reg : null);
  } else {
    parts.suburb = locality;
    parts.state = auState(region);
  }
  const formatted = street
    ? composeAddress({ ...parts, suburb: parts.suburb || '', state: parts.state || '', city: parts.city || '', postcode: parts.postcode || '', country: country || 'AU' })
    : null;
  return { address: { formatted, ...parts }, country };
}

/* ───────────── people and events ───────────── */

function person(n) {
  if (!n || typeof n !== 'object') return null;
  const name = plainText(n.name || [n.givenName, n.familyName].filter(Boolean).join(' '), { max: 120 });
  if (!name) return null;
  const phone = plainText(first(asArray(n.telephone)), { max: 40 });
  const emailRaw = plainText(first(asArray(n.email)), { max: 200 });
  const email = emailRaw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw.replace(/^mailto:/i, '')) ? emailRaw.replace(/^mailto:/i, '') : null;
  return { name, phone: phone || null, email };
}

function isoOrNull(v) {
  if (typeof v !== 'string' || v.length > 40) return null;
  // Only full date-times with an explicit offset (or Z) are taken as instants; anything else stays display text.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(v.trim())) return null;
  const d = new Date(v.trim());
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const eventText = (n) => `${plainText(n.name, { max: 120 }) || ''} ${plainText(n.description, { max: 200 }) || ''}`;

function quantity(v) {
  const q = Array.isArray(v) ? v[0] : v;
  if (!q || typeof q !== 'object') return null;
  const value = Number(q.value);
  if (!Number.isFinite(value) || value <= 0 || value > 1e8) return null;
  const code = String(q.unitCode || q.unitText || '').toUpperCase();
  const unit = code === 'MTK' || /M2|M²|SQM|SQUARE MET/.test(code) ? 'm2'
    : code === 'HAR' || /HECTARE|^HA$/.test(code) ? 'ha'
      : code === 'ACR' || /ACRE/.test(code) ? 'acre'
        : code === 'FTK' || /SQ ?FT|SQUARE F/.test(code) ? 'sqft' : null;
  return unit ? { value, unit } : null;
}

function additionalProps(node) {
  const map = {};
  for (const p of asArray(node?.additionalProperty)) {
    if (!p || typeof p !== 'object') continue;
    const k = plainText(p.name || p.propertyID, { max: 60 });
    if (!k) continue;
    map[k.toLowerCase()] = p.value ?? p;
  }
  return map;
}

/* ───────────── the listing ───────────── */

/**
 * @param sd     readStructuredData(html)
 * @param ctx    { pageUrl, country (hint from the URL), sourceUrl, sourceListingId, source }
 * @returns { listing, missing, warnings, listingLike }
 */
export function normaliseListing(sd, ctx) {
  const warnings = [];
  const nodes = sd.nodes || [];
  const meta = sd.meta || {};
  const micro = sd.micro || {};
  const m1 = (k) => first(meta[k]);

  const listingNode = nodes.find((n) => hasType(n, 'RealEstateListing')) || null;
  const residence = (listingNode && [listingNode.about, listingNode.mainEntity, listingNode.itemOffered].flat().find((x) => x && typeof x === 'object'))
    || nodes.find((n) => hasType(n, ...RESIDENCE_TYPES) && (n.address || n.numberOfBedrooms || n.numberOfRooms))
    || null;
  const main = listingNode || nodes.find((n) => hasType(n, ...LISTING_TYPES) && (n.name || n.description)) || residence || {};
  const props = { ...additionalProps(residence), ...additionalProps(listingNode) };

  // Address and country
  const postal = (residence && residence.address) || (listingNode && listingNode.address) || nodes.find((n) => hasType(n, 'PostalAddress')) || null;
  let { address, country } = addressFrom(postal && typeof postal === 'object' ? postal : null, { country: null });
  if (!address) {
    const ogStreet = plainText(m1('og:street-address') || first(micro.streetAddress), { max: 200 });
    if (ogStreet) {
      ({ address, country } = addressFrom({
        streetAddress: ogStreet,
        addressLocality: m1('og:locality') || first(micro.addressLocality),
        addressRegion: m1('og:region') || first(micro.addressRegion),
        postalCode: m1('og:postal-code') || first(micro.postalCode),
        addressCountry: m1('og:country-name') || first(micro.addressCountry),
      }, { country: null }));
    }
  }
  if (country && ctx.country && country !== ctx.country) warnings.push(`The page says the property is in ${country === 'NZ' ? 'New Zealand' : 'Australia'}, but the link is for ${ctx.country === 'NZ' ? 'New Zealand' : 'Australia'}. Check the country.`);
  country = country || ctx.country || null;
  if (address?.formatted && country) {
    address.formatted = composeAddress({ ...address, suburb: address.suburb || '', state: address.state || '', city: address.city || '', postcode: address.postcode || '', country });
  }

  // Coordinates
  const geo = (residence && residence.geo) || (listingNode && listingNode.geo) || nodes.find((n) => hasType(n, 'GeoCoordinates')) || null;
  const lat = Number(geo?.latitude ?? m1('place:location:latitude') ?? m1('og:latitude'));
  const lng = Number(geo?.longitude ?? m1('place:location:longitude') ?? m1('og:longitude'));
  const location = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat, lng } : null;
  if (location && country === 'AU' && !(lat < -9 && lat > -45 && lng > 112 && lng < 155)) warnings.push('The coordinates are outside Australia: check the location.');
  if (location && country === 'NZ' && !(lat < -33 && lat > -48 && ((lng > 165 && lng < 179.9) || lng < -176))) warnings.push('The coordinates are outside New Zealand: check the location.');

  // Rooms and sizes (structured values only)
  const bedrooms = toCount(residence?.numberOfBedrooms ?? props.bedrooms ?? first(micro.numberOfBedrooms), { max: 50 });
  const bathrooms = toCount(residence?.numberOfBathroomsTotal ?? residence?.numberOfFullBathrooms ?? props.bathrooms ?? first(micro.numberOfBathroomsTotal), { max: 50 });
  const carSpaces = toCount(props['car spaces'] ?? props.parking ?? props['parking spaces'] ?? props.garages ?? props.carspaces, { max: 50 });
  const floorArea = quantity(residence?.floorSize) || quantity(props['floor area']) || quantity(props['building size']);
  const landSize = quantity(residence?.lotSize) || quantity(props['land size']) || quantity(props['land area']);
  const propertyType = plainText(props['property type'] || (residence ? [residence['@type']].flat().find((t) => t && !['Residence', 'Place', 'Accommodation'].includes(t)) : null), { max: 60 });

  // Text
  const headline = plainText(main.name || listingNode?.name || m1('og:title') || m1('twitter:title') || sd.title, { max: 200 });
  const description = plainText(main.description || listingNode?.description || residence?.description || m1('og:description') || m1('description'), { max: 10000, multiline: true });

  // Photos and floor plans, in page order, https only, de-duplicated
  const seen = new Set();
  const photos = [];
  const floorPlans = [];
  const pushImage = (raw, kind) => {
    const url = typeof raw === 'string' ? raw : (raw && typeof raw === 'object' ? (raw.contentUrl || raw.url) : null);
    const caption = raw && typeof raw === 'object' ? `${raw.name || ''} ${raw.caption || ''}` : '';
    const safe = safeHttpsUrl(url, ctx.pageUrl);
    if (!safe || seen.has(safe)) return;
    seen.add(safe);
    const isPlan = kind === 'floorplan' || /floor ?plan/i.test(caption);
    (isPlan ? floorPlans : photos).push(safe);
  };
  for (const img of asArray(listingNode?.image)) pushImage(img, 'photo');
  for (const img of asArray(residence?.image)) pushImage(img, 'photo');
  for (const img of asArray(residence?.photo)) pushImage(img, 'photo');
  for (const plan of asArray(residence?.accommodationFloorPlan)) for (const img of asArray(plan?.image || plan?.layoutImage)) pushImage(img, 'floorplan');
  if (photos.length === 0) for (const img of asArray(meta['og:image']).concat(asArray(meta['og:image:url']), asArray(meta['og:image:secure_url']))) pushImage(img, 'photo');
  if (photos.length > MAX_PHOTOS) warnings.push(`The listing has ${photos.length} photos; only the first ${MAX_PHOTOS} are kept.`);
  const photoList = photos.slice(0, MAX_PHOTOS).map((url, i) => ({ url, order: i, kind: 'photo' }));
  const planList = floorPlans.slice(0, 10).map((url, i) => ({ url, order: i, kind: 'floorplan' }));

  // People
  const agents = [];
  const agentNodes = [listingNode?.offeredBy, listingNode?.seller, listingNode?.broker, listingNode?.agent, main?.offers?.seller, ...asArray(main?.offers).map((o) => o?.offeredBy)].flat().filter(Boolean);
  for (const n of agentNodes) {
    if (hasType(n, 'Person')) { const p = person(n); if (p && !agents.some((a) => a.name === p.name)) agents.push(p); }
  }
  for (const n of nodes.filter((x) => hasType(x, 'Person') && (x.jobTitle || x.worksFor))) {
    const p = person(n); if (p && agents.length < 6 && !agents.some((a) => a.name === p.name)) agents.push(p);
  }
  const officeNode = nodes.find((n) => hasType(n, 'RealEstateAgent') && n.name)
    || [listingNode?.offeredBy, listingNode?.broker, listingNode?.seller].flat().find((n) => n && typeof n === 'object' && hasType(n, 'Organization', 'LocalBusiness') && n.name)
    || null;
  const office = officeNode ? { name: plainText(officeNode.name, { max: 120 }), phone: plainText(first(asArray(officeNode.telephone)), { max: 40 }) || null } : null;

  // Price (published only)
  const offer = [listingNode?.offers, main?.offers].flat().find((o) => o && typeof o === 'object') || null;
  const priceText = props.price ?? props['price display'] ?? props['price guide'] ?? offer?.description ?? offer?.priceSpecification?.description ?? null;
  const structuredAmount = Number(offer?.price ?? offer?.priceSpecification?.price);
  const price = parsePublishedPrice(typeof priceText === 'string' ? priceText : null, { structuredAmount: Number.isFinite(structuredAmount) ? structuredAmount : null });

  // Auction and inspections (events with full date-times only become instants)
  const tz = timeZoneFor(country, address?.state);
  const events = nodes.filter((n) => hasType(n, 'Event', 'SaleEvent'));
  const auctionNode = events.find((n) => /auction/i.test(eventText(n))) || null;
  const auction = auctionNode || price.kind === 'auction'
    ? {
      at: auctionNode ? isoOrNull(auctionNode.startDate) : null,
      timeZone: tz,
      venue: auctionNode ? plainText(typeof auctionNode.location === 'object' ? (auctionNode.location?.name || auctionNode.location?.address?.streetAddress) : auctionNode.location, { max: 200 }) : null,
      display: plainText(auctionNode?.description || auctionNode?.name || (price.kind === 'auction' ? price.display : null), { max: 200 }),
    }
    : null;
  if (auction && !auction.at) warnings.push('Auction date and time weren’t published in a machine-readable form: confirm them.');
  if (auction && !tz) warnings.push('The property’s state (and so the auction time zone) isn’t known: confirm it.');
  const inspections = events.filter((n) => /inspect|open home|open for inspection|viewing/i.test(eventText(n))).slice(0, 12).map((n) => ({
    start: isoOrNull(n.startDate), end: isoOrNull(n.endDate), display: plainText(n.name || n.description, { max: 120 }),
  })).filter((i) => i.start || i.display);

  const listing = {
    sourceUrl: ctx.sourceUrl || ctx.pageUrl || null,
    sourceListingId: ctx.sourceListingId || null,
    source: ctx.source || null,
    country,
    address,
    location,
    propertyType,
    bedrooms, bathrooms, carSpaces,
    landSize, floorArea,
    headline, description,
    photos: photoList,
    floorPlans: planList,
    agents,
    office: office?.name ? office : null,
    price,
    auction,
    inspections,
  };

  const missing = [];
  if (!address?.formatted) missing.push('address.formatted');
  if (!country) missing.push('country');
  if (photoList.length === 0) missing.push('photos');
  if (!headline && !description) missing.push('headline');
  if (bedrooms === null) missing.push('bedrooms');
  if (bathrooms === null) missing.push('bathrooms');
  if (address?.formatted && (!address.streetNumber || !address.suburb || !address.postcode)) warnings.push('Some address parts weren’t published separately: confirm the address.');
  if (!location) warnings.push('No coordinates were published: the map location will need checking.');
  if (price.kind === 'unknown') warnings.push('No price information was published.');

  const listingLike = !!(address?.formatted || listingNode || residence || (photoList.length && (headline || description) && (bedrooms !== null || bathrooms !== null)));
  return { listing, missing, warnings, listingLike };
}

/* ───────────── duplicate helpers ───────────── */

const STREET_TYPES = {
  STREET: 'ST', ROAD: 'RD', AVENUE: 'AVE', DRIVE: 'DR', COURT: 'CT', PLACE: 'PL', CRESCENT: 'CRES', TERRACE: 'TCE',
  PARADE: 'PDE', HIGHWAY: 'HWY', BOULEVARD: 'BLVD', CIRCUIT: 'CCT', CLOSE: 'CL', LANE: 'LANE', GROVE: 'GR', WAY: 'WAY',
  ESPLANADE: 'ESP', SQUARE: 'SQ', RISE: 'RISE', VIEW: 'VW',
};

/**
 * A comparison key for "is this the same property?" ('' when there's no street number to compare). Unit, street
 * number, street name (types abbreviated), suburb and postcode; case, punctuation and "Unit 7," vs "7/" ignored.
 */
export function addressKey(address) {
  const a = typeof address === 'string' ? { formatted: address } : (address || {});
  let unit = a.unitNumber || '';
  let num = a.streetNumber || '';
  let street = a.streetName || '';
  let suburb = a.suburb || '';
  let postcode = a.postcode || '';
  if (!num && a.formatted) {
    const country = /new zealand/i.test(a.formatted) ? 'NZ' : 'AU';
    const p = partsFromDisplayAddress(a.formatted, { country });
    unit = p.unitNumber; num = p.streetNumber; street = p.streetName; suburb = p.suburb; postcode = p.postcode;
  }
  if (!num) return '';
  const words = String(street).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).map((w) => STREET_TYPES[w] || w);
  const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return [norm(unit) ? `${norm(unit)}/${norm(num)}` : norm(num), words.join(' '), norm(suburb), norm(postcode)].join('|');
}
