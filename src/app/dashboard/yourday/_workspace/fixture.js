/**
 * SYNTHETIC design-review fixtures for the agent's Your Day workspace (`/dashboard/yourday?fixture=1`, or
 * `?fixture=<state>`; staging only: the page renders them only when NEXT_PUBLIC_EVENTS_ENABLED === '1'). Every office,
 * address, link and figure here is invented. Each fixture matches the `GET /api/events/yourday-2027/me` payload
 * (docs/yourday/api-contract.md, extended by docs/yourday/submissions-contract.md) key for key: the workspace tests
 * check it against both documents. Every fixture carries `synthetic: true`.
 *
 * Invented links: listing links are on example.com (reserved for documentation). Campaign links use prop numbers that
 * start with 0, which the link format never issues (shortLinks.isPropNumber), so they can never open a real campaign.
 *
 * `?fixture=1` is the full approved workspace: one submission in each status, two ready campaigns (one AU, one NZ in
 * NZ$; a design-review composite), coaching with one upcoming and one past webinar, and support. Submitting, replying
 * and withdrawing are simulated in the browser (no network). `&submit=<reason>` makes Submit show that server reason.
 */

import { YOURDAY } from '../../../utils/events/yourday';
import { agentStatusOf } from '../../../utils/events/submissions';

export const FIXTURE_STATES = Object.freeze([
  'none', 'applied', 'waitlisted', 'declined', 'withdrawn', 'removed', 'approved', 'approved-new', 'approved-nz',
]);

/** `?fixture=1` (the full demo) or a named state; null for anything else (the real, signed-in page). */
export function fixtureStateFor(param) {
  if (param === '1') return 'approved';
  return typeof param === 'string' && FIXTURE_STATES.includes(param) ? param : null;
}

export const FIXTURE_SUBMIT_REASONS = Object.freeze([
  'existing', 'duplicate', 'invalid-url', 'unsupported-url', 'confirm-required', 'not-approved', 'not-activated', 'too-many',
]);

/** The name the CRM wording is signed with in fixture mode (invented). */
export const FIXTURE_AGENT_NAME = 'Sam Sample';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const iso = (t) => new Date(t).toISOString();
const UID = 'demo-agent';

function eventView() {
  const s = YOURDAY.sponsorship;
  return {
    id: YOURDAY.id,
    name: YOURDAY.name,
    status: 'open',
    countries: ['AU', 'NZ'],
    sponsorship: { cap: s.cap, valueAmount: s.valueAmount, valueCurrency: s.valueCurrency, payableAmount: 0, perAgentLimit: s.perAgentLimit },
    placesRemaining: 37,
    datesPlaceholder: YOURDAY.dates.placeholder === true,
    dates: { AU: { ...YOURDAY.dates.AU }, NZ: { ...YOURDAY.dates.NZ } },
  };
}

function participant(status, country, nowMs) {
  return {
    status,
    country,
    declaredOffice: { name: 'Harcourts Sample Office', city: country === 'NZ' ? 'Christchurch' : 'Brisbane' },
    officeId: null,
    verification: { method: status === 'applied' ? null : 'email-domain' },
    appliedAt: iso(nowMs - 6 * DAY - 3 * HOUR),
    decidedAt: status === 'applied' ? null : iso(nowMs - 5 * DAY),
    leadershipReporting: true,
    termsVersion: YOURDAY.termsVersion,
    prepared: false,
  };
}

/* ───────────── campaigns ───────────── */

const CAMPAIGNS = {
  AU: {
    propertyId: 'p_demo_yourday_au',
    submissionId: 's_demo_ready_au',
    address: '14 Sample Street, Example Heights QLD 4000',
    country: 'AU',
    currency: 'AUD',
    thumbnail: '/prototype-homepage/daytime-exterior.jpg',
    metrics: { views: 412, priceOpinions: 23, registrations: 6 },
    prop: '0000000101',
  },
  NZ: {
    propertyId: 'p_demo_yourday_nz',
    submissionId: 's_demo_ready_nz',
    address: '7 Demonstration Road, Sampleton, Christchurch 8011',
    country: 'NZ',
    currency: 'NZD',
    thumbnail: '/prototype-homepage/interior-living.jpg',
    metrics: { views: 268, priceOpinions: 14, registrations: 3 },
    prop: '0000000102',
  },
};

