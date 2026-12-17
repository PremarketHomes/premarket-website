/**
 * SYNTHETIC design-review fixture for the event administration console (`?fixture=1`, staging only: the pages build it
 * only when NEXT_PUBLIC_EVENTS_ENABLED === '1'). Every person, office, address, listing and email here is invented;
 * email addresses and links use the reserved `.example` domain, and listing photos are Premarket's own prototype images.
 * Shapes follow the Admin section of docs/yourday/api-contract.md and docs/yourday/submissions-contract.md
 * (tests/unit/yourday-admin-ui.test.js and yourday-admin-submissions.test.js check them). It is a snapshot about three
 * weeks into the event (19 Feb 2027) in the managed model: agents submit properties, Premarket reviews each one,
 * reserves a place for it and approves it into a campaign. It is internally consistent: counters, application totals,
 * submissions, allocations, campaigns, offices and distribution agree with each other.
 *
 * Plain data only (it is built on the server and passed to the client console).
 */

import { YOURDAY } from '../../../utils/events/yourday';
import { agentStatusOf } from '../../../utils/events/submissions';
import { checklistFromReview, formatAddress, normalisePropertyType, propertyTypeCode, rangeFor, APPROVABLE } from './submissionReview';
import { zonedTimeToUtc, zoneForAddress } from './timeZones';

const EVENT_ID = 'yourday-2027';
const DOMAIN = 'sample-office.example';
const LISTING_HOST = 'listings.sample-office.example';
const ORIGIN = 'https://staging.premarket.example';
const VALUE = YOURDAY.sponsorship.valueAmount; // A$199
const ADMIN = 'Sample Superadmin';
const AVAILABLE_NOW = 13; // every released place is in use: the next eligible property joins the waitlist

// name, city, country, linked office id, the suburb its listings are in
const OFFICES = [
  ['Harcourts Sample Office, Brisbane North', 'Brisbane', 'AU', 'off_sample_bne', { suburb: 'Exampleton', state: 'QLD', postcode: '4051' }],
  ['Harcourts Sample Office, Gold Coast', 'Gold Coast', 'AU', 'off_sample_gc', { suburb: 'Sampleville', state: 'QLD', postcode: '4217' }],
  ['Harcourts Sample Office, Sydney Inner West', 'Sydney', 'AU', 'off_sample_syd', { suburb: 'Demo Heights', state: 'NSW', postcode: '2040' }],
  ['Harcourts Sample Office, Melbourne East', 'Melbourne', 'AU', null, { suburb: 'Fictional Park', state: 'VIC', postcode: '3101' }],
  ['Harcourts Sample Office, Perth', 'Perth', 'AU', null, { suburb: 'Testbank', state: 'WA', postcode: '6011' }],
  ['Harcourts Sample Office, Auckland Central', 'Auckland', 'NZ', 'off_sample_akl', { suburb: 'Sampleby', city: 'Auckland', postcode: '1021' }],
  ['Harcourts Sample Office, Christchurch', 'Christchurch', 'NZ', null, { suburb: 'Exampleford', city: 'Christchurch', postcode: '8014' }],
];

// Submission variants: how far the review has got.
//   complete  imported, every check done (approvable)       imported  imported, nothing checked yet
//   almost    imported, all checks but the auction          manual    import not available: entered by hand
//   none      not imported (received, importing, duplicate)
// name, office index, participant status, verification, applied (Feb day), decided (Feb day | null), submissions
const PEOPLE = [
  ['Sample Agent 01', 0, 'approved', 'email-domain', 1, 2, [['ready', 'complete'], ['ready', 'complete']]],
  ['Sample Agent 02', 0, 'approved', 'email-domain', 1, 2, [['ready', 'complete'], ['withdrawn', 'imported']]],
  ['Sample Agent 03', 1, 'approved', 'office', 1, 3, [['ready', 'complete']]],
  ['Sample Agent 04', 2, 'approved', 'email-domain', 2, 3, [['ready', 'complete']]],
  ['Sample Agent 05', 2, 'approved', 'admin', 2, 4, [['ready', 'complete'], ['duplicate', 'none']]],
  ['Sample Agent 06', 3, 'approved', 'email-domain', 3, 4, [['ready', 'complete'], ['rejected', 'imported']]],
  ['Sample Agent 07', 4, 'approved', 'email-domain', 4, 6, [['ready', 'complete']]],
  ['Sample Agent 08', 5, 'approved', 'office', 3, 4, [['ready', 'complete']]],
  ['Sample Agent 09', 6, 'approved', 'email-domain', 5, 7, [['needs_info', 'imported', 'contact']]],
  ['Sample Agent 10', 1, 'approved', 'email-domain', 9, 10, [['reserved', 'complete', 'fixed']]],
  ['Sample Agent 11', 3, 'approved', 'admin', 10, 11, [['reserved', 'imported', 'fixed', 'on-behalf']]],
  ['Sample Agent 12', 5, 'approved', 'email-domain', 11, 12, [['reserved', 'complete', 'auction']]],
  ['Sample Agent 13', 4, 'approved', 'email-domain', 12, 13, [['reserved', 'almost', 'auction'], ['review', 'imported', 'fixed']]],
  ['Sample Agent 14', 6, 'approved', 'office', 6, 8, [['review', 'manual']]],
  ['Sample Agent 15', 0, 'approved', 'email-domain', 13, 14, [['waitlisted', 'complete', 'fixed']]],
  ['Sample Agent 16', 2, 'approved', 'admin', 14, 15, [['received', 'none'], ['importing', 'none']]],
  ['Sample Agent 17', 3, 'declined', null, 8, 9, []],
  ['Sample Agent 18', 1, 'removed', 'email-domain', 4, 12, [['archived', 'imported']]],
  ['Sample Agent 19', 4, 'applied', 'email-domain', 17, null, []],
  ['Sample Agent 20', 5, 'applied', null, 17, null, []],
  ['Sample Agent 21', 1, 'applied', 'office', 18, null, []],
  ['Sample Agent 22', 6, 'applied', null, 19, null, []],
];

