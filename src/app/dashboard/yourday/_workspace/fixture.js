/**
 * SYNTHETIC design-review fixtures for the agent's Your Day workspace (`/dashboard/yourday?fixture=<state>`, staging
 * only: the page renders them only when NEXT_PUBLIC_EVENTS_ENABLED === '1'). Every office, address and figure here is
 * invented. Each fixture matches the `GET /api/events/yourday-2027/me` payload in docs/yourday/api-contract.md key for
 * key (tests/unit/yourday-workspace.test.js checks it against the contract document) and carries `synthetic: true`.
 *
 * Times are relative to `nowMs`, so a reservation always has time left when the page is reviewed.
 * `&reserve=<reason>` (approved states only) makes the Reserve button show that server reason instead of succeeding.
 */

import { YOURDAY } from '../../../utils/events/yourday';

export const FIXTURE_STATES = Object.freeze([
  'none', 'applied', 'waitlisted', 'declined', 'withdrawn', 'removed',
  'approved', 'approved-expired', 'reserved', 'reserved-nz', 'redeemed', 'redeemed-nz',
]);

export const FIXTURE_RESERVE_REASONS = Object.freeze(['cap-reached', 'limit-reached', 'not-approved', 'event-closed', 'busy']);

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const iso = (t) => new Date(t).toISOString();
const ALLOCATION_ID = `${YOURDAY.id}_demo-agent_1`;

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

const allocation = (fields) => ({ id: ALLOCATION_ID, uid: 'demo-agent', status: 'reserved', reservedAt: null, expiresAt: null, redeemedAt: null, propertyId: null, ...fields });

const CAMPAIGNS = {
  AU: {
    propertyId: 'p_demo_yourday_au',
    address: '14 Sample Street, Example Heights QLD 4000',
    country: 'AU',
    currency: 'AUD',
    status: 'live',
    thumbnail: '/prototype-homepage/daytime-exterior.jpg',
    metrics: { views: 412, priceOpinions: 23, registrations: 6 },
  },
  NZ: {
    propertyId: 'p_demo_yourday_nz',
    address: '7 Demonstration Road, Sampleton, Christchurch 8011',
    country: 'NZ',
    currency: 'NZD',
    status: 'sold',
    thumbnail: '/prototype-homepage/interior-living.jpg',
    metrics: { views: 268, priceOpinions: 14, registrations: 3 },
  },
};

function campaign(country, createdAtMs) {
  const c = CAMPAIGNS[country];
  return {
    propertyId: c.propertyId,
    address: c.address,
    country: c.country,
    currency: c.currency,
    status: c.status,
    createdAt: iso(createdAtMs),
    thumbnail: c.thumbnail,
    campaignUrl: `/find-property?propertyId=${encodeURIComponent(c.propertyId)}`,
    metrics: { ...c.metrics },
  };
}

/** The synthetic /me payload for a fixture state (see FIXTURE_STATES). Unknown states fall back to 'none'. */
export function workspaceFixture(state = 'none', { nowMs = Date.now() } = {}) {
  const s = FIXTURE_STATES.includes(state) ? state : 'none';
  const country = s.endsWith('-nz') ? 'NZ' : 'AU';
  const base = s.replace(/-nz$/, '');
  const status = { 'approved-expired': 'approved', reserved: 'approved', redeemed: 'approved' }[base] || base;

  let allocations = [];
  let campaigns = [];
  if (base === 'approved-expired') {
    allocations = [allocation({ status: 'expired', reservedAt: iso(nowMs - 4 * DAY), expiresAt: iso(nowMs - 1 * DAY) })];
  } else if (base === 'reserved') {
    const expiresAtMs = nowMs + 2 * DAY + 5 * HOUR + 20 * 60 * 1000;
    allocations = [allocation({ reservedAt: iso(expiresAtMs - YOURDAY.sponsorship.reservationTtlHours * HOUR), expiresAt: iso(expiresAtMs) })];
  } else if (base === 'redeemed') {
    const reservedAtMs = nowMs - 4 * DAY;
    const redeemedAtMs = reservedAtMs + 20 * HOUR;
    const c = campaign(country, redeemedAtMs);
    allocations = [allocation({ status: 'redeemed', reservedAt: iso(reservedAtMs), expiresAt: iso(reservedAtMs + YOURDAY.sponsorship.reservationTtlHours * HOUR), redeemedAt: iso(redeemedAtMs), propertyId: c.propertyId })];
    campaigns = [c];
  }

  const p = base === 'none' ? null : participant(status, country, nowMs);
  return {
    event: eventView(),
    eligibility: p ? { canApply: false, reason: 'already-applied' } : { canApply: true, reason: null },
    participant: p,
    allocations,
    sponsorship: {
      limit: YOURDAY.sponsorship.perAgentLimit,
      used: allocations.filter((a) => a.status === 'redeemed').length,
      reservedActive: allocations.filter((a) => a.status === 'reserved').length,
      valuePerCampaign: { amount: YOURDAY.sponsorship.valueAmount, currency: YOURDAY.sponsorship.valueCurrency },
      payable: { amount: 0, currency: YOURDAY.sponsorship.valueCurrency },
    },
    campaigns,
    synthetic: true,
  };
}

/** What the page shows after a successful (simulated) reservation in fixture mode. */
export function fixtureAfterReserve(state, { nowMs = Date.now() } = {}) {
  if (state !== 'approved' && state !== 'approved-expired') return null;
  return workspaceFixture('reserved', { nowMs });
}
