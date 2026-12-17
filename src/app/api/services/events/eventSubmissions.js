/**
 * Your Day managed property submissions (contract: docs/yourday/submissions-contract.md).
 *
 * An approved agent submits the link to their existing online listing; Premarket imports it (automatically where the
 * source is authorised, otherwise by hand), reviews it, confirms a sponsored place and creates the campaign. Agents never
 * build Your Day campaigns themselves, and nothing imported is ever published without a Premarket review.
 *
 * Guarantees (all server-side):
 *   - one open submission per listing: `eventSubmissionKeys/{eventId}_{hash(listingKey)}` is created or taken over in
 *     the same transaction as the submission; a second submission of the same listing is recorded as `duplicate`
 *     (never imported, never given a place) and the agent is told nothing about who submitted it first;
 *   - at most one sponsored place per submission, through the place ledger (eventLedger.js), so never more than 100;
 *   - the campaign, its excluded billing record (A$199 value, $0 payable), its attribution, the redemption of the place
 *     and the submission becoming `ready` happen in ONE transaction (eventCampaignService.js);
 *   - every action is idempotent and audited; imported content is untrusted plain text, never used to decide anything.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { createHash, randomBytes } from 'node:crypto';
import {
  COLL, EventError, eventDefinition, effectiveConfig, participantDocId, auditEntry, loadEvent, participantLimit,
} from './eventStore';
import { reserveForSubmission, releaseAllocation, isLiveReservation, holdsPlace, PLACES, TX_ATTEMPTS } from './eventLedger';
import { createSponsoredCampaign } from './eventCampaignService';
import { sendEventEmailOnce, renderEventEmail } from './eventEmails';
import { publicOrigin } from './eventOrigin';
import { nextWebinarPublic, coachingView } from './eventCoaching';
import { getOrCreatePropNumbers } from '../shortLinkService';
import { propLinkUrl } from '../../../utils/shortLinks';
import { ManagedCampaignError, sanitizePropertyInput } from '../managedCampaignService';
import { computePriceOpinionRange } from '../../../utils/priceOpinionRange';
import { crmMessages } from '../../../utils/events/crmCopy';
import {
  OPEN_SUBMISSION_STATUSES, agentStatusOf, PRICE_BASIS_SOURCES, propertyTypeCodeFor, PROPERTY_TYPE_OPTIONS,
} from '../../../utils/events/submissions';
import { importListing, classifyListingUrl, persistListingPhotos } from '../listingImport';

const HOUR = 3600 * 1000;
const MAX_HISTORY = 30;
const IMPORT_LEASE_MS = 90 * 1000;
const MAX_IMPORT_ATTEMPTS = 3;
const MAX_PHOTOS = 40;
const COUNTRY_TZ = { AU: 'Australia/Brisbane', NZ: 'Pacific/Auckland' };

const historyWith = (prev, entry) => [...(Array.isArray(prev) ? prev : []), entry].slice(-MAX_HISTORY);
const clean = (v, max) => (typeof v === 'string' ? v.normalize('NFKC').replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, max) : '');
const cleanLine = (v, max) => clean(v, max).replace(/\s+/g, ' ');
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const iso = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null);
const intIn = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };
const isOpen = (s) => OPEN_SUBMISSION_STATUSES.includes(s?.status);

export const submissionKeyDocId = (eventId, listingKey) => `${eventId}_${sha(listingKey).slice(0, 40)}`;
export const addressKeyOf = (formatted) => String(formatted || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const refs = (db, eventId) => ({
  event: db.collection(COLL.events).doc(eventId),
  sub: (id) => db.collection(COLL.submissions).doc(id),
  key: (listingKey) => db.collection(COLL.submissionKeys).doc(submissionKeyDocId(eventId, listingKey)),
  participant: (uid) => db.collection(COLL.participants).doc(participantDocId(eventId, uid)),
  allocation: (id) => db.collection(COLL.allocations).doc(id),
  place: (id) => db.collection(PLACES).doc(id),
});

async function loadSubmission(db, eventId, submissionId) {
  if (typeof submissionId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(submissionId)) throw new EventError('Submission not found', 404, 'not-found');
  const snap = await refs(db, eventId).sub(submissionId).get();
  if (!snap.exists || snap.data().eventId !== eventId) throw new EventError('Submission not found', 404, 'not-found');
  return snap.data();
}

/* ─────────────────────────────── links ─────────────────────────────── */

/** { buyer, email, sms } absolute links for a prop number (the email and SMS links are attributed separately). */
export function campaignLinks(propNumber, origin = publicOrigin()) {
  if (!propNumber) return null;
  return { buyer: propLinkUrl(propNumber, origin), email: propLinkUrl(propNumber, origin, 'email'), sms: propLinkUrl(propNumber, origin, 'sms') };
}

/** The QR image (PNG, served by Premarket itself) for a campaign link. */
export const qrImageUrl = (eventId, propNumber, origin = publicOrigin()) => (propNumber ? `${origin}/api/events/${eventId}/qr/prop${propNumber}` : null);

/* ─────────────────────────────── review ─────────────────────────────── */

const numOrNull = (v, max = 50) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 10) / 10 : null; };

function sizeOrNull(v) {
  if (!v || typeof v !== 'object') return null;
  const value = Number(v.value);
  const unit = cleanLine(v.unit, 12);
  return Number.isFinite(value) && value > 0 && value < 1e7 && unit ? { value, unit } : null;
}

function locationOrNull(loc) {
  if (!loc || typeof loc !== 'object') return null;
  const latitude = Number(loc.latitude ?? loc.lat);
  const longitude = Number(loc.longitude ?? loc.lng);
  return Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && !(latitude === 0 && longitude === 0) ? { latitude, longitude } : null;
}

function validTz(tz) {
  if (typeof tz !== 'string' || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(tz)) return null;
  try { new Intl.DateTimeFormat('en-AU', { timeZone: tz }).format(0); return tz; } catch { return null; }
}

function cleanAddress(a = {}) {
  return {
    formatted: cleanLine(a.formatted, 300),
    unitNumber: cleanLine(a.unitNumber, 20),
    streetNumber: cleanLine(a.streetNumber, 20),
    streetName: cleanLine(a.streetName, 120),
    suburb: cleanLine(a.suburb, 80),
    city: cleanLine(a.city, 80),
    state: cleanLine(a.state, 40),
    postcode: cleanLine(a.postcode, 10),
  };
}

/** The review draft prepared from an imported listing (nothing is inferred; the price basis is always left empty). */
export function reviewDraftFrom(listing, { country = null, photos = [] } = {}) {
  const l = listing || {};
  const c = l.country === 'NZ' || l.country === 'AU' ? l.country : (country || null);
  return {
    address: cleanAddress(l.address || {}),
    country: c,
    location: locationOrNull(l.location),
    propertyType: cleanLine(l.propertyType, 60) || null,
    propertyTypeCode: propertyTypeCodeFor(l.propertyType),
    bedrooms: numOrNull(l.bedrooms), bathrooms: numOrNull(l.bathrooms), carSpaces: numOrNull(l.carSpaces),
    landSize: sizeOrNull(l.landSize), floorArea: sizeOrNull(l.floorArea),
    headline: clean(l.headline, 200), description: clean(l.description, 10000),
    photos: (photos || []).slice(0, MAX_PHOTOS).map((p, i) => ({
      url: p.url, order: i, include: (p.kind || 'photo') === 'photo', kind: p.kind === 'floorplan' ? 'floorplan' : 'photo', origin: p.origin || 'imported',
    })),
    listingStatus: 'on-market',
    priceBasis: null,
    opinionRange: null,
    auction: l.auction?.at && Number.isFinite(Date.parse(l.auction.at))
      ? { at: new Date(Date.parse(l.auction.at)).toISOString(), timeZone: validTz(l.auction.timeZone) || COUNTRY_TZ[c] || 'Australia/Brisbane', venue: cleanLine(l.auction.venue, 200) }
      : null,
    auctionConfirmed: false,
    contentRightsConfirmed: false,
    contentRightsNote: '',
    editedAtMs: null,
    editedBy: null,
  };
}