// The Feb day each kind of open/closed submission was made (ready ones follow the agent's approval).
const SUBMITTED_DAY = { received: 19, importing: 19, review: 18, needs_info: 16, reserved: 17, waitlisted: 18, rejected: 12, duplicate: 9, withdrawn: 8, archived: 6 };

const STREETS = [
  'Sample Street', 'Example Avenue', 'Demo Road', 'Placeholder Lane', 'Fixture Crescent', 'Specimen Place', 'Mock Parade', 'Model Terrace',
  'Pattern Way', 'Sketch Close', 'Draft Street', 'Proof Road', 'Prototype Drive', 'Trial Lane', 'Mockup Court', 'Exemplar Way',
  'Template Rise', 'Instance Grove', 'Replica Row', 'Study Street', 'Outline Avenue', 'Preview Place', 'Mock Street', 'Sample Rise',
];
const HEADLINES = [
  'Light-filled family home a short stroll to the park',
  'Low-maintenance townhouse in a quiet complex',
  'Stylish unit with district views and secure parking',
  'Renovated character home on a generous block',
  'Modern apartment close to cafés and transport',
  'Elevated family home with room for a pool',
  'Single-level villa, ready to move in',
  'Rare acreage retreat minutes from town',
];
const TYPES = ['House', 'Townhouse', 'Unit', 'House', 'Apartment', 'House', 'Villa', 'Acreage'];
const PRICE_KINDS = ['fixed', 'auction', 'fixed', 'range', 'fixed', 'auction', 'contact', 'fixed'];
const PHOTOS = ['/prototype-homepage/hero-exterior-hd.jpg', '/prototype-homepage/interior-living.jpg', '/prototype-homepage/daytime-exterior.jpg', '/prototype-homepage/hero-exterior.jpg'];

// Brisbane is UTC+10 all year; `at` gives a Brisbane wall-clock time in Feb 2027 (days past 28 roll into March).
const at = (day, hour = 9, min = 15) => new Date(Date.UTC(2027, 1, day, hour - 10, min)).toISOString();
const addHours = (iso, h) => new Date(Date.parse(iso) + h * 3600000).toISOString();
const pad = (n) => String(n).padStart(2, '0');
const dollars = (n) => `$${n.toLocaleString('en-AU')}`;