const linksFor = (prop) => ({
  buyer: `https://premarket.homes/prop${prop}`,
  email: `https://premarket.homes/prop${prop}e`,
  sms: `https://premarket.homes/prop${prop}s`,
});

function campaign(country, createdAtMs) {
  const c = CAMPAIGNS[country];
  return {
    propertyId: c.propertyId,
    submissionId: c.submissionId,
    address: c.address,
    country: c.country,
    currency: c.currency,
    status: 'live',
    createdAt: iso(createdAtMs),
    thumbnail: c.thumbnail,
    campaignUrl: `/find-property?propertyId=${encodeURIComponent(c.propertyId)}`,
    links: linksFor(c.prop),
    metrics: { ...c.metrics },
  };
}

/* ───────────── submissions ───────────── */

const OPEN = new Set(['received', 'importing', 'review', 'needs_info', 'reserved', 'waitlisted']);

/** An AgentSubmission (submissions-contract.md) for the fixture. */
function submission({ id, path, status, submittedAtMs, address = null, infoRequest = null, reply = null, campaignOf = null, importDone = true, reviewDone = true }) {
  const url = `https://office.example.com/listing/${path}`;
  const camp = campaignOf ? CAMPAIGNS[campaignOf] : null;
  return {
    id,
    url,
    host: 'office.example.com',
    submittedAt: iso(submittedAtMs),
    status,
    agentStatus: agentStatusOf({
      status,
      import: importDone ? { status: 'done', missing: [] } : { status: 'running', missing: [] },
      // A review Premarket has completed (price basis, content reuse and auction confirmed).
      review: reviewDone ? { priceBasis: { amount: 1, rulesReviewed: true }, contentRightsConfirmed: true, auctionConfirmed: true } : null,
    }),
    address,
    infoRequest,
    reply,
    canReply: status === 'needs_info',
    canWithdraw: OPEN.has(status),
    campaign: camp ? { propertyId: camp.propertyId, buyerUrl: `/find-property?propertyId=${encodeURIComponent(camp.propertyId)}`, links: linksFor(camp.prop) } : null,
  };
}

function submissions(nowMs) {
  return [
    submission({ id: 's_demo_received', path: '21-placeholder-place', status: 'received', submittedAtMs: nowMs - 25 * MINUTE }),
    submission({ id: 's_demo_importing', path: '3-example-court', status: 'importing', submittedAtMs: nowMs - 2 * HOUR, importDone: false }),
    submission({
      id: 's_demo_needs_info', path: '9-illustration-avenue', status: 'needs_info', submittedAtMs: nowMs - 1 * DAY,
      address: '9 Illustration Avenue, Demo Park QLD 4001',
      infoRequest: { message: 'Could you confirm the auction date and time? The listing says “Auction on site” but doesn’t show a date yet.', at: iso(nowMs - 20 * HOUR) },
    }),
    submission({ id: 's_demo_review', path: '48-mock-terrace', status: 'review', submittedAtMs: nowMs - 1 * DAY - 4 * HOUR, address: '48 Mock Terrace, Sample Hill QLD 4002' }),
    submission({ id: 's_demo_reserved', path: '5-prototype-lane', status: 'reserved', submittedAtMs: nowMs - 2 * DAY, address: '5 Prototype Lane, Testvale QLD 4003' }),
    submission({ id: 's_demo_waitlisted', path: '30-fixture-street', status: 'waitlisted', submittedAtMs: nowMs - 2 * DAY - 6 * HOUR, address: '30 Fixture Street, Example Heights QLD 4000' }),
    submission({ id: CAMPAIGNS.AU.submissionId, path: '14-sample-street', status: 'ready', submittedAtMs: nowMs - 4 * DAY, address: CAMPAIGNS.AU.address, campaignOf: 'AU' }),
    submission({ id: CAMPAIGNS.NZ.submissionId, path: '7-demonstration-road', status: 'ready', submittedAtMs: nowMs - 5 * DAY, address: CAMPAIGNS.NZ.address, campaignOf: 'NZ' }),
    submission({ id: 's_demo_duplicate', path: '12-copy-crescent', status: 'duplicate', submittedAtMs: nowMs - 6 * DAY, address: '12 Copy Crescent, Sampleton QLD 4004' }),
  ];
}