const emptyReview = (country) => reviewDraftFrom(null, { country });

/**
 * Validate the reviewer's edits (admin console "save"). Only known fields, each cleaned and bounded. Photos may be
 * reordered, included or left out; a photo not already on the submission must be an https link (an upload to
 * Premarket's own storage), recorded as 'uploaded'.
 */
export function sanitizeReview(input, existing) {
  const prev = existing || emptyReview(null);
  const r = input && typeof input === 'object' ? input : {};
  const out = { ...prev };
  if (r.address !== undefined) out.address = cleanAddress(r.address || {});
  if (r.country !== undefined) out.country = r.country === 'AU' || r.country === 'NZ' ? r.country : null;
  if (r.location !== undefined) out.location = locationOrNull(r.location);
  if (r.propertyTypeCode !== undefined) out.propertyTypeCode = PROPERTY_TYPE_OPTIONS.some((o) => o.code === r.propertyTypeCode) ? r.propertyTypeCode : null;
  for (const k of ['bedrooms', 'bathrooms', 'carSpaces']) if (r[k] !== undefined) out[k] = numOrNull(r[k]);
  for (const k of ['landSize', 'floorArea']) if (r[k] !== undefined) out[k] = sizeOrNull(r[k]);
  if (r.headline !== undefined) out.headline = clean(r.headline, 200);
  if (r.description !== undefined) out.description = clean(r.description, 10000);
  if (r.listingStatus !== undefined) out.listingStatus = r.listingStatus === 'premarket' ? 'premarket' : 'on-market';
  if (r.photos !== undefined) {
    if (!Array.isArray(r.photos) || r.photos.length > MAX_PHOTOS) throw new EventError(`At most ${MAX_PHOTOS} photos.`, 400, 'invalid-review');
    const known = new Map((prev.photos || []).map((p) => [p.url, p]));
    out.photos = r.photos.map((p, i) => {
      const url = typeof p?.url === 'string' ? p.url.trim() : '';
      const was = known.get(url);
      if (!was && !(/^https:\/\/[^\s"'<>]+$/.test(url) && url.length <= 1000)) throw new EventError('Photos must be https links.', 400, 'invalid-review');
      return { url, order: i, include: p.include !== false, kind: p.kind === 'floorplan' ? 'floorplan' : 'photo', origin: was?.origin || 'uploaded' };
    });
  }
  if (r.priceBasis !== undefined) {
    if (r.priceBasis === null) out.priceBasis = null;
    else {
      const amount = intIn(String(r.priceBasis.amount ?? '').replace(/[^0-9]/g, ''), 1000, 1e9);
      const source = Object.prototype.hasOwnProperty.call(PRICE_BASIS_SOURCES, r.priceBasis.source) ? r.priceBasis.source : null;
      out.priceBasis = { amount, source, note: clean(r.priceBasis.note, 300), rulesReviewed: r.priceBasis.rulesReviewed === true };
    }
  }
  if (r.auction !== undefined) {
    if (r.auction === null) out.auction = null;
    else {
      const at = Date.parse(r.auction.at);
      if (!Number.isFinite(at)) throw new EventError('Enter the auction date and time, or choose "No auction".', 400, 'invalid-review');
      const tz = validTz(r.auction.timeZone);
      if (!tz) throw new EventError('Choose the auction’s time zone.', 400, 'invalid-review');
      out.auction = { at: new Date(at).toISOString(), timeZone: tz, venue: cleanLine(r.auction.venue, 200) };
    }
  }
  if (r.auctionConfirmed !== undefined) out.auctionConfirmed = r.auctionConfirmed === true;
  if (r.contentRightsConfirmed !== undefined) out.contentRightsConfirmed = r.contentRightsConfirmed === true;
  if (r.contentRightsNote !== undefined) out.contentRightsNote = clean(r.contentRightsNote, 300);
  // Derived, never typed: the buyer opinion range is the confirmed price basis ± 25% (the platform's standard range).
  out.opinionRange = out.priceBasis?.amount ? (() => { const x = computePriceOpinionRange({ price: out.priceBasis.amount }); return x ? { min: x.min, max: x.max } : null; })() : null;
  return out;
}

/** The campaign the reviewed submission becomes (the same fields the Add Campaign wizard sends). */
export function buildCampaignInput(review) {
  const r = review || {};
  const a = r.address || {};
  const country = r.country === 'NZ' ? 'NZ' : 'AU';
  const area = [a.suburb, country === 'NZ' ? a.city : a.state].filter(Boolean).join(' ');
  const sq = [r.floorArea, r.landSize].find((x) => x && /m/i.test(x.unit) && !/ha/i.test(x.unit));
  return {
    address: area || a.formatted || '',
    formattedAddress: a.formatted || '',
    unitNumber: a.unitNumber || '', streetNumber: a.streetNumber || '', streetName: a.streetName || '',
    suburb: a.suburb || '', state: a.state || '', postcode: a.postcode || '',
    ...(country === 'NZ' ? { city: a.city || '' } : {}),
    addressSource: 'listing-import',
    locationSource: r.location ? 'listing-import' : 'none',
    location: r.location || null,
    bedrooms: r.bedrooms ?? null, bathrooms: r.bathrooms ?? null, carSpaces: r.carSpaces ?? null,
    description: r.description || '',
    imageUrls: (r.photos || []).filter((p) => p.include).sort((x, y) => x.order - y.order).map((p) => p.url),
    features: [],
    price: r.priceBasis?.amount ? String(r.priceBasis.amount) : '',
    squareFootage: sq ? String(Math.round(sq.value)) : '',
    title: r.headline || '',
    propertyType: r.propertyTypeCode ?? null,
    listingStatus: r.listingStatus === 'premarket' ? 'premarket' : 'on-market',
    showSuburbOnly: false,
    country,
  };
}

/** Pure: what still stands between this submission and a campaign. */
export function reviewChecklist(sub, part) {
  const r = sub?.review || null;
  const blockers = [];
  const agentEligible = !!part && part.status === 'approved';
  if (!agentEligible) blockers.push('The agent isn’t an approved Your Day participant.');
  if (!isOpen(sub)) blockers.push('This submission is closed.');
  if (sub?.status === 'importing') blockers.push('The import is still running.');
  if (!r) {
    blockers.push('Review the property details.');
    return { checklist: { agentEligible, address: false, country: false, photos: false, priceBasis: false, auction: false, contentRights: false }, blockers, canApprove: false };
  }
  const country = (r.country === 'AU' || r.country === 'NZ') && !!part && r.country === part.country;
  if (!r.country) blockers.push('Confirm the property’s country.');
  else if (part && r.country !== part.country) blockers.push(`The property is in ${r.country} but the agent takes part in ${part.country}.`);
  let address = false;
  if (!r.address?.formatted) blockers.push('Confirm the property address.');
  else {
    try { sanitizePropertyInput({ ...buildCampaignInput(r), price: '1', imageUrls: [] }, { trustedCountry: true }); address = true; } catch (e) {
      blockers.push(e instanceof ManagedCampaignError ? e.message : 'The address isn’t complete.');
    }
  }
  const included = (r.photos || []).filter((p) => p.include);
  const photos = included.length >= 1;
  if (!photos) blockers.push('Include at least one photo.');
  const pb = r.priceBasis;
  const priceBasis = !!pb && Number.isInteger(pb.amount) && pb.amount > 0 && !!pb.source && pb.rulesReviewed === true && (pb.source !== 'other' || !!pb.note);
  if (!pb?.amount) blockers.push('Enter the confirmed price basis for the opinion range (it is never taken from the listing automatically).');
  else if (!pb.source) blockers.push('Record where the price basis comes from.');
  else if (pb.source === 'other' && !pb.note) blockers.push('Explain the price basis in the note.');
  else if (pb.rulesReviewed !== true) blockers.push('Confirm the price basis meets the price-indication rules for this property.');
  const auction = r.auctionConfirmed === true;
  if (!auction) blockers.push('Confirm the auction details (or that there is no auction).');
  const contentRights = r.contentRightsConfirmed === true;
  if (!contentRights) blockers.push('Confirm Premarket may reuse this listing’s description and photos.');
  return { checklist: { agentEligible, address, country, photos, priceBasis, auction, contentRights }, blockers, canApprove: blockers.length === 0 };
}

/* ─────────────────────────────── views ─────────────────────────────── */

/** What the agent sees about their own submission (never who else submitted the same listing). */
export function agentSubmissionView(id, s, { origin = publicOrigin() } = {}) {
  const st = agentStatusOf(s);
  const links = s.status === 'ready' ? campaignLinks(s.campaignLinks?.propNumber, origin) : null;
  return {
    id,
    url: s.url,
    host: s.host || null,
    submittedAt: iso(s.submittedAtMs),
    status: s.status,
    agentStatus: st,
    address: s.review?.address?.formatted || s.extracted?.address?.formatted || null,
    infoRequest: s.infoRequest ? { message: s.infoRequest.message, at: iso(s.infoRequest.atMs) } : null,
    reply: s.reply ? { message: s.reply.message, at: iso(s.reply.atMs) } : null,
    canReply: s.status === 'needs_info',
    canWithdraw: isOpen(s),
    campaign: s.status === 'ready' && s.propertyId ? {
      propertyId: s.propertyId,
      buyerUrl: `/find-property?propertyId=${encodeURIComponent(s.propertyId)}`,
      links,
    } : null,
  };
}

function importView(imp) {
  const i = imp || {};
  return {
    status: i.status || 'pending', attempts: i.attempts || 0, durationMs: i.durationMs ?? null,
    error: i.error || null, adapter: i.adapter || null, fetchedAt: iso(i.fetchedAtMs),
    missing: Array.isArray(i.missing) ? i.missing : [], warnings: Array.isArray(i.warnings) ? i.warnings : [],
  };
}

/** Premarket's full view of a submission (admin console). */
export function adminSubmissionView(id, s, { part = null, user = null, allocation = null, nowMs = Date.now(), origin = publicOrigin() } = {}) {
  const { checklist, blockers, canApprove } = reviewChecklist(s, part);
  return {
    ...agentSubmissionView(id, s, { origin }),
    uid: s.uid,
    agent: {
      name: user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || null : null,
      email: user?.email || null,
      office: part?.declaredOffice?.name || null,
      country: part?.country || s.country || null,
    },
    submittedBy: s.submittedBy || null,
    note: s.note || '',
    source: s.source || 'other',
    sourceListingId: s.sourceListingId || null,
    authorisedSource: s.authorisedSource === true,
    duplicateOf: s.duplicateOf || null,
    possibleDuplicates: Array.isArray(s.possibleDuplicates) ? s.possibleDuplicates : [],
    import: importView(s.import),
    extracted: s.extracted || null,
    review: s.review || null,
    allocation: allocation ? {
      id: s.allocationId,
      status: allocation.status === 'reserved' && !isLiveReservation(allocation, nowMs) ? 'expired' : allocation.status,
      expiresAt: iso(allocation.expiresAtMs),
    } : null,
    propertyId: s.propertyId || null,
    readyAt: iso(s.readyAtMs),
    reviewDurationMs: s.reviewDurationMs ?? null,
    checklist,
    blockers,
    canApprove,
    history: (s.statusHistory || []).map((h) => ({ at: iso(h.at), status: h.status || null, action: h.action || null, by: h.by || null, note: h.note || null })),
  };
}

const adminRow = (id, s, { user, part, nowMs }) => ({
  id,
  status: s.status,
  agentStatus: agentStatusOf(s),
  url: s.url,
  host: s.host || null,
  address: s.review?.address?.formatted || s.extracted?.address?.formatted || null,
  country: s.review?.country || s.country || null,
  agent: { uid: s.uid, name: user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || null : null, office: part?.declaredOffice?.name || null },
  submittedAt: iso(s.submittedAtMs),
  updatedAt: iso(s.updatedAtMs),
  importStatus: s.import?.status || 'pending',
  missing: Array.isArray(s.import?.missing) ? s.import.missing.length : 0,
  canApprove: reviewChecklist(s, part).canApprove,
  propertyId: s.propertyId || null,
  waitlistedAt: iso(s.waitlistedAtMs),
  reservedUntil: s.status === 'reserved' ? iso(s.reservedUntilMs) : null,
  duplicateOf: s.duplicateOf || null,
  possibleDuplicates: Array.isArray(s.possibleDuplicates) ? s.possibleDuplicates.length : 0,
});

/* ─────────────────────────────── create ─────────────────────────────── */

/**
 * Record a property submission. `submittedBy` = { uid, role: 'agent' | 'superAdmin' }. Idempotent per agent + listing.
 * Returns { submission (raw), id, created, existing, duplicate }.
 */
export async function createSubmission(db, { eventId, uid, url, note = '', submittedBy, confirmAuthorised = false, nowMs = Date.now(), env = process.env }) {
  const def = eventDefinition(eventId);
  const r = refs(db, eventId);
  const byAgent = submittedBy?.role !== 'superAdmin';
  if (byAgent && confirmAuthorised !== true) throw new EventError('Please confirm you’re the listing agent and authorised to submit this property.', 400, 'confirm-required');
  if (typeof url !== 'string' || !url.trim() || url.length > 2000) throw new EventError('Paste the link to the property’s online listing.', 400, 'invalid-url');
  const cls = classifyListingUrl(url.trim(), env);
  if (!cls.ok) {
    const msg = {
      'https-only': 'The listing link must start with https://.',
      'not-a-sale-listing': 'That link isn’t a property for sale. Paste the link to the sale listing.',
      'not-a-listing-page': 'That link isn’t a single property listing. Open the property and copy its link.',
    }[cls.reason] || 'That doesn’t look like a property listing link.';
    throw new EventError(msg, 400, cls.reason === 'unsupported-url' ? 'unsupported-url' : 'invalid-url');
  }

  const [eventSnap, partSnap, mine] = await Promise.all([
    r.event.get(), r.participant(uid).get(),
    db.collection(COLL.submissions).where('eventId', '==', eventId).where('uid', '==', uid).get(),
  ]);
  const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
  if (config.status !== 'open') throw new EventError('Property submissions aren’t open right now.', 409, 'event-closed');
  const part = partSnap.exists ? partSnap.data() : null;
  if (part?.status === 'invited') throw new EventError('Activate your Your Day account first.', 403, 'not-activated');
  if (!part || part.status !== 'approved') throw new EventError('Your Your Day participation must be approved first.', 403, 'not-approved');

  // Same agent, same listing, still open (or already a campaign): the existing submission, unchanged.
  const same = mine.docs.find((d) => d.data().listingKeyHash === sha(cls.listingKey) && (isOpen(d.data()) || d.data().status === 'ready'));
  if (same) return { id: same.id, submission: same.data(), created: false, existing: true, duplicate: false };
  // Same agent, same listing, already recorded as a duplicate of someone else's (still open) submission: that record
  // again, so repeated pastes don't fill the queue.
  const dupe = mine.docs.find((d) => d.data().listingKeyHash === sha(cls.listingKey) && d.data().status === 'duplicate');
  if (dupe && dupe.data().duplicateOf) {
    const orig = await r.sub(dupe.data().duplicateOf).get();
    if (orig.exists && (isOpen(orig.data()) || orig.data().status === 'ready')) return { id: dupe.id, submission: dupe.data(), created: false, existing: true, duplicate: true };
  }
  if (byAgent) {
    const lim = config.submissions || {};
    const today = mine.docs.filter((d) => d.data().submittedBy?.role !== 'superAdmin' && Number(d.data().submittedAtMs) > nowMs - 24 * HOUR).length;
    const open = mine.docs.filter((d) => isOpen(d.data())).length;
    if (today >= (lim.maxPerAgentPerDay || 20)) throw new EventError('You’ve submitted a lot of properties today. Please try again tomorrow, or contact us.', 429, 'too-many');
    if (open >= (lim.maxOpenPerAgent || 50)) throw new EventError('You have many properties being prepared. Please wait for some to be ready, or contact us.', 429, 'too-many');
  }

  const id = randomBytes(12).toString('hex');
  const subRef = r.sub(id);
  const keyRef = r.key(cls.listingKey);
  const host = (() => { try { return new URL(cls.normalizedUrl).hostname; } catch { return null; } })();
  const result = await db.runTransaction(async (tx) => {
    const keySnap = await tx.get(keyRef);
    const holderRef = keySnap.exists && keySnap.data().submissionId ? r.sub(keySnap.data().submissionId) : null;
    const holder = holderRef ? await tx.get(holderRef) : null;
    const h = holder?.exists ? holder.data() : null;
    if (h && h.uid === uid && (isOpen(h) || h.status === 'ready')) return { id: holder.id, submission: h, created: false, existing: true, duplicate: false };
    const duplicateOf = h && (isOpen(h) || h.status === 'ready') ? holder.id : null;
    const status = duplicateOf ? 'duplicate' : 'received';
    const record = {
      eventId, uid,
      url: cls.normalizedUrl, host,
      source: cls.source || 'other',
      sourceListingId: cls.sourceListingId || null,
      authorisedSource: cls.authorised === true,
      listingKeyHash: sha(cls.listingKey),
      country: part.country,
      note: clean(note, 500),
      submittedBy: { uid: submittedBy?.uid || uid, role: byAgent ? 'agent' : 'superAdmin' },
      submittedAtMs: nowMs, updatedAtMs: nowMs,
      status, duplicateOf,
      import: { status: duplicateOf ? 'skipped' : 'pending', attempts: 0 },
      extracted: null, review: null,
      allocationId: null, propertyId: null,
      infoRequest: null, reply: null,
      statusHistory: [{ at: nowMs, status, by: submittedBy?.uid || uid, note: duplicateOf ? 'already-submitted' : null }],
    };
    tx.create(subRef, record);
    if (!duplicateOf) tx.set(keyRef, { eventId, submissionId: id, uid, updatedAtMs: nowMs });
    auditEntry(db, { eventId, action: duplicateOf ? 'submission.duplicate' : 'submission.received', actorUid: submittedBy?.uid || uid, actorRole: byAgent ? 'agent' : 'superAdmin', target: { uid, submissionId: id }, detail: { host, source: record.source, duplicateOf } }, tx);
    return { id, submission: record, created: true, existing: false, duplicate: !!duplicateOf };
  });
  return result;
}

/* ─────────────────────────────── import ─────────────────────────────── */

function boundedListing(listing) {
  // Plain data only, bounded in size (imported content is untrusted).
  const l = JSON.parse(JSON.stringify(listing || {}));
  if (typeof l.description === 'string') l.description = l.description.slice(0, 10000);
  if (Array.isArray(l.photos)) l.photos = l.photos.slice(0, MAX_PHOTOS);
  if (Array.isArray(l.floorPlans)) l.floorPlans = l.floorPlans.slice(0, 10);
  if (Array.isArray(l.inspections)) l.inspections = l.inspections.slice(0, 10);
  if (Array.isArray(l.agents)) l.agents = l.agents.slice(0, 4);
  const size = JSON.stringify(l).length;
  if (size > 150000) { l.description = (l.description || '').slice(0, 2000); }
  return l;
}

async function findPossibleDuplicates(db, { eventId, submissionId, formatted }) {
  const key = addressKeyOf(formatted);
  if (!key) return [];
  const out = [];
  const [subs, props] = await Promise.all([
    db.collection(COLL.submissions).where('eventId', '==', eventId).where('addressKey', '==', key).limit(5).get(),
    db.collection('properties').where('formattedAddress', '==', formatted).limit(3).get(),
  ]);
  subs.docs.filter((d) => d.id !== submissionId && d.data().status !== 'duplicate').forEach((d) => out.push({ kind: 'submission', id: d.id, reason: `Same address (${d.data().status})` }));
  props.docs.forEach((d) => out.push({ kind: 'campaign', id: d.id, reason: d.data().active === false ? 'An earlier Premarket campaign at this address (inactive)' : 'An existing Premarket campaign at this address' }));
  return out.slice(0, 6);
}

/**
 * Run (or retry) the import of one submission. A lease stops two runs at once; a stale result (the submission moved on
 * meanwhile) is discarded. Never throws for an import problem: the submission falls back to manual preparation.
 * Returns { outcome: 'done'|'manual'|'failed'|'skipped', reason? }.
 */
export async function runImport(db, { eventId, submissionId, actorUid = 'system', nowMs = Date.now(), env = process.env, importer = importListing, photoStore = persistListingPhotos, force = false }) {
  const r = refs(db, eventId);
  const subRef = r.sub(submissionId);
  const lease = await db.runTransaction(async (tx) => {
    const snap = await tx.get(subRef);
    if (!snap.exists || snap.data().eventId !== eventId) throw new EventError('Submission not found', 404, 'not-found');
    const s = snap.data();
    if (!['received', 'importing', 'review', 'needs_info'].includes(s.status)) return { skip: 'status' };
    const imp = s.import || {};
    if (imp.status === 'running' && Number(imp.leaseUntilMs) > nowMs) return { skip: 'running' };
    if (!force && imp.status === 'done') return { skip: 'done' };
    const attempt = (imp.attempts || 0) + 1;
    const prevStatus = s.status === 'importing' ? (imp.prevStatus || 'review') : s.status;
    tx.update(subRef, {
      status: prevStatus === 'needs_info' ? 'needs_info' : 'importing',
      import: { ...imp, status: 'running', attempts: attempt, leaseUntilMs: nowMs + IMPORT_LEASE_MS, startedAtMs: nowMs, prevStatus },
      updatedAtMs: nowMs,
    });
    return { attempt, s, prevStatus };
  });
  if (lease.skip) return { outcome: 'skipped', reason: lease.skip };
  const { attempt, s, prevStatus } = lease;

  const started = Date.now();
  let res;
  try { res = await importer(s.url, { env, assetOrigin: publicOrigin(env) }); } catch (e) { res = { ok: false, code: 'import-error', message: 'The import failed unexpectedly.', retryable: true }; console.error('listing import error', submissionId, e?.message); }
  let photos = [];
  const warnings = res.ok ? [...(res.warnings || [])] : [];
  if (res.ok) {
    const all = [...(res.listing?.photos || []), ...(res.listing?.floorPlans || [])];
    if (all.length) {
      try {
        const stored = await photoStore({ photos: all, source: res.listing?.source || s.source, keyPrefix: submissionId, env, assetOrigin: publicOrigin(env) });
        if (stored.ok) { photos = stored.photos; warnings.push(...(stored.warnings || [])); } else warnings.push(stored.message || 'Photos weren’t copied.');
      } catch (e) { warnings.push('Photos couldn’t be copied.'); console.error('listing photos error', submissionId, e?.message); }
    }
  }
  const durationMs = Date.now() - started;
  const listing = res.ok ? boundedListing(res.listing) : null;
  const possibleDuplicates = listing?.address?.formatted ? await findPossibleDuplicates(db, { eventId, submissionId, formatted: listing.address.formatted }).catch(() => []) : [];
  const part = (await r.participant(s.uid).get()).data() || null;

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(subRef);
    const cur = snap.data();
    if (cur?.import?.status !== 'running' || cur.import.attempts !== attempt) return { outcome: 'skipped', reason: 'stale' };
    const back = prevStatus === 'needs_info' ? 'needs_info' : 'review';
    const base = { attempts: attempt, durationMs, leaseUntilMs: null, finishedAtMs: Date.now(), prevStatus: null };
    let update;
    let outcome;
    if (res.ok) {
      outcome = 'done';
      const draft = reviewDraftFrom(listing, { country: part?.country || cur.country, photos });
      update = {
        extracted: listing,
        import: { ...base, status: 'done', adapter: res.adapter || listing.source || null, fetchedAtMs: Date.now(), missing: res.missing || [], warnings: warnings.slice(0, 20), error: null },
        // Never overwrite a reviewer's edits: a re-import refreshes the extracted copy shown side by side.
        review: cur.review?.editedAtMs ? cur.review : draft,
        addressKey: addressKeyOf(listing.address?.formatted),
        possibleDuplicates,
      };
    } else {
      const manual = !res.retryable || attempt >= MAX_IMPORT_ATTEMPTS;
      outcome = manual ? 'manual' : 'failed';
      update = {
        import: { ...base, status: manual ? 'manual' : 'failed', error: { code: res.code || 'failed', message: clean(res.message, 300) }, missing: [], warnings: [], nextAttemptAtMs: manual ? null : Date.now() + 2 ** attempt * 5 * 60 * 1000 },
        review: cur.review || emptyReview(part?.country || cur.country),
      };
    }
    tx.update(subRef, {
      ...update,
      status: back,
      updatedAtMs: Date.now(),
      statusHistory: historyWith(cur.statusHistory, { at: Date.now(), action: `import.${outcome}`, by: actorUid, note: res.ok ? null : res.code || null }),
    });
    auditEntry(db, { eventId, action: `submission.import.${outcome}`, actorUid, actorRole: actorUid === 'system' ? 'system' : 'superAdmin', target: { uid: cur.uid, submissionId }, detail: { durationMs, attempt, adapter: res.adapter || null, code: res.ok ? null : res.code || null, missing: res.ok ? (res.missing || []).length : null } }, tx);
    return { outcome, durationMs, code: res.ok ? null : res.code };
  });
}

/** Retry imports that failed with a temporary problem, and pick up any that were never started (maintenance job). */
export async function retryPendingImports(db, { eventId, nowMs = Date.now(), max = 10 }) {
  const snap = await db.collection(COLL.submissions).where('eventId', '==', eventId).where('status', 'in', ['received', 'importing', 'review']).get();
  const due = snap.docs.filter((d) => {
    const i = d.data().import || {};
    if (i.status === 'pending') return true;
    if (i.status === 'failed') return Number(i.nextAttemptAtMs || 0) <= nowMs;
    return i.status === 'running' && Number(i.leaseUntilMs) <= nowMs; // a run that died part-way
  }).slice(0, max);
  const results = [];
  for (const d of due) results.push(await runImport(db, { eventId, submissionId: d.id, nowMs, force: true }).catch((e) => ({ outcome: 'error', reason: e?.message })));
  return { attempted: results.length, done: results.filter((x) => x.outcome === 'done').length };
}

/* ─────────────────────────────── actions ─────────────────────────────── */

/**
 * Close a submission (reject / mark duplicate / archive / withdraw) in ONE transaction, releasing its reserved place if
 * it holds one. A submission that already became a campaign can't be closed here.
 */
async function closeSubmission(db, { eventId, submissionId, to, actorUid, actorRole, note = null, extra = {}, nowMs = Date.now() }) {
  const r = refs(db, eventId);
  const subRef = r.sub(submissionId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(subRef);
    if (!snap.exists || snap.data().eventId !== eventId) throw new EventError('Submission not found', 404, 'not-found');
    const s = snap.data();
    if (s.status === 'ready') throw new EventError('This property is already a live campaign.', 409, 'already-ready');
    if (!isOpen(s)) return { unchanged: true, status: s.status };
    const allocRef = s.allocationId ? r.allocation(s.allocationId) : null;
    const allocSnap = allocRef ? await tx.get(allocRef) : null;
    const a = allocSnap?.exists ? allocSnap.data() : null;
    const placeRef = a?.status === 'reserved' && a.placeId ? r.place(a.placeId) : null;
    const placeSnap = placeRef ? await tx.get(placeRef) : null;
    if (a?.status === 'redeemed') throw new EventError('This property already used a sponsored place.', 409, 'already-redeemed');
    if (a?.status === 'reserved') {
      tx.set(allocRef, { ...a, status: 'released', releasedAtMs: nowMs, history: historyWith(a.history, { at: nowMs, status: 'released', by: actorUid, note: to }).slice(-20), updatedAt: FieldValue.serverTimestamp() });
      if (placeSnap?.exists && placeSnap.data().allocationId === allocRef.id && placeSnap.data().status === 'reserved') {
        tx.set(placeRef, { ...placeSnap.data(), status: 'free', allocationId: null, uid: null, country: null, officeKey: null, expiresAtMs: null, propertyId: null, updatedAt: FieldValue.serverTimestamp() });
      }
      auditEntry(db, { eventId, action: 'allocation.released', actorUid, actorRole, target: { uid: s.uid, submissionId, allocationId: allocRef.id, placeId: a.placeId } }, tx);
    }
    tx.update(subRef, { ...extra, status: to, closedAtMs: nowMs, updatedAtMs: nowMs, statusHistory: historyWith(s.statusHistory, { at: nowMs, status: to, by: actorUid, note }) });
    auditEntry(db, { eventId, action: `submission.${to}`, actorUid, actorRole, target: { uid: s.uid, submissionId }, detail: note ? { note } : null }, tx);
    return { status: to, released: a?.status === 'reserved' };
  }, { maxAttempts: TX_ATTEMPTS });
}