/** A synthetic NormalisedListing (the importer's output for the staging `fixture` source). */
function listing(k, person, kindOverride) {
  const [name, , , email, office] = person;
  const [officeName, , country, , place] = office;
  const type = TYPES[k % TYPES.length];
  const kind = kindOverride || PRICE_KINDS[k % PRICE_KINDS.length];
  const base = Math.round(((country === 'NZ' ? 880000 : 760000) + (k % 10) * 45000) / 5000) * 5000;
  const bedrooms = type === 'Unit' || type === 'Apartment' ? 2 : 3 + (k % 3);
  const bathrooms = 1 + (k % 3 === 0 ? 1 : k % 2);
  const carSpaces = 1 + (k % 2);
  const tz = zoneForAddress(country, place.state);
  const auctionAt = kind === 'auction' ? zonedTimeToUtc(`2027-03-${pad(6 + (k % 20))}`, k % 2 ? '10:00' : '11:30', tz).toISOString() : null;
  const address = {
    formatted: null, unitNumber: type === 'Unit' || type === 'Apartment' ? String(1 + (k % 9)) : null,
    streetNumber: String(10 + k * 3), streetName: STREETS[(k - 1) % STREETS.length],
    suburb: place.suburb, city: place.city || null, state: place.state || null, postcode: place.postcode,
  };
  address.formatted = formatAddress(address, country);
  const price = {
    fixed: { display: `Offers over ${dollars(base)}`, kind: 'fixed', amount: base },
    auction: { display: 'Auction', kind: 'auction' },
    range: { display: `${dollars(base - 50000)} – ${dollars(base + 50000)}`, kind: 'range', low: base - 50000, high: base + 50000 },
    contact: { display: 'Contact agent', kind: 'contact' },
  }[kind];
  return {
    base,
    listing: {
      sourceUrl: `https://${LISTING_HOST}/property/SMP${1000 + k}`, sourceListingId: `SMP${1000 + k}`, source: 'fixture', country, address,
      location: { lat: country === 'NZ' ? -36.85 - k * 0.003 : -27.47 - k * 0.003, lng: country === 'NZ' ? 174.76 + k * 0.002 : 153.02 + k * 0.002 },
      propertyType: type, bedrooms, bathrooms, carSpaces,
      landSize: type === 'Unit' || type === 'Apartment' ? null : { value: type === 'Acreage' ? 2.4 : 420 + k * 23, unit: type === 'Acreage' ? 'ha' : 'm²' },
      floorArea: k % 3 === 0 ? null : { value: 110 + k * 7, unit: 'm²' },
      headline: HEADLINES[k % HEADLINES.length],
      description: `${HEADLINES[k % HEADLINES.length]}.\n\nThis is a synthetic sample listing for the Your Day design review: the address, photos and details are invented. It offers ${bedrooms} bedrooms, ${bathrooms} bathrooms and parking for ${carSpaces}, close to schools, shops and transport.`,
      photos: PHOTOS.map((_, i) => ({ url: PHOTOS[(i + k) % PHOTOS.length], order: i, kind: 'photo' })),
      floorPlans: [],
      agents: [{ name, phone: `+61 400 000 ${String(100 + k).slice(-3)}`, email }],
      office: { name: officeName, phone: country === 'NZ' ? '+64 9 000 0000' : '+61 7 0000 0000' },
      price,
      auction: kind === 'auction' ? { at: auctionAt, timeZone: tz, venue: 'On site', display: 'Auction on site' } : null,
      inspections: [{ start: at(20 + (k % 5), 10, 0), end: at(20 + (k % 5), 10, 30), display: 'Saturday 10:00 am – 10:30 am' }],
    },
  };
}

function reviewFor(variant, x, base, k) {
  if (variant === 'none' || !x) return null;
  const typeName = normalisePropertyType(x.propertyType);
  const ticked = variant === 'complete' || variant === 'almost';
  const basis = x.price.kind === 'fixed'
    ? { amount: x.price.amount, source: 'published-price', note: null, rulesReviewed: ticked }
    : ticked ? { amount: base, source: 'agent-written', note: 'Agent’s written price estimate received by email (on file).', rulesReviewed: true } : null;
  return {
    address: { ...x.address }, country: x.country, location: x.location, propertyType: typeName, propertyTypeCode: propertyTypeCode(typeName),
    bedrooms: x.bedrooms, bathrooms: x.bathrooms, carSpaces: x.carSpaces, landSize: x.landSize, floorArea: x.floorArea,
    headline: x.headline, description: x.description,
    // A complete review leaves the last photo out (a duplicate angle), to show an excluded photo.
    photos: x.photos.map((p, i) => ({ url: p.url, order: i, include: !(variant === 'complete' && i === x.photos.length - 1 && k % 2 === 0), kind: 'photo', origin: 'staging-fixture' })),
    priceBasis: basis,
    opinionRange: basis?.amount ? rangeFor(basis.amount) : null,
    auction: x.auction ? { at: x.auction.at, timeZone: x.auction.timeZone, venue: x.auction.venue } : null,
    auctionConfirmed: variant === 'complete',
    contentRightsConfirmed: ticked,
    contentRightsNote: ticked ? 'Office principal authorised reuse of the listing text and photos for Your Day (email on file).' : null,
  };
}

function manualReview(person) {
  const [, , country, , place] = person[4];
  const address = { formatted: null, unitNumber: null, streetNumber: '42', streetName: 'Sample Rise', suburb: place.suburb, city: place.city || null, state: place.state || null, postcode: place.postcode };
  address.formatted = formatAddress(address, country);
  return {
    address, country, location: null, propertyType: 'House', propertyTypeCode: propertyTypeCode('House'),
    bedrooms: 4, bathrooms: 2, carSpaces: 2, landSize: null, floorArea: null, headline: null, description: null, photos: [],
    priceBasis: null, opinionRange: null, auction: null, auctionConfirmed: false, contentRightsConfirmed: false, contentRightsNote: null,
  };
}