/* ───────────── coaching ───────────── */

function coaching(nowMs) {
  // 11:30 am Brisbane (01:30 UTC), three days from now; the past session a week ago.
  const day = Math.floor(nowMs / DAY) * DAY;
  const nextStart = day + 3 * DAY + 90 * MINUTE;
  const pastStart = day - 7 * DAY + 90 * MINUTE;
  const next = {
    id: 'w_demo_next',
    title: 'Your Day kick-off: getting the most from buyer price opinions',
    description: 'A 45-minute live session: how sponsored campaigns work, sharing your Email and SMS links from your CRM, and talking to vendors about the results.',
    startsAt: iso(nextStart),
    endsAt: iso(nextStart + 45 * MINUTE),
    timeZone: 'Australia/Brisbane',
    joinUrl: 'https://example.com/yourday-coaching/join',
    resources: [{ title: 'Session slides (sample)', url: 'https://example.com/yourday-coaching/slides' }],
    recordingUrl: null,
    status: 'upcoming',
  };
  const past = {
    id: 'w_demo_past',
    title: 'Introducing Your Day 2027',
    description: 'What Your Day is, what Premarket prepares for you, and how to submit your first property.',
    startsAt: iso(pastStart),
    endsAt: iso(pastStart + 45 * MINUTE),
    timeZone: 'Australia/Brisbane',
    joinUrl: null,
    resources: [],
    recordingUrl: 'https://example.com/yourday-coaching/recording-intro',
    status: 'past',
  };
  return {
    next,
    upcoming: [next],
    past: [past],
    resources: [
      { title: 'Your Day agent guide (sample)', url: 'https://example.com/yourday/agent-guide' },
      { title: 'Talking to vendors about price opinions (sample)', url: 'https://example.com/yourday/vendor-conversations' },
    ],
  };
}

const EMPTY_COACHING = Object.freeze({ next: null, upcoming: [], past: [], resources: [] });

/* ───────────── the payload ───────────── */

/** The synthetic /me payload for a fixture state (see FIXTURE_STATES). Unknown states fall back to 'none'. */
export function workspaceFixture(state = 'none', { nowMs = Date.now() } = {}) {
  const s = FIXTURE_STATES.includes(state) ? state : 'none';
  const country = s === 'approved-nz' ? 'NZ' : 'AU';
  const approved = s.startsWith('approved');
  const full = approved && s !== 'approved-new';
  const status = approved ? 'approved' : s;

  const subs = full ? submissions(nowMs) : [];
  const campaigns = full ? [campaign('AU', nowMs - 3 * DAY), campaign('NZ', nowMs - 4 * DAY)] : [];
  const allocations = full
    ? [
      { id: `${YOURDAY.id}_sub_s_demo_reserved`, uid: UID, status: 'reserved', reservedAt: iso(nowMs - 1 * DAY), expiresAt: null, redeemedAt: null, propertyId: null },
      ...campaigns.map((c) => ({ id: `${YOURDAY.id}_sub_${c.submissionId}`, uid: UID, status: 'redeemed', reservedAt: iso(Date.parse(c.createdAt) - 2 * HOUR), expiresAt: null, redeemedAt: c.createdAt, propertyId: c.propertyId })),
    ]
    : [];

  const p = s === 'none' ? null : participant(status, country, nowMs);
  return {
    event: eventView(),
    eligibility: p ? { canApply: false, reason: 'already-applied' } : { canApply: true, reason: null },
    participant: p,
    allocations,
    sponsorship: {
      perAgentLimit: YOURDAY.sponsorship.perAgentLimit,
      used: campaigns.length,
      reservedActive: allocations.filter((a) => a.status === 'reserved').length,
      valuePerCampaign: { amount: YOURDAY.sponsorship.valueAmount, currency: YOURDAY.sponsorship.valueCurrency },
      payable: { amount: 0, currency: YOURDAY.sponsorship.valueCurrency },
    },
    campaigns,
    submissions: subs,
    coaching: approved ? coaching(nowMs) : { ...EMPTY_COACHING },
    support: { ...YOURDAY.support },
    synthetic: true,
  };
}