async function setStatus(db, { eventId, submissionId, mutate, actorUid, actorRole, action, nowMs = Date.now() }) {
  const subRef = refs(db, eventId).sub(submissionId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(subRef);
    if (!snap.exists || snap.data().eventId !== eventId) throw new EventError('Submission not found', 404, 'not-found');
    const s = snap.data();
    const change = mutate(s);
    if (!change) return { unchanged: true };
    tx.update(subRef, { ...change.update, updatedAtMs: nowMs, statusHistory: historyWith(s.statusHistory, { at: nowMs, ...(change.history || { action }), by: actorUid }) });
    auditEntry(db, { eventId, action: `submission.${action}`, actorUid, actorRole, target: { uid: s.uid, submissionId }, detail: change.detail || null }, tx);
    return { ...(change.result || {}), sub: { ...s, ...change.update } };
  });
}

/** Put a submission in line for the next free place (no place is free). Keeps its original place in line. */
async function markWaitlisted(db, { eventId, submissionId, actorUid, nowMs }) {
  return setStatus(db, {
    eventId, submissionId, actorUid, actorRole: 'superAdmin', action: 'waitlisted', nowMs,
    mutate: (s) => (isOpen(s) && s.status !== 'reserved' ? {
      update: { status: 'waitlisted', waitlistedAtMs: s.waitlistedAtMs || nowMs },
      history: { status: 'waitlisted' },
    } : null),
  });
}