export function adminFixture() {
  const participants = [];
  const allocations = [];
  const campaigns = [];
  const submissions = [];
  let k = 0;
  let campaignN = 0;
  const firstReadyOf = {};

  PEOPLE.forEach(([name, oi, pStatus, method, appliedDay, decidedDay, subs], i) => {
    const n = i + 1;
    const uid = `u_sample_${pad(n)}`;
    const email = `agent${pad(n)}@${DOMAIN}`;
    const office = OFFICES[oi];
    const [officeName, city, country, officeId] = office;
    const person = [name, oi, pStatus, email, office];
    const agent = { name, email, office: officeName, country };

    subs.forEach(([status, variant, kind, flag], j) => {
      k += 1;
      const sid = `sub_sample_${pad(k)}`;
      const manual = variant === 'manual';
      // A manual entry came in early: a place was held for it and lapsed while photos were awaited.
      const day = status === 'ready' ? (decidedDay || appliedDay) + 1 + j * 4 : manual ? 8 : SUBMITTED_DAY[status];
      const submittedAt = at(day, 8 + (k % 9), (k * 11) % 60);
      const dupOf = status === 'duplicate' ? firstReadyOf[2] : null; // the Sydney office's first campaign
      const built = manual ? null : listing(k, person, kind);
      const x = variant === 'none' ? null : built?.listing || null;
      const review = manual ? manualReview(person) : reviewFor(variant, x, built?.base, k);
      const url = manual ? 'https://agency-website.example/listings/42-sample-rise' : dupOf ? dupOf.url : `https://${LISTING_HOST}/property/SMP${1000 + k}`;
      const missing = !x ? [] : [...(['fixed', 'range'].includes(x.price.kind) ? [] : ['price']), ...(x.floorArea ? [] : ['floorArea'])];

      const imp = manual
        ? { status: 'manual', attempts: 1, durationMs: 420, error: 'Automatic import is not available for this website. Enter the details from the listing.', adapter: null, fetchedAt: null, missing: ['headline', 'description', 'photos', 'price'], warnings: [] }
        : status === 'importing'
          ? { status: 'running', attempts: 1, durationMs: null, error: null, adapter: 'fixture', fetchedAt: null, missing: [], warnings: [] }
          : !x
            ? { status: 'pending', attempts: 0, durationMs: null, error: null, adapter: null, fetchedAt: null, missing: [], warnings: [] }
            : {
              status: 'done', attempts: k % 5 === 0 ? 2 : 1, durationMs: 1400 + ((k * 137) % 2200), error: null, adapter: 'fixture',
              fetchedAt: addHours(submittedAt, 0.01), missing, warnings: k % 3 === 0 ? ['2 photos are narrower than 1,200 px and may look soft on large screens.'] : [],
            };

      // The place this submission holds (or held), one per submission.
      let alloc = null;
      let pid = null;
      const reservedAt = status === 'ready' ? at(day + 1, 10, 2) : status === 'reserved' ? at(day + 1, 10, 2) : manual ? at(9, 10, 2) : status === 'archived' ? at(day + 1, 10, 2) : null;
      if (reservedAt) {
        const allocStatus = status === 'ready' ? 'redeemed' : status === 'reserved' ? 'reserved' : manual ? 'expired' : 'released';
        alloc = {
          id: `${EVENT_ID}_sub_${sid}`, uid, agentName: name, status: allocStatus,
          reservedAt, expiresAt: addHours(reservedAt, 72), redeemedAt: null, propertyId: null,
          submissionId: sid, country,
        };
        if (status === 'ready') {
          campaignN += 1;
          pid = `p_sample${pad(campaignN)}`;
          alloc.redeemedAt = at(day + 1, 14, 30);
          alloc.propertyId = pid;
          const views = 40 + ((campaignN * 37) % 160);
          const priceOpinions = Math.round(views * (0.06 + (campaignN % 4) * 0.012));
          campaigns.push({
            propertyId: pid, address: review.address.formatted, agentName: name, office: officeName, country,
            currency: country === 'NZ' ? 'NZD' : 'AUD', status: campaignN === 3 ? 'hidden' : 'live', createdAt: alloc.redeemedAt,
            metrics: { views, priceOpinions, registrations: Math.round(priceOpinions * 0.18) },
            billing: { status: 'excluded', sponsored: true, value: { amount: VALUE, currency: 'AUD' }, payable: { amount: 0, currency: 'AUD' } },
          });
        }
        allocations.push(alloc);
      }

      const code = pid ? `prop${String(1000000000 + campaignN * 7919)}` : null;
      const links = pid ? { buyer: `${ORIGIN}/${code}`, email: `${ORIGIN}/${code}e`, sms: `${ORIGIN}/${code}s` } : null;
      const eligible = pStatus === 'approved';
      const { checklist, blockers, complete } = checklistFromReview(review, { agentCountry: country, agentEligible: eligible });
      const sub = {
        id: sid, url, host: new URL(url).host, submittedAt, status,
        agentStatus: null,
        address: review?.address?.formatted || null,
        infoRequest: status === 'needs_info' ? { message: 'Please send your written price estimate for this property (or the price you are quoting to buyers) so we can set the opinion range.', at: at(day + 1, 11, 40) } : null,
        reply: null,
        canReply: status === 'needs_info',
        canWithdraw: ['received', 'importing', 'review', 'needs_info', 'reserved', 'waitlisted'].includes(status),
        campaign: pid ? { propertyId: pid, buyerUrl: links.buyer, links } : null,
        uid, agent,
        submittedBy: flag === 'on-behalf' ? { uid: 'u_sample_admin', role: 'superAdmin' } : { uid, role: 'agent' },
        note: flag === 'on-behalf' ? 'Agent emailed the listing link; added on their behalf.' : status === 'needs_info' ? 'Auction date not set yet.' : manual ? 'Listing is on our office website only.' : null,
        source: manual ? 'other' : 'fixture',
        sourceListingId: x?.sourceListingId || (dupOf ? dupOf.sourceListingId : null),
        authorisedSource: !manual,
        duplicateOf: dupOf ? dupOf.id : null,
        possibleDuplicates: dupOf ? [{ kind: 'submission', id: dupOf.id, reason: `Same listing (${dupOf.sourceListingId}), submitted by another agent at the same office.` }] : [],
        import: imp,
        extracted: x,
        review,
        allocation: alloc ? { id: alloc.id, status: alloc.status, expiresAt: alloc.expiresAt } : null,
        propertyId: pid,
        readyAt: pid ? alloc.redeemedAt : null,
        // How long the approving review took (the server records it from the console's reviewStartedAt).
        reviewDurationMs: pid ? 62000 + ((k * 23000) % 71000) : null,
        checklist,
        blockers: status === 'ready' ? [] : blockers,
        canApprove: APPROVABLE.includes(status) && complete,
        history: historyFor({ status, submittedAt, alloc, name, manual, flag, day }),
      };
      sub.agentStatus = agentStatusOf(sub);
      if (status === 'ready' && firstReadyOf[oi] === undefined) firstReadyOf[oi] = { id: sid, url, sourceListingId: x.sourceListingId };
      submissions.push(sub);
    });

    const mine = allocations.filter((a) => a.uid === uid);
    participants.push({
      uid, name, email, country,
      declaredOffice: { name: officeName, city }, officeId,
      status: pStatus, verification: { method }, appliedAt: at(appliedDay, 8 + (n % 9), (n * 7) % 60),
      decidedAt: decidedDay ? at(decidedDay, 11, (n * 13) % 60) : null,
      allocations: mine.length, campaigns: mine.filter((a) => a.status === 'redeemed').length,
    });
  });
  submissions.sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : -1));

  const count = (s) => participants.filter((p) => p.status === s).length;
  const redeemed = allocations.filter((a) => a.status === 'redeemed').length;
  const reserved = allocations.filter((a) => a.status === 'reserved').length;
  const cap = 100;
  const approvedOrActive = participants.filter((p) => p.status === 'approved');
  const byOffice = OFFICES.map(([office, , country]) => ({
    office, country,
    agents: approvedOrActive.filter((p) => p.declaredOffice.name === office).length,
    campaigns: campaigns.filter((c) => c.office === office).length,
  })).filter((o) => o.agents > 0 || o.campaigns > 0).sort((a, b) => b.campaigns - a.campaigns || b.agents - a.agents || a.office.localeCompare(b.office));

  const submissionCounts = {};
  submissions.forEach((s) => { submissionCounts[s.status] = (submissionCounts[s.status] || 0) + 1; });

  const summary = {
    event: {
      id: EVENT_ID, name: 'Harcourts Your Day 2027', status: 'open', countries: ['AU', 'NZ'],
      sponsorship: {
        cap, valueAmount: VALUE, valueCurrency: 'AUD', payableAmount: 0, perAgentLimit: null,
        availableNow: AVAILABLE_NOW, reservationTtlHours: 72, requiresApproval: true,
      },
      eligibility: { emailDomains: [DOMAIN], autoApproveVerified: false, includeOfficeIds: [], excludeOfficeIds: [] },
      notifications: {
        // The types the server knows (EVENT_EMAIL_TYPES in api/services/events/eventStore.js).
        activationInvitation: false, applicationReceived: false, applicationApproved: false, allocationConfirmed: false, reservationExpiring: false, campaignActivated: false, infoRequested: false,
      },
      dates: { placeholder: true, AU: { registrationOpens: '2027-02-01', campaignsOpen: '2027-02-08', yourDay: '2027-03-20', closes: '2027-04-30' }, NZ: { registrationOpens: '2027-02-01', campaignsOpen: '2027-02-08', yourDay: '2027-03-20', closes: '2027-04-30' } },
      termsVersion: YOURDAY.termsVersion,
    },
    counters: { reserved, redeemed, remaining: cap - redeemed - reserved, cap, availableNow: AVAILABLE_NOW },
    // Server note (17 Dec): the summary carries the same combined AU + NZ availability as the public event view.
    availability: { cap, reserved, redeemed, remaining: cap - redeemed - reserved, openNow: Math.max(0, AVAILABLE_NOW - redeemed - reserved) },
    // As the server's summary (eventAdmin.js): submission counts by status and by country.
    submissions: {
      total: submissions.length,
      byStatus: submissionCounts,
      byCountry: submissions.reduce((t, s) => { const c = s.review?.country || s.agent.country; t[c] = (t[c] || 0) + 1; return t; }, {}),
    },
    applications: { invited: count('invited'), applied: count('applied'), approved: count('approved'), waitlisted: count('waitlisted'), declined: count('declined') },
    distribution: {
      byCountry: ['AU', 'NZ'].map((country) => ({
        country,
        agents: approvedOrActive.filter((p) => p.country === country).length,
        campaigns: campaigns.filter((c) => c.country === country).length,
      })),
      byOffice,
    },
    value: { utilised: { amount: redeemed * VALUE, currency: 'AUD' }, payable: { amount: 0, currency: 'AUD' } },
    synthetic: true,
  };

  const audit = {
    entries: [
      ['event.status', ADMIN, 'superAdmin', EVENT_ID, 'Status changed from preview to open.', 1, 9, 0],
      ['settings.update', ADMIN, 'superAdmin', EVENT_ID, `Available now set to ${AVAILABLE_NOW} (was 10).`, 9, 16, 40],
      ...participants.filter((p) => p.decidedAt).map((p) => [`participant.${p.status === 'approved' ? 'approve' : p.status === 'declined' ? 'decline' : 'remove'}`, ADMIN, 'superAdmin', p.name, p.status === 'removed' ? 'Removed: left the participating office. Open submission archived; its place released.' : p.status === 'declined' ? 'Declined: office not participating in Your Day.' : '', null, null, null, p.decidedAt]),
      ...allocations.map((a) => [`allocation.${a.status === 'redeemed' ? 'redeem' : a.status === 'expired' ? 'expire' : a.status === 'released' ? 'release' : 'reserve'}`, a.status === 'expired' ? 'System' : ADMIN, a.status === 'expired' ? 'system' : 'superAdmin', a.id, a.status === 'redeemed' ? `Campaign ${a.propertyId} created from submission ${a.submissionId}.` : a.status === 'expired' ? 'Reservation lapsed after 72 hours: submission back in review.' : `Submission ${a.submissionId}.`, null, null, null, a.status === 'redeemed' ? a.redeemedAt : a.reservedAt]),
      ...submissions.filter((s) => s.status === 'needs_info').map((s) => ['submission.request-info', ADMIN, 'superAdmin', s.id, 'Asked the agent for their written price estimate.', null, null, null, s.infoRequest.at]),
      ...submissions.filter((s) => s.status === 'rejected').map((s) => ['submission.reject', ADMIN, 'superAdmin', s.id, 'Under contract before Your Day: not eligible.', null, null, null, addHours(s.submittedAt, 26)]),
      ['leadership.invite', ADMIN, 'superAdmin', 'leader.au@sample-office.example', 'Invited with Australia access.', 15, 12, 5],
    ].map(([action, actorName, actorRole, target, detail, day, h, m, iso], i) => ({
      id: `audit_${pad(i + 1)}`, at: iso || at(day, h, m), action, actorName, actorRole, target, detail,
    })).sort((a, b) => (a.at < b.at ? 1 : -1)),
  };

  const leadership = {
    grants: [
      { uid: 'u_leader_01', name: 'Sample National Leader', email: 'national.leader@sample-office.example', countries: ['AU', 'NZ'], namedAgentReporting: true, grantedAt: at(2, 15, 0), status: 'active' },
      { uid: 'u_leader_02', name: 'Sample NZ Leader', email: 'nz.leader@sample-office.example', countries: ['NZ'], namedAgentReporting: true, grantedAt: at(5, 10, 30), status: 'active' },
    ],
    invitations: [
      { id: 'inv_sample_01', email: 'leader.au@sample-office.example', countries: ['AU'], status: 'pending', invitedAt: at(15, 12, 5), expiresAt: at(22, 12, 5) },
    ],
  };

  const outbox = {
    emails: [
      ...participants.filter((p) => p.decidedAt && p.status === 'approved').slice(-6).map((p, i) => ({
        id: `out_${pad(i + 1)}`, at: p.decidedAt, to: p.email,
        subject: "You're approved for Harcourts Your Day 2027",
        type: 'applicationApproved', suppressed: true,
      })),
    ].sort((a, b) => (a.at < b.at ? 1 : -1)),
  };

  const coaching = coachingFixture();

  const offices = officesFixture(participants, submissions, campaigns);

  return {
    summary, participants: { participants }, allocations: { allocations }, campaigns: { campaigns }, audit, leadership, outbox,
    submissions: { submissions, counts: submissionCounts }, coaching, offices,
  };
}

