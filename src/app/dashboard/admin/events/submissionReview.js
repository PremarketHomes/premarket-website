/**
 * The admin review of one Your Day property submission (docs/yourday/submissions-contract.md, AdminSubmission.review):
 * the editable form state, the `save { review }` payload, a live copy of the approval checklist and the opinion range.
 *
 * Pure and client-safe. The SERVER decides: its `checklist`, `blockers` and `canApprove` are what gate approval; the
 * local checklist here only gives live feedback while a reviewer edits (and builds the synthetic fixture).
 * Imported text is untrusted data: it is only ever placed in form fields and rendered as text.
 */

import { computePriceOpinionRange } from '../../../utils/priceOpinionRange';
import { PRICE_BASIS_SOURCES, SUBMISSION_STATUSES } from '../../../utils/events/submissions';
import { zoneForAddress, utcToZoned, zonedTimeToUtc } from './timeZones';

/** Premarket's property types; the campaign stores the 1-based code (as dashboard/add's homeTypes). */
export const PROPERTY_TYPES = ['House', 'Apartment', 'Villa', 'Townhouse', 'Acreage', 'Duplex', 'Land'];
const TYPE_ALIASES = {
  unit: 'Apartment', flat: 'Apartment', 'apartment / unit': 'Apartment', 'unit / apartment': 'Apartment', studio: 'Apartment',
  terrace: 'Townhouse', 'town house': 'Townhouse', 'semi-detached': 'Duplex', 'duplex / semi-detached': 'Duplex',
  'residential land': 'Land', section: 'Land', 'vacant land': 'Land', lifestyle: 'Acreage', rural: 'Acreage', 'acreage / semi-rural': 'Acreage',
};

/** "Unit" → "Apartment"; unknown → null (the reviewer picks one). */
export function normalisePropertyType(name) {
  const s = String(name || '').trim().toLowerCase();
  if (!s) return null;
  return PROPERTY_TYPES.find((t) => t.toLowerCase() === s) || TYPE_ALIASES[s] || null;
}
export const propertyTypeCode = (name) => {
  const i = PROPERTY_TYPES.indexOf(name);
  return i >= 0 ? i + 1 : null;
};

export const STATUS_LABEL = {
  received: 'Received', importing: 'Importing', review: 'In review', needs_info: 'Needs info', reserved: 'Reserved',
  waitlisted: 'Waitlisted', ready: 'Ready', rejected: 'Rejected', duplicate: 'Duplicate', withdrawn: 'Withdrawn', archived: 'Archived',
};
export const statusLabel = (s) => STATUS_LABEL[s] || String(s || '–');
export { SUBMISSION_STATUSES, PRICE_BASIS_SOURCES };

export const IMPORT_LABEL = { pending: 'Not started', running: 'Running', done: 'Imported', failed: 'Failed', manual: 'Manual entry' };

export const CHECKLIST_ITEMS = [
  ['agentEligible', 'Agent is an approved, activated participant'],
  ['address', 'Address complete'],
  ['country', 'Country set (and matches the agent’s participation)'],
  ['photos', 'At least one photo included'],
  ['priceBasis', 'Price basis entered and range reviewed against the rules'],
  ['auction', 'Auction details confirmed (or no auction)'],
  ['contentRights', 'Content reuse confirmed'],
];

const BLOCKER_COPY = {
  agentEligible: 'The agent is not an approved, activated participant.',
  address: 'Complete the property address (street and suburb or city).',
  country: 'Set the country: it must match the agent’s participation country.',
  photos: 'Include at least one photo.',
  priceBasis: 'Enter the price basis and its source, and confirm the range was reviewed against the price-indication and auction rules.',
  auction: 'Confirm the auction date, time and time zone (or that there is no auction).',
  contentRights: 'Confirm the listing text and photos may be reused for this campaign.',
};

const str = (v) => (v === null || v === undefined ? '' : String(v));
const numStr = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? String(v) : '');
const clean = (v) => {
  const s = String(v ?? '').trim();
  return s ? s : null;
};
const count = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 99 ? n : null;
};
const area = (v, unit) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? { value: n, unit } : null;
};
export const currencyFor = (country) => (country === 'NZ' ? 'NZD' : 'AUD');