/** Reserve a place for an eligible submission (admin). No place free → waitlisted. Returns { waitlisted, allocation }. */
export async function reserveSubmission(db, { eventId, submissionId, actorUid, nowMs = Date.now() }) {
  const sub = await loadSubmission(db, eventId, submissionId);
  if (!isOpen(sub)) throw new EventError('This submission is closed.', 409, 'not-eligible');
  try {
    const allocation = await reserveForSubmission(db, { eventId, submissionId, actorUid, actorRole: 'superAdmin', nowMs });
    await refs(db, eventId).sub(submissionId).update({ reservedUntilMs: allocation.expiresAtMs || null }).catch(() => {});
    return { waitlisted: false, allocation };
  } catch (e) {
    if (e instanceof EventError && e.reason === 'cap-reached') {
      await markWaitlisted(db, { eventId, submissionId, actorUid, nowMs });
      return { waitlisted: true, allocation: null };
    }
    throw e;
  }
}

/** Release a submission's unused place (admin); the submission goes back to review. */
export async function releaseSubmission(db, { eventId, submissionId, actorUid, nowMs = Date.now() }) {
  const sub = await loadSubmission(db, eventId, submissionId);
  if (!sub.allocationId || sub.status !== 'reserved') throw new EventError('This submission doesn’t hold a place.', 409, 'not-reserved');
  return releaseAllocation(db, { eventId, allocationId: sub.allocationId, actorUid, actorRole: 'superAdmin', reason: 'released', nowMs });
}