/* ───────────── simulated actions (fixture mode only, no network) ───────────── */

const STATUS_FOR_REASON = { 'invalid-url': 400, 'unsupported-url': 400, 'confirm-required': 400, 'not-approved': 403, 'not-activated': 403, 'too-many': 429 };

const hostOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
};

/**
 * What POST /submissions would answer in fixture mode: `{ status, body, data }` (data = the payload afterwards).
 * `reason` (FIXTURE_SUBMIT_REASONS) forces that answer; a link already in the list answers `existing`.
 */
export function fixtureSubmit(data, { url } = {}, { reason = null, nowMs = Date.now() } = {}) {
  const list = Array.isArray(data?.submissions) ? data.submissions : [];
  const already = list.find((s) => s.url === url);
  if (reason === 'existing' || (!reason && already)) {
    const sub = already || list[0] || null;
    return { status: 200, body: { submission: sub, existing: true }, data };
  }
  const fresh = (status) => ({
    id: `s_demo_new_${list.length + 1}`,
    url,
    host: hostOf(url),
    submittedAt: iso(nowMs),
    status,
    agentStatus: agentStatusOf({ status }),
    address: null,
    infoRequest: null,
    reply: null,
    canReply: false,
    canWithdraw: status === 'received',
    campaign: null,
  });
  if (reason === 'duplicate') {
    const sub = fresh('duplicate');
    return { status: 200, body: { submission: sub }, data: { ...data, submissions: [sub, ...list] } };
  }
  if (reason && STATUS_FOR_REASON[reason]) return { status: STATUS_FOR_REASON[reason], body: { error: 'Fixture', reason }, data };
  const sub = fresh('received');
  return { status: 201, body: { submission: sub }, data: { ...data, submissions: [sub, ...list] } };
}

/** What POST /submissions/{id} would answer in fixture mode: `{ status, body, data }`. */
export function fixtureAction(data, id, { action, message } = {}, { nowMs = Date.now() } = {}) {
  const list = Array.isArray(data?.submissions) ? data.submissions : [];
  const sub = list.find((s) => s.id === id);
  if (!sub) return { status: 404, body: { error: 'Not found', reason: 'not-found' }, data };
  let next;
  if (action === 'reply' && sub.canReply) {
    next = { ...sub, status: 'review', agentStatus: agentStatusOf({ status: 'review' }), reply: { message: String(message || '').trim(), at: iso(nowMs) }, canReply: false };
  } else if (action === 'withdraw' && sub.canWithdraw) {
    next = { ...sub, status: 'withdrawn', agentStatus: agentStatusOf({ status: 'withdrawn' }), canReply: false, canWithdraw: false };
  } else {
    return { status: 409, body: { error: 'Not possible now', reason: 'invalid-state' }, data };
  }
  return { status: 200, body: { submission: next }, data: { ...data, submissions: list.map((s) => (s.id === id ? next : s)) } };
}