function historyFor({ status, submittedAt, alloc, name, manual, flag, day }) {
  const by = flag === 'on-behalf' ? ADMIN : name;
  const h = [{ at: submittedAt, status: 'received', by }];
  if (status === 'received') return h;
  if (status === 'duplicate') return [...h, { at: addHours(submittedAt, 0.01), status: 'duplicate', by: 'System' }];
  h.push({ at: addHours(submittedAt, 0.01), action: 'import', by: 'System' });
  if (status === 'importing') return [...h, { at: addHours(submittedAt, 0.01), status: 'importing', by: 'System' }];
  h.push({ at: addHours(submittedAt, 0.02), status: 'review', by: 'System' });
  if (manual) {
    h.push({ at: at(9, 10, 2), action: 'reserve', by: ADMIN }, { at: at(12, 10, 2), action: 'reservation-lapsed', by: 'System' });
    return h;
  }
  if (status === 'needs_info') return [...h, { at: at(day + 1, 11, 40), status: 'needs_info', by: ADMIN }];
  if (status === 'waitlisted') return [...h, { at: addHours(submittedAt, 22), status: 'waitlisted', by: ADMIN }];
  if (status === 'rejected') return [...h, { at: addHours(submittedAt, 26), status: 'rejected', by: ADMIN }];
  if (status === 'withdrawn') return [...h, { at: addHours(submittedAt, 30), status: 'withdrawn', by: name }];
  if (alloc) h.push({ at: alloc.reservedAt, status: 'reserved', by: ADMIN });
  if (status === 'archived') return [...h, { at: at(12, 11, 0), status: 'archived', by: ADMIN }];
  if (status === 'ready') h.push({ at: alloc.redeemedAt, status: 'ready', by: ADMIN });
  return h;
}