/**
 * Move an unfinished submission (and the place it holds, if any) to another approved agent in the same country, in one
 * transaction. A submission that is already a campaign is moved with the campaign reassignment instead.
 */
export async function assignSubmission(db, { eventId, submissionId, toUid, actorUid, nowMs = Date.now() }) {
  const def = eventDefinition(eventId);
  const r = refs(db, eventId);
  if (typeof toUid !== 'string' || !toUid || toUid.length > 128 || toUid.includes('/')) throw new EventError('Choose an agent.', 400, 'invalid');
  const subRef = r.sub(submissionId);
  return db.runTransaction(async (tx) => {
    const [subSnap, toSnap, eventSnap] = await Promise.all([tx.get(subRef), tx.get(r.participant(toUid)), tx.get(r.event)]);
    if (!subSnap.exists || subSnap.data().eventId !== eventId) throw new EventError('Submission not found', 404, 'not-found');
    const s = subSnap.data();
    const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
    const to = toSnap.exists ? toSnap.data() : null;
    const allocRef = s.allocationId ? r.allocation(s.allocationId) : null;
    const allocSnap = allocRef ? await tx.get(allocRef) : null;
    const a = allocSnap?.exists ? allocSnap.data() : null;
    const live = a && isLiveReservation(a, nowMs);
    const placeRef = live && a.placeId ? r.place(a.placeId) : null;
    const placeSnap = placeRef ? await tx.get(placeRef) : null;
    // A per-agent limit (if one is set) applies to the new agent too, counted inside this transaction.
    const limit = to ? participantLimit(to, config) : null;
    const held = live && limit != null
      ? (await tx.get(db.collection(COLL.allocations).where('eventId', '==', eventId).where('uid', '==', toUid))).docs.filter((d) => holdsPlace(d.data(), nowMs)).length
      : 0;

    if (!isOpen(s)) throw new EventError(s.status === 'ready' ? 'This property is already a campaign: reassign the campaign instead.' : 'This submission is closed.', 409, 'not-open');
    if (s.uid === toUid) return { unchanged: true };
    if (!to || to.status !== 'approved') throw new EventError('The new agent must be an approved participant.', 409, 'not-approved');
    const country = s.review?.country || s.country;
    if (country && to.country !== country) throw new EventError('The new agent takes part in a different country.', 409, 'country-mismatch');
    if (live && limit != null && held >= limit) throw new EventError('The new agent already holds the most places allowed for them.', 409, 'limit-reached');

    if (live) {
      tx.set(allocRef, { ...a, uid: toUid, officeKey: to.officeKey || null, country: to.country, history: historyWith(a.history, { at: nowMs, status: 'reassigned', by: actorUid, fromUid: s.uid, toUid }).slice(-20), updatedAt: FieldValue.serverTimestamp() });
      if (placeSnap?.exists && placeSnap.data().allocationId === allocRef.id) tx.update(placeRef, { uid: toUid, officeKey: to.officeKey || null, country: to.country, updatedAt: FieldValue.serverTimestamp() });
      if (limit != null) tx.update(r.participant(toUid), { placeClaimedAtMs: nowMs }); // serialises with the agent's own claims
    }
    tx.update(subRef, { uid: toUid, country: to.country, updatedAtMs: nowMs, statusHistory: historyWith(s.statusHistory, { at: nowMs, action: 'assigned', by: actorUid, fromUid: s.uid, toUid }) });
    auditEntry(db, { eventId, action: 'submission.assigned', actorUid, actorRole: 'superAdmin', target: { submissionId, fromUid: s.uid, toUid }, detail: { movedPlace: !!live } }, tx);
    return { changed: true, movedPlace: !!live };
  }, { maxAttempts: TX_ATTEMPTS });
}

