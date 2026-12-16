/**
 * The ONLY view of a campaign that leaves the server for a buyer: the campaign page (/prop…, /p/…, /find-property),
 * its link-preview metadata and /api/public/campaign all go through toPublicCampaign().
 *
 * It is an ALLOWLIST. A field added to a property document later is private until it is deliberately added below.
 * Never in this view: vendor contact details (clientName / clientEmail / clientPhone), internal account ids other than
 * the selling agent's (managedByUid, createdByUid, termsAcceptedBy, archivedUserId, testCampaignBy…), billing, stats,
 * price history, integrations or any other operational field.
 *
 * "Suburb only" (showSuburbOnly) campaigns never carry the street address in this view: no formattedAddress, no street,
 * unit or street-number parts, no Google place id and no coordinates, and a title that repeats the street address is
 * replaced. The street address stays on the document, which only the listing agent, the office staff who manage it
 * (through the server) and superAdmins can read.
 *
 * Buyers reach a campaign only through its link: the property document itself is not readable by the public
 * (firestore.rules), so private campaigns cannot be listed or searched for.
 */

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' ? v : null));

// Plain buyer-facing fields, copied as they are when present.
const PLAIN_FIELDS = [
  'title', 'description', 'bedrooms', 'bathrooms', 'carSpaces', 'squareFootage', 'propertyType', 'listingStatus',
  'price', 'priceGuide', 'imageUrls', 'heroFocalPoint', 'videoUrl',
  // The selling agent's account and the assigned roster agent: needed to show the agent's public name, photo and
  // phone (/api/public/agent-profiles, /api/public/listing-agent), which the page displays anyway.
  'userId', 'agentId', 'agentName', 'agentAvatar',
  // Page behaviour: search-engine indexing (noindex for private / archived / hidden) and the suburb-only display.
  'visibility', 'archived', 'hidden', 'showSuburbOnly',
  // New Zealand campaigns only (money shown in NZD); absent on Australian campaigns.
  'country', 'currency',
];

// The first comma part of a full address when it is a street line ("12 Smith St", "4/21 Main Rd"), else ''.
function streetLine(formattedAddress) {
  const first = str(formattedAddress).split(',')[0].trim();
  return /^\s*\d|\//.test(first) ? first : '';
}

/** The suburb-level line for a suburb-only campaign ("Mermaid Beach QLD Australia"); never a street line. */
export function suburbLine(p = {}) {
  const street = streetLine(p.formattedAddress).toLowerCase();
  const looksLikeStreet = (s) => /^\s*\d/.test(s) || s.includes('/') || (street && s.toLowerCase().includes(street));
  const address = str(p.address);
  if (address && !looksLikeStreet(address)) return address;
  const parts = [str(p.suburb), str(p.state), str(p.postcode)].filter(Boolean).join(' ');
  if (parts && !looksLikeStreet(parts)) return parts;
  const locSuburb = str(p.location?.suburb);
  if (locSuburb && !looksLikeStreet(locSuburb)) return locSuburb;
  const fa = str(p.formattedAddress);
  if (fa.includes(',')) {
    const tail = fa.split(',').slice(1).map((s) => s.trim()).filter((s) => s && !/^(australia|new zealand)$/i.test(s)).join(', ');
    if (tail && !looksLikeStreet(tail)) return tail;
  }
  return null;
}

// A suburb-only campaign's title must not repeat its street address (imports default the title to the full address).
function safeTitle(p, suburb) {
  const title = str(p.title);
  if (!title) return title;
  const lower = title.toLowerCase();
  const street = streetLine(p.formattedAddress).toLowerCase();
  const streetName = str(p.streetName).toLowerCase();
  const streetNumber = str(p.streetNumber).toLowerCase();
  const repeatsStreet = (street && lower.includes(street))
    || (streetName && streetNumber && lower.includes(`${streetNumber} ${streetName}`));
  if (!repeatsStreet) return title;
  return suburb ? `Property in ${suburb}` : 'Pre-Market Property';
}

function pickPropertyJob(job) {
  if (!job || typeof job !== 'object') return undefined;
  const out = {};
  const data = job.property_data;
  if (data && typeof data === 'object') {
    const d = {};
    for (const k of ['land_size', 'property_type', 'year_built']) if (data[k] !== undefined) d[k] = data[k];
    if (Object.keys(d).length) out.property_data = d;
  }
  const est = job.price_estimate;
  if (est && typeof est === 'object') {
    const e = {};
    for (const k of ['low', 'mid', 'high']) if (num(est[k]) !== null) e[k] = est[k];
    if (Object.keys(e).length) out.price_estimate = e;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * The buyer-facing view of one campaign. `serialize` converts Firestore values (e.g. Timestamps) for JSON/React props.
 * Returns null for a missing document.
 */
export function toPublicCampaign(id, data, serialize = (v) => v) {
  if (!data || typeof data !== 'object') return null;
  const out = { id };
  for (const f of PLAIN_FIELDS) if (data[f] !== undefined) out[f] = serialize(data[f]);

  const ai = data.aiVideo;
  if (ai && typeof ai === 'object' && typeof ai.url === 'string') {
    out.aiVideo = { url: ai.url, ...(ai.active !== undefined ? { active: ai.active === true } : {}) };
  }
  const job = pickPropertyJob(data.propertyJob);
  if (job) out.propertyJob = job;

  if (data.showSuburbOnly === true) {
    const suburb = suburbLine(data);
    out.address = suburb;
    out.formattedAddress = null;
    if (out.title !== undefined) out.title = safeTitle(data, suburb);
  } else {
    if (data.address !== undefined) out.address = data.address;
    if (data.formattedAddress !== undefined) out.formattedAddress = data.formattedAddress;
    const loc = data.location;
    if (loc && typeof loc === 'object' && typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
      out.location = { latitude: loc.latitude, longitude: loc.longitude };
    }
  }
  return out;
}

// Firestore Timestamp → milliseconds; everything else unchanged (deeply), so the view is plain JSON.
export function serializeFirestoreValue(v) {
  if (v === null || v === undefined) return v;
  if (typeof v?.toMillis === 'function') return v.toMillis();
  if (Array.isArray(v)) return v.map(serializeFirestoreValue);
  if (typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = serializeFirestoreValue(x);
    return out;
  }
  return v;
}

// Every campaign id is a Firestore auto id (letters, digits, '_' or '-'); anything else is not looked up at all.
export const CAMPAIGN_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/** Server-side (Admin SDK) load of the buyer-facing view; null when the id is malformed or the campaign does not exist. */
export async function loadPublicCampaign(db, propertyId) {
  if (typeof propertyId !== 'string' || !CAMPAIGN_ID_PATTERN.test(propertyId)) return null;
  const snap = await db.collection('properties').doc(propertyId).get();
  if (!snap.exists) return null;
  return toPublicCampaign(snap.id, snap.data(), serializeFirestoreValue);
}