function coachingFixture() {
  const w = (id, title, description, date, time, timeZone, minutes, status, extra = {}) => {
    const start = zonedTimeToUtc(date, time, timeZone);
    return {
      id, title, description, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + minutes * 60000).toISOString(), timeZone,
      joinUrl: `https://meet.${DOMAIN}/yourday-${id.slice(-2)}`, resources: [], recordingUrl: null, status, ...extra,
    };
  };
  return {
    webinars: [
      w('web_sample_01', 'Kick-off: how Your Day works for you', 'What Premarket does for you, how to submit a property, and what your buyers see.', '2027-02-03', '10:00', 'Australia/Brisbane', 45, 'past', {
        recordingUrl: `https://video.${DOMAIN}/yourday-kick-off`, resources: [{ title: 'Kick-off slides (PDF)', url: `https://resources.${DOMAIN}/yourday/kick-off-slides.pdf` }],
      }),
      w('web_sample_02', 'Week 2: turning price opinions into vendor conversations', 'Reading your campaign report and using it in your next vendor meeting.', '2027-02-10', '10:00', 'Australia/Brisbane', 45, 'past', {
        recordingUrl: `https://video.${DOMAIN}/yourday-week-2`,
      }),
      w('web_sample_03', 'Week 3: preparing your buyers for auction day', 'Sharing your links with your buyer database, open-home QR codes, and the final week before auction.', '2027-02-24', '10:00', 'Australia/Sydney', 45, 'upcoming', {
        resources: [{ title: 'Buyer database checklist', url: `https://resources.${DOMAIN}/yourday/buyer-database-checklist.pdf` }],
      }),
      w('web_sample_04', 'New Zealand session: Your Day for NZ agents', 'The same programme at a New Zealand-friendly time.', '2027-02-25', '12:00', 'Pacific/Auckland', 40, 'upcoming'),
    ],
    resources: [
      { title: 'Your Day agent guide', url: `https://resources.${DOMAIN}/yourday/agent-guide.pdf` },
      { title: 'Sharing your campaign links (CRM tips)', url: `https://resources.${DOMAIN}/yourday/crm-tips.pdf` },
    ],
  };
}