/** Reopen a closed (not live) submission for review, if no other open submission holds its listing. */
export async function reopenSubmission(db, { eventId, submissionId, actorUid, nowMs = Date.now() }) {
  const r = refs(db, eventId);
  const subRef = r.sub(submissionId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(subRef);
    if (!snap.exists || snap.data().eventId !== eventId) throw new EventError('Submission not found', 404, 'not-found');
    const s = snap.data();
    if (!['rejected', 'duplicate', 'withdrawn', 'archived'].includes(s.status)) throw new EventError('Only a closed submission can be reopened.', 409, 'not-closed');
    const keyRef = db.collection(COLL.submissionKeys).doc(`${eventId}_${s.listingKeyHash.slice(0, 40)}`);
    const keySnap = await tx.get(keyRef);
    const holderId = keySnap.exists ? keySnap.data().submissionId : null;
    const holder = holderId && holderId !== submissionId ? await tx.get(r.sub(holderId)) : null;
    if (holder?.exists && (isOpen(holder.data()) || holder.data().status === 'ready')) throw new EventError('Another submission of this listing is open. Work on that one instead.', 409, 'duplicate-open');
    tx.set(keyRef, { eventId, submissionId, uid: s.uid, updatedAtMs: nowMs });
    const importStatus = s.import?.status === 'skipped' ? { ...s.import, status: 'pending' } : s.import;
    tx.update(subRef, { status: 'review', duplicateOf: null, import: importStatus, review: s.review || emptyReview(s.country), allocationId: null, updatedAtMs: nowMs, statusHistory: historyWith(s.statusHistory, { at: nowMs, status: 'review', by: actorUid, note: 'reopened' }) });
    auditEntry(db, { eventId, action: 'submission.reopened', actorUid, actorRole: 'superAdmin', target: { uid: s.uid, submissionId } }, tx);
    return { status: 'review' };
  });
}

/* ─────────────────────────────── approve ─────────────────────────────── */

function readyEmailContext({ def, sub, propertyId, propNumber, origin, config, nowMs }) {
  const links = campaignLinks(propNumber, origin) || { buyer: `${origin}/find-property?propertyId=${encodeURIComponent(propertyId)}`, email: null, sms: null };
  const address = sub.review?.address?.formatted || 'your property';
  const crm = crmMessages({ address, links: { email: links.email || links.buyer, sms: links.sms || links.buyer } });
  return {
    address,
    country: sub.review?.country || sub.country,
    links,
    qrUrl: qrImageUrl(def.id || sub.eventId, propNumber, origin),
    dashboardUrl: `${origin}/dashboard/yourday`,
    crm,
    nextWebinar: nextWebinarPublic(config.coaching, nowMs),
    support: def.support || null,
  };
}