/** Only https:// (and the fixture's same-site /…) images are shown; anything else is listed but not loaded. */
// (Same-site means a path: "//host/…" is another site, and ".." is never needed.)
export const safeImageUrl = (url) => {
  const s = String(url || '');
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return url;
  return /^\/[a-z0-9_-][a-z0-9/_.-]*$/i.test(s) && !s.includes('..') ? url : null;
};
/** Links (the original listing, campaign links): http(s), or a same-site path; opened with noopener noreferrer. */
export const safeLinkUrl = (url) => (/^https?:\/\/[^\s"'<>]+$/i.test(String(url || '')) || /^\/(?![/\\])[^\s"'<>]*$/.test(String(url || '')) ? url : null);

/** "12A/34 Example Street, Sampleville QLD 4217" from parts (NZ: "…, Suburb, City 1010"). */
export function formatAddress(a = {}, country) {
  const street = [a.streetNumber ? `${a.unitNumber ? `${a.unitNumber}/` : ''}${a.streetNumber}` : a.unitNumber, a.streetName].filter(Boolean).join(' ');
  const tail = country === 'NZ'
    ? [a.suburb, [a.city, a.postcode].filter(Boolean).join(' ')].filter(Boolean)
    : [[a.suburb || a.city, a.state, a.postcode].filter(Boolean).join(' ')];
  return [street, ...tail].filter(Boolean).join(', ');
}

/** The editable form state, from the saved review, falling back to what was imported. */
export function reviewFromSubmission(sub) {
  const r = sub?.review || {};
  const x = sub?.extracted || {};
  const a = { ...(x.address || {}), ...(r.address || {}) };
  const country = r.country || x.country || sub?.agent?.country || '';
  const pick = (k) => (r[k] !== undefined && r[k] !== null ? r[k] : x[k]);
  const photos = (r.photos?.length ? r.photos : (x.photos || []).map((p) => ({
    url: p.url, order: p.order, include: true, kind: p.kind || 'photo', origin: sub?.source === 'fixture' ? 'staging-fixture' : 'imported',
  }))).slice().sort((p, q) => (p.order ?? 0) - (q.order ?? 0)).map((p, i) => ({
    // `key` is a stable id for the list while it is reordered (never sent).
    key: `ph${i}`, url: p.url, order: p.order ?? 0, include: p.include !== false, kind: p.kind || 'photo', origin: p.origin || 'imported',
  }));

  const auction = r.auction !== undefined && r.auction !== null ? r.auction : (r.auctionConfirmed ? null : x.auction || null);
  const noAuction = !!r.auctionConfirmed && !r.auction;
  const tz = auction?.timeZone || zoneForAddress(country, a.state);
  const wall = auction?.at ? utcToZoned(auction.at, tz) : { date: '', time: '' };

  // The basis is the admin's: prefill only a single published amount (never a range or a guess).
  const basis = r.priceBasis || (x.price?.kind === 'fixed' && Number(x.price.amount) > 0 ? { amount: x.price.amount, source: 'published-price', note: '', rulesReviewed: false } : null);
  const land = pick('landSize');
  const floor = pick('floorArea');

  return {
    address: {
      unitNumber: str(a.unitNumber), streetNumber: str(a.streetNumber), streetName: str(a.streetName),
      suburb: str(a.suburb), city: str(a.city), state: str(a.state), postcode: str(a.postcode),
    },
    country,
    propertyType: normalisePropertyType(pick('propertyType')) || '',
    bedrooms: numStr(pick('bedrooms')),
    bathrooms: numStr(pick('bathrooms')),
    carSpaces: numStr(pick('carSpaces')),
    landSize: numStr(land?.value), landUnit: land?.unit === 'ha' ? 'ha' : 'm²',
    floorArea: numStr(floor?.value),
    headline: str(pick('headline')),
    description: str(pick('description')),
    photos,
    noAuction,
    auctionDate: wall.date, auctionTime: wall.time, auctionTimeZone: tz, auctionVenue: str(auction?.venue),
    auctionConfirmed: !!r.auctionConfirmed,
    priceAmount: numStr(basis?.amount), priceSource: basis?.source || '', priceNote: str(basis?.note), rulesReviewed: !!basis?.rulesReviewed,
    contentRightsConfirmed: !!r.contentRightsConfirmed, contentRightsNote: str(r.contentRightsNote),
  };
}

/** The opinion slider range buyers will see for a basis amount (base ± 25%, on the slider step), or null. */
export function rangeFor(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return null;
  return computePriceOpinionRange({ price: n });
}

/** The `save { review }` body from the form. Location is never edited here: it is carried over as imported. */
export function reviewPayload(form, sub) {
  const country = form.country === 'AU' || form.country === 'NZ' ? form.country : null;
  const parts = Object.fromEntries(Object.entries(form.address).map(([k, v]) => [k, clean(v)]));
  const amount = form.priceAmount === '' ? null : Number(form.priceAmount);
  const hasBasis = amount !== null || !!form.priceSource || !!clean(form.priceNote) || form.rulesReviewed;
  const at = form.noAuction ? null : zonedTimeToUtc(form.auctionDate, form.auctionTime, form.auctionTimeZone);
  const propertyType = PROPERTY_TYPES.includes(form.propertyType) ? form.propertyType : null;
  return {
    address: { formatted: formatAddress(parts, country) || null, ...parts },
    country,
    location: sub?.review?.location ?? sub?.extracted?.location ?? null,
    propertyType,
    propertyTypeCode: propertyTypeCode(propertyType),
    bedrooms: count(form.bedrooms),
    bathrooms: count(form.bathrooms),
    carSpaces: count(form.carSpaces),
    landSize: area(form.landSize, form.landUnit === 'ha' ? 'ha' : 'm²'),
    floorArea: area(form.floorArea, 'm²'),
    headline: clean(form.headline),
    description: clean(form.description),
    photos: form.photos.map((p, i) => ({ url: p.url, order: i, include: !!p.include, kind: p.kind || 'photo', origin: p.origin || 'imported' })),
    priceBasis: hasBasis ? {
      amount: Number.isFinite(amount) && amount > 0 ? amount : null,
      source: Object.prototype.hasOwnProperty.call(PRICE_BASIS_SOURCES, form.priceSource) ? form.priceSource : null,
      note: clean(form.priceNote),
      rulesReviewed: !!form.rulesReviewed,
    } : null,
    // "No auction" is { auction: null, auctionConfirmed: true }.
    auction: form.noAuction ? null : { at: at ? at.toISOString() : null, timeZone: form.auctionTimeZone || null, venue: clean(form.auctionVenue) },
    auctionConfirmed: !!form.auctionConfirmed,
    contentRightsConfirmed: !!form.contentRightsConfirmed,
    contentRightsNote: clean(form.contentRightsNote),
  };
}

/**
 * The approval checklist for a stored-shape review (what the server checks, minus agent eligibility, which only the
 * server knows). `agentCountry` (the agent's participation country) is matched when known.
 */
export function checklistFromReview(review, { agentCountry = null, agentEligible = true } = {}) {
  const r = review || {};
  const a = r.address || {};
  const b = r.priceBasis;
  const checklist = {
    agentEligible: !!agentEligible,
    address: !!(clean(a.streetName) && (clean(a.suburb) || clean(a.city))),
    country: (r.country === 'AU' || r.country === 'NZ') && (!agentCountry || agentCountry === r.country),
    photos: (r.photos || []).some((p) => p.include !== false && p.url),
    priceBasis: !!(b && Number(b.amount) > 0 && b.source && b.rulesReviewed && (b.source !== 'other' || clean(b.note))),
    auction: !!r.auctionConfirmed && (r.auction === null || r.auction === undefined || !!(r.auction.at && r.auction.timeZone)),
    contentRights: !!r.contentRightsConfirmed,
  };
  const blockers = CHECKLIST_ITEMS.filter(([k]) => !checklist[k]).map(([k]) => BLOCKER_COPY[k]);
  return { checklist, blockers, complete: blockers.length === 0 };
}

/** Which admin actions make sense from each state (the server re-checks every one). */
export function actionsFor(sub) {
  const s = sub?.status;
  if (!s || s === 'ready') return [];
  if (['rejected', 'duplicate', 'withdrawn', 'archived'].includes(s)) return ['reopen'];
  const held = sub.allocation?.status === 'reserved';
  return [
    'request-info',
    ...(!held && ['review', 'needs_info', 'waitlisted'].includes(s) ? ['reserve'] : []),
    ...(held ? ['release'] : []),
    'assign', 'reject', 'mark-duplicate', 'archive',
  ];
}

/** Statuses from which approve can be attempted (the server decides with `canApprove`). */
export const APPROVABLE = ['review', 'needs_info', 'reserved', 'waitlisted'];
export const canRunImport = (sub) => ['received', 'importing', 'review', 'needs_info', 'waitlisted', 'reserved'].includes(sub?.status)
  && sub?.import?.status !== 'running';

/** Rows newest first, filtered by a free-text search over agent (name, office), address and website. */
export function filterRows(rows, search) {
  const q = String(search || '').trim().toLowerCase();
  const sorted = [...(rows || [])].sort((p, q2) => String(q2.submittedAt || '').localeCompare(String(p.submittedAt || '')));
  if (!q) return sorted;
  return sorted.filter((s) => [s.address, s.host, s.url, s.agent?.name, s.agent?.office]
    .some((v) => String(v || '').toLowerCase().includes(q)));
}

/** "1 min 32 s" / "48 s" for a duration in ms (review and import times). */
export function fmtDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '–';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}

/** Move the photo at `index` by `delta` (-1 up, +1 down); orders are renumbered 0..n-1. */
export function movePhoto(photos, index, delta) {
  const to = index + delta;
  if (to < 0 || to >= photos.length) return photos;
  const next = photos.slice();
  const [p] = next.splice(index, 1);
  next.splice(to, 0, p);
  return next.map((ph, i) => ({ ...ph, order: i }));
}