function officesFixture(participants, submissions, campaigns) {
  const offices = OFFICES.map(([name, city, country, officeId]) => {
    const people = participants.filter((p) => p.declaredOffice.name === name && ['invited', 'applied', 'approved'].includes(p.status));
    const subs = submissions.filter((s) => s.agent.office === name);
    const camps = campaigns.filter((c) => c.office === name);
    const sum = (key) => camps.reduce((t, c) => t + (c.metrics[key] || 0), 0);
    return {
      officeKey: officeId || `name:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, city, country,
      agents: people.length, activatedAgents: people.filter((p) => p.status === 'approved').length,
      submissions: subs.length, campaigns: camps.length, views: sum('views'), priceOpinions: sum('priceOpinions'), registrations: sum('registrations'),
    };
  }).sort((a, b) => b.campaigns - a.campaigns || b.submissions - a.submissions || a.name.localeCompare(b.name));
  const keys = ['agents', 'activatedAgents', 'submissions', 'campaigns', 'views', 'priceOpinions', 'registrations'];
  const totals = { offices: offices.length, ...Object.fromEntries(keys.map((key) => [key, offices.reduce((t, o) => t + o[key], 0)])) };
  return { offices, totals };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * The fixture's stand-in for GET …/submissions/{sid}/email-preview: a plain campaign-ready email for design review,
 * built from the (synthetic) submission with every value escaped. The real one comes from the server's email layout.
 */
export function fixtureEmailPreview(sub) {
  const address = sub?.review?.address?.formatted || sub?.address || 'your property';
  const first = String(sub?.agent?.name || '').split(' ')[0] || 'there';
  const links = sub?.campaign?.links;
  const support = YOURDAY.support || {};
  const linkRows = links
    ? [['Buyer page', links.buyer], ['Email link (for your CRM email)', links.email], ['SMS link (for your CRM SMS)', links.sms]]
      .map(([label, href]) => `<tr><td style="padding:6px 0;font:14px Arial,sans-serif;color:#0b1b33"><strong>${esc(label)}</strong><br><a href="${esc(href)}" style="color:#006a9e">${esc(href)}</a></td></tr>`).join('')
    : '<tr><td style="padding:6px 0;font:14px Arial,sans-serif;color:#475569">Your buyer, email and SMS links are created the moment Premarket approves the campaign.</td></tr>';
  const subject = `Your Day: your campaign is ready for ${address}`;
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f1f5f9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden">
<tr><td style="background:#001f49;padding:20px 28px;font:600 20px Arial,sans-serif;color:#ffffff">Harcourts <span style="opacity:.4">|</span> <span style="font-size:12px;letter-spacing:.16em">YOUR DAY <span style="color:#00aeef">2027</span></span></td></tr>
<tr><td style="height:3px;background:#00aeef"></td></tr>
<tr><td style="padding:28px;font:15px/1.6 Arial,sans-serif;color:#0b1b33">
<p style="margin:0 0 12px">Hi ${esc(first)},</p>
<p style="margin:0 0 16px">Your sponsored Your Day campaign for <strong>${esc(address)}</strong> is ready. There is nothing to pay.</p>
<table role="presentation" cellpadding="0" cellspacing="0">${linkRows}</table>
<p style="margin:20px 0 8px"><strong>Share it with your buyer database</strong></p>
<p style="margin:0 0 16px">Send the email link in your CRM email and the SMS link in your CRM SMS, only to contacts who have agreed to hear from you. Your dashboard has ready-to-paste wording and your QR code.</p>
<p style="margin:0">Questions? ${esc(support.email || '')}${support.hours ? ` · ${esc(support.hours)}` : ''}</p>
</td></tr>
<tr><td style="padding:16px 28px;background:#00142f;font:11px/1.5 Arial,sans-serif;color:#cbd5e1">Powered by Premarket. Fixture preview with synthetic data: this email was not sent.</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    `Hi ${first},`, '', `Your sponsored Your Day campaign for ${address} is ready. There is nothing to pay.`, '',
    ...(links ? [`Buyer page: ${links.buyer}`, `Email link: ${links.email}`, `SMS link: ${links.sms}`] : ['Your links are created the moment Premarket approves the campaign.']),
    '', 'Fixture preview with synthetic data: this email was not sent.',
  ].join('\n');
  return { subject, html, text };
}