/**
 * Approve a reviewed submission: the full pipeline in one idempotent server action (contract: "Pipeline on approve").
 * `reviewStartedAt` (ISO, from the console) measures how long the review took. Returns
 * { submission (raw), waitlisted, campaign: { propertyId, links }, email: { outcome } }.
 */
export async function approveSubmission(db, { eventId, submissionId, actorUid, reviewStartedAt = null, nowMs = Date.now(), origin = publicOrigin() }) {
  const def = eventDefinition(eventId);
  const r = refs(db, eventId);
  const config = await loadEvent(db, eventId);
  let sub = await loadSubmission(db, eventId, submissionId);
  const part = (await r.participant(sub.uid).get()).data() || null;

  if (sub.status !== 'ready') {
    const { blockers } = reviewChecklist(sub, part);
    if (blockers.length) {
      const e = new EventError(blockers[0], 409, 'review-incomplete');
      e.blockers = blockers;
      throw e;
    }
    // A place: the submission's own live reservation, or a new one now (none free → in line for the next one).
    const alloc = sub.allocationId ? (await r.allocation(sub.allocationId).get()).data() : null;
    if (!(sub.status === 'reserved' && alloc && isLiveReservation(alloc, nowMs))) {
      const res = await reserveSubmission(db, { eventId, submissionId, actorUid, nowMs });
      if (res.waitlisted) return { submission: await loadSubmission(db, eventId, submissionId), waitlisted: true, campaign: null, email: null };
    }
    sub = await loadSubmission(db, eventId, submissionId);
    await createSponsoredCampaign(db, { eventId, submissionId, actorUid, actorRole: 'superAdmin', input: buildCampaignInput(sub.review), publish: true, nowMs });
    sub = await loadSubmission(db, eventId, submissionId);
  }
  const propertyId = sub.propertyId;

  // Links: the campaign's prop number (email + SMS variants are attributed separately).
  let propNumber = sub.campaignLinks?.propNumber || null;
  if (!propNumber) {
    try { propNumber = (await getOrCreatePropNumbers(db, [propertyId]))[propertyId] || null; } catch (e) { console.error('prop number failed', propertyId, e?.message); }
  }
  const startedMs = Date.parse(reviewStartedAt);
  const reviewDurationMs = sub.reviewDurationMs ?? (Number.isFinite(startedMs) && startedMs <= nowMs && nowMs - startedMs < 4 * HOUR ? nowMs - startedMs : null);
  if (!sub.approvedAtMs || (propNumber && !sub.campaignLinks?.propNumber)) {
    await r.sub(submissionId).update({
      approvedAtMs: sub.approvedAtMs || nowMs, approvedBy: sub.approvedBy || actorUid,
      campaignLinks: { propNumber: propNumber || null },
      ...(sub.reviewDurationMs == null && reviewDurationMs != null ? { reviewDurationMs } : {}),
    });
    auditEntry(db, { eventId, action: 'submission.approved', actorUid, actorRole: 'superAdmin', target: { uid: sub.uid, submissionId, propertyId }, detail: { reviewDurationMs, links: !!propNumber } });
  }

  // The campaign-ready email: once per campaign (send-once key = the campaign id); OFF unless switched on.
  const ctx = readyEmailContext({ def: { ...def, id: eventId }, sub, propertyId, propNumber, origin, config, nowMs });
  const email = await sendEventEmailOnce({ eventId, type: 'campaignActivated', uid: sub.uid, key: propertyId, ctx }).catch(() => ({ sent: false, reason: 'send-failed' }));
  return {
    submission: await loadSubmission(db, eventId, submissionId),
    waitlisted: false,
    campaign: { propertyId, links: campaignLinks(propNumber, origin), qrUrl: qrImageUrl(eventId, propNumber, origin) },
    email: { outcome: email.sent ? (email.suppressed ? 'captured' : 'sent') : email.reason },
  };
}

/** The campaign-ready email for this submission, rendered but not sent (console preview). */
export async function previewReadyEmail(db, { eventId, submissionId, nowMs = Date.now(), origin = publicOrigin() }) {
  const def = eventDefinition(eventId);
  const sub = await loadSubmission(db, eventId, submissionId);
  const config = await loadEvent(db, eventId);
  const userSnap = await db.collection('users').doc(sub.uid).get();
  const u = userSnap.exists ? userSnap.data() : {};
  const propNumber = sub.campaignLinks?.propNumber || '0000000000';
  const ctx = readyEmailContext({ def: { ...def, id: eventId }, sub, propertyId: sub.propertyId || 'preview', propNumber, origin, config, nowMs });
  const { subject, html, text } = renderEventEmail('campaignActivated', { ...ctx, firstName: u.firstName || 'there', email: u.email || '' }, def);
  return { subject, html, text: text || null, placeholderLinks: !sub.campaignLinks?.propNumber };
}

/* ─────────────────────────────── info request / reply / withdraw ─────────────────────────────── */

export async function requestInfo(db, { eventId, submissionId, message, actorUid, nowMs = Date.now() }) {
  const msg = clean(message, 1000);
  if (msg.length < 5) throw new EventError('Write what you need from the agent.', 400, 'invalid');
  const res = await setStatus(db, {
    eventId, submissionId, actorUid, actorRole: 'superAdmin', action: 'info-requested', nowMs,
    mutate: (s) => {
      if (!isOpen(s) || s.status === 'reserved' || s.status === 'importing') throw new EventError('Information can be requested only while the property is in review.', 409, 'not-in-review');
      return { update: { status: 'needs_info', infoRequest: { message: msg, atMs: nowMs, by: actorUid }, reply: null }, history: { status: 'needs_info' } };
    },
  });
  const sub = res.sub;
  const email = await sendEventEmailOnce({
    eventId, type: 'infoRequested', uid: sub.uid, key: `${submissionId}_${nowMs}`,
    ctx: { address: sub.review?.address?.formatted || sub.url, message: msg, country: sub.country },
  }).catch(() => ({ sent: false, reason: 'send-failed' }));
  return { email: { outcome: email.sent ? (email.suppressed ? 'captured' : 'sent') : email.reason } };
}

/** The agent's own actions on their submission: reply to an information request, or withdraw it. */
export async function agentSubmissionAction(db, { eventId, uid, submissionId, body, nowMs = Date.now() }) {
  const sub = await loadSubmission(db, eventId, submissionId);
  if (sub.uid !== uid) throw new EventError('Submission not found', 404, 'not-found'); // never confirm someone else's
  if (body?.action === 'reply') {
    const msg = clean(body.message, 2000);
    if (msg.length < 2) throw new EventError('Write your reply.', 400, 'invalid');
    await setStatus(db, {
      eventId, submissionId, actorUid: uid, actorRole: 'agent', action: 'replied', nowMs,
      mutate: (s) => {
        if (s.uid !== uid || s.status !== 'needs_info') throw new EventError('There’s no open question on this property.', 409, 'no-request');
        return { update: { status: 'review', reply: { message: msg, atMs: nowMs } }, history: { status: 'review', note: 'agent-replied' } };
      },
    });
  } else if (body?.action === 'withdraw') {
    await closeSubmission(db, { eventId, submissionId, to: 'withdrawn', actorUid: uid, actorRole: 'agent', note: 'withdrawn-by-agent', nowMs });
  } else {
    throw new EventError('Unknown action', 400, 'invalid');
  }
  return agentSubmissionView(submissionId, await loadSubmission(db, eventId, submissionId));
}

/* ─────────────────────────────── admin dispatcher ─────────────────────────────── */

export async function adminSubmissionAction(db, { eventId, submissionId, body, actorUid, nowMs = Date.now() }) {
  const action = body?.action;
  let extra = {};
  switch (action) {
    case 'import': {
      await loadSubmission(db, eventId, submissionId);
      extra.import = await runImport(db, { eventId, submissionId, actorUid, nowMs, force: true });
      break;
    }
    case 'save': {
      await setStatus(db, {
        eventId, submissionId, actorUid, actorRole: 'superAdmin', action: 'review-saved', nowMs,
        mutate: (s) => {
          if (!isOpen(s)) throw new EventError('This submission is closed.', 409, 'not-open');
          const review = sanitizeReview(body.review, s.review || emptyReview(s.country));
          return { update: { review: { ...review, editedAtMs: nowMs, editedBy: actorUid }, ...(s.reviewStartedAtMs ? {} : { reviewStartedAtMs: nowMs }), ...(s.status === 'received' ? { status: 'review' } : {}) }, history: { action: 'review-saved' } };
        },
      });
      break;
    }
    case 'request-info': extra = await requestInfo(db, { eventId, submissionId, message: body.message, actorUid, nowMs }); break;
    case 'reserve': extra = await reserveSubmission(db, { eventId, submissionId, actorUid, nowMs }); break;
    case 'release': await releaseSubmission(db, { eventId, submissionId, actorUid, nowMs }); break;
    case 'assign': extra = await assignSubmission(db, { eventId, submissionId, toUid: body.uid, actorUid, nowMs }); break;
    case 'reject': {
      const reason = clean(body.reason, 500);
      if (reason.length < 3) throw new EventError('Give a reason (shown to Premarket only).', 400, 'invalid');
      await closeSubmission(db, { eventId, submissionId, to: 'rejected', actorUid, actorRole: 'superAdmin', note: reason, extra: { rejectReason: reason }, nowMs });
      break;
    }
    case 'mark-duplicate': {
      const of = typeof body.of === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.of) ? body.of : null;
      if (!of || of === submissionId) throw new EventError('Choose the submission this duplicates.', 400, 'invalid');
      await loadSubmission(db, eventId, of);
      await closeSubmission(db, { eventId, submissionId, to: 'duplicate', actorUid, actorRole: 'superAdmin', note: `duplicate-of:${of}`, extra: { duplicateOf: of }, nowMs });
      break;
    }
    case 'archive': await closeSubmission(db, { eventId, submissionId, to: 'archived', actorUid, actorRole: 'superAdmin', note: clean(body.note, 300) || null, nowMs }); break;
    case 'reopen': await reopenSubmission(db, { eventId, submissionId, actorUid, nowMs }); break;
    case 'approve': extra = await approveSubmission(db, { eventId, submissionId, actorUid, reviewStartedAt: body.reviewStartedAt, nowMs }); break;
    default: throw new EventError('Unknown action', 400, 'invalid');
  }
  return { ...extra, submission: await getAdminSubmission(db, { eventId, submissionId, nowMs }) };
}

/* ─────────────────────────────── reads ─────────────────────────────── */

export async function getAdminSubmission(db, { eventId, submissionId, nowMs = Date.now() }) {
  const s = await loadSubmission(db, eventId, submissionId);
  const r = refs(db, eventId);
  const [partSnap, userSnap, allocSnap] = await Promise.all([
    r.participant(s.uid).get(), db.collection('users').doc(s.uid).get(), s.allocationId ? r.allocation(s.allocationId).get() : Promise.resolve(null),
  ]);
  return adminSubmissionView(submissionId, s, { part: partSnap.exists ? partSnap.data() : null, user: userSnap.exists ? userSnap.data() : null, allocation: allocSnap?.exists ? allocSnap.data() : null, nowMs });
}

export async function listAdminSubmissions(db, { eventId, status = null, country = null, nowMs = Date.now() }) {
  const snap = await db.collection(COLL.submissions).where('eventId', '==', eventId).get();
  const all = snap.docs.map((d) => ({ id: d.id, s: d.data() }));
  const uids = [...new Set(all.map((x) => x.s.uid))];
  const users = new Map();
  const parts = new Map();
  for (let i = 0; i < uids.length; i += 100) {
    const chunk = uids.slice(i, i + 100);
    const [us, ps] = await Promise.all([
      db.getAll(...chunk.map((u) => db.collection('users').doc(u))),
      db.getAll(...chunk.map((u) => refs(db, eventId).participant(u))),
    ]);
    us.forEach((d, k) => users.set(chunk[k], d.exists ? d.data() : null));
    ps.forEach((d, k) => parts.set(chunk[k], d.exists ? d.data() : null));
  }
  const counts = {};
  for (const { s } of all) counts[s.status] = (counts[s.status] || 0) + 1;
  const rows = all
    .filter(({ s }) => (!status || s.status === status) && (!country || (s.review?.country || s.country) === country))
    .sort((a, b) => (b.s.submittedAtMs || 0) - (a.s.submittedAtMs || 0))
    .map(({ id, s }) => adminRow(id, s, { user: users.get(s.uid), part: parts.get(s.uid), nowMs }));
  const reviewed = all.map(({ s }) => s.reviewDurationMs).filter((x) => Number.isFinite(x));
  const imports = all.map(({ s }) => s.import).filter((i) => i && ['done', 'manual'].includes(i.status));
  return {
    submissions: rows,
    counts,
    measures: {
      reviewsTimed: reviewed.length,
      medianReviewMs: reviewed.length ? [...reviewed].sort((a, b) => a - b)[Math.floor(reviewed.length / 2)] : null,
      importsFinished: imports.length,
      importsAutomatic: imports.filter((i) => i.status === 'done').length,
      medianImportMs: (() => { const d = imports.map((i) => i.durationMs).filter(Number.isFinite).sort((a, b) => a - b); return d.length ? d[Math.floor(d.length / 2)] : null; })(),
    },
  };
}

/** The signed-in agent's own submissions (newest first). */
export async function listAgentSubmissions(db, { eventId, uid, origin = publicOrigin() }) {
  const snap = await db.collection(COLL.submissions).where('eventId', '==', eventId).where('uid', '==', uid).get();
  return snap.docs
    .map((d) => ({ id: d.id, s: d.data() }))
    .sort((a, b) => (b.s.submittedAtMs || 0) - (a.s.submittedAtMs || 0))
    .map(({ id, s }) => agentSubmissionView(id, s, { origin }));
}

/* ─────────────────────────────── waitlist ─────────────────────────────── */

/**
 * Offer freed places to waitlisted submissions, earliest first (each through the ledger, so the cap still holds).
 * Stops at the first "no place left". Returns the submission ids given a place.
 */
export async function promoteWaitlistedSubmissions(db, { eventId, nowMs = Date.now(), max = 25 }) {
  const config = await loadEvent(db, eventId);
  if (config.status !== 'open') return [];
  const snap = await db.collection(COLL.submissions).where('eventId', '==', eventId).where('status', '==', 'waitlisted').get();
  const queue = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.waitlistedAtMs || a.submittedAtMs || 0) - (b.waitlistedAtMs || b.submittedAtMs || 0)).slice(0, max);
  const promoted = [];
  for (const s of queue) {
    try {
      const a = await reserveForSubmission(db, { eventId, submissionId: s.id, actorUid: 'system', actorRole: 'system', nowMs, fromWaitlist: true });
      await refs(db, eventId).sub(s.id).update({ reservedUntilMs: a.expiresAtMs || null }).catch(() => {});
      promoted.push({ submissionId: s.id, uid: s.uid, allocationId: a.id, expiresAtMs: a.expiresAtMs, country: s.country, address: s.review?.address?.formatted || null });
    } catch (e) {
      if (e instanceof EventError && (e.reason === 'cap-reached' || e.reason === 'busy')) break;
      if (e instanceof EventError) continue; // e.g. the agent is no longer approved, or their own limit is reached
      throw e;
    }
  }
  return promoted;
}

/** The agent's coaching panel (participants only: includes join links). */
export const agentCoaching = (config, nowMs = Date.now()) => coachingView(config.coaching, { nowMs, includeJoin: true });
