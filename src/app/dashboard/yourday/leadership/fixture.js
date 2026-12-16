/**
 * SYNTHETIC design-review fixture for the Your Day leadership dashboard (`?fixture=1`, staging only: the page renders it
 * only when NEXT_PUBLIC_EVENTS_ENABLED === '1'). Every person, office and number here is invented. It matches the
 * Leadership payload in docs/yourday/api-contract.md key for key (tests/unit/yourday-leadership-ui.test.js checks it
 * against the contract document), and is internally consistent: regions and weeks add up to the country totals,
 * countries add up to the national totals, and AUD and NZD pricing are separate groups.
 *
 * `leadershipFixture({ country, grant })` mirrors what the server would return for a request:
 *   grant   'ALL' (Australia and New Zealand, may combine) | 'AU' | 'NZ' (a single-country grant)
 *   country the ?country= the page asked for; clamped to what the grant allows.
 */
import { YOURDAY } from '../../../utils/events/yourday';

const WEEKS = ['2027-02-08', '2027-02-15', '2027-02-22', '2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22', '2027-03-29', '2027-04-05'];

const BASE = {
  AU: {
    agents: 55, offices: 22, activeCampaigns: 59,
    weekly: {
      campaigns: [6, 9, 11, 10, 9, 8, 6, 3, 2],
      views: [180, 520, 790, 960, 1050, 1060, 990, 760, 580],
      priceOpinions: [14, 46, 70, 87, 94, 96, 89, 68, 54],
      registrations: [2, 8, 12, 15, 17, 17, 16, 12, 10],
    },
    regions: [
      ['QLD', 21, 2310, 214, 38],
      ['NSW', 17, 1820, 158, 28],
      ['VIC', 14, 1500, 131, 23],
      ['WA', 6, 640, 58, 10],
      ['SA', 3, 330, 30, 5],
      ['Other regions (fewer than 3 campaigns each)', 3, 290, 27, 5, true],
    ],
    pricing: {
      currency: 'AUD', campaignsWithReference: 41, campaignsUsed: 29, opinionsUsed: 312,
      medianGapPct: -3.4, withinFivePctShare: 0.52, shares: [0.09, 0.21, 0.52, 0.12, 0.06],
    },
    // [name, office, campaigns activated, price opinions, views, registered buyers]
    topAgents: [
      ['Sample Agent A', 'Harcourts Sample Office, Brisbane North', 1, 34, 288, 7],
      ['Sample Agent B', 'Harcourts Sample Office, Sydney Inner West', 1, 29, 251, 5],
      ['Sample Agent C', 'Harcourts Sample Office, Melbourne East', 1, 26, 230, 5],
      ['Sample Agent D', 'Harcourts Sample Office, Gold Coast', 1, 22, 197, 4],
      ['Sample Agent G', 'Harcourts Sample Office, Perth', 1, 18, 164, 3],
      ['Sample Agent H', 'Harcourts Sample Office, Adelaide', 1, 15, 142, 2],
    ],
  },
  NZ: {
    agents: 19, offices: 9, activeCampaigns: 22,
    weekly: {
      campaigns: [2, 3, 4, 4, 4, 3, 2, 1, 1],
      views: [55, 160, 250, 310, 345, 350, 320, 250, 193],
      priceOpinions: [4, 13, 22, 27, 30, 31, 28, 21, 18],
      registrations: [0, 2, 4, 5, 5, 6, 5, 4, 3],
    },
    regions: [
      ['Auckland', 9, 860, 73, 13],
      ['Waikato', 5, 450, 41, 7],
      ['Canterbury', 4, 380, 33, 6],
      ['Wellington', 3, 290, 25, 4],
      ['Bay of Plenty', 3, 253, 22, 4],
    ],
    pricing: {
      currency: 'NZD', campaignsWithReference: 14, campaignsUsed: 8, opinionsUsed: 71,
      medianGapPct: -5.8, withinFivePctShare: 0.41, shares: [0.14, 0.28, 0.41, 0.11, 0.06],
    },
    topAgents: [
      ['Sample Agent E', 'Harcourts Sample Office, Auckland Central', 1, 27, 236, 5],
      ['Sample Agent F', 'Harcourts Sample Office, Christchurch', 1, 21, 188, 4],
      ['Sample Agent J', 'Harcourts Sample Office, Hamilton', 1, 16, 150, 3],
    ],
  },
};

const BUCKETS = ['More than 10% below', '5–10% below', 'Within 5%', '5–10% above', 'More than 10% above'];
const ratio = (a, b) => (b > 0 ? Math.round((a / b) * 10000) / 10000 : 0);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

/** Spread each week's new campaigns over its weekdays, so the activation series has daily points. */
function dailyActivation(weeklyCampaigns) {
  const days = new Map();
  weeklyCampaigns.forEach((n, w) => {
    const [y, m, d] = WEEKS[w].split('-').map(Number);
    for (let k = 0; k < n; k++) {
      const day = new Date(Date.UTC(y, m - 1, d + ((k * 2) % 5))).toISOString().slice(0, 10);
      days.set(day, (days.get(day) || 0) + 1);
    }
  });
  return days;
}

function totals(code) {
  const w = BASE[code].weekly;
  return { campaigns: sum(w.campaigns), views: sum(w.views), priceOpinions: sum(w.priceOpinions), registrations: sum(w.registrations) };
}

function build(codes, selected, allowed, canCombine) {
  const t = codes.map(totals);
  const campaigns = sum(t.map((x) => x.campaigns));
  const views = sum(t.map((x) => x.views));
  const priceOpinions = sum(t.map((x) => x.priceOpinions));
  const registrations = sum(t.map((x) => x.registrations));

  const weekly = WEEKS.map((weekStart, i) => ({
    weekStart,
    campaigns: sum(codes.map((c) => BASE[c].weekly.campaigns[i])),
    views: sum(codes.map((c) => BASE[c].weekly.views[i])),
    priceOpinions: sum(codes.map((c) => BASE[c].weekly.priceOpinions[i])),
    registrations: sum(codes.map((c) => BASE[c].weekly.registrations[i])),
  }));

  const byDay = new Map();
  codes.forEach((c) => dailyActivation(BASE[c].weekly.campaigns).forEach((n, day) => byDay.set(day, (byDay.get(day) || 0) + n)));
  let running = 0;
  const activation = [...byDay.keys()].sort().map((date) => {
    running += byDay.get(date);
    return { date, campaigns: byDay.get(date), cumulative: running };
  });

  const regions = codes.flatMap((country) => BASE[country].regions.map(([region, c, v, o, r, suppressed]) => ({
    country, region, ...(suppressed ? { suppressedGroup: true } : {}),
    campaigns: c, views: v, priceOpinions: o, registrations: r, engagementRate: ratio(o, v),
  })));

  const topAgents = codes
    .flatMap((country) => BASE[country].topAgents.map(([name, office, c, o, v, r]) => ({ name, avatarUrl: null, office, country, campaigns: c, priceOpinions: o, views: v, registrations: r })))
    .sort((a, b) => b.priceOpinions - a.priceOpinions || b.registrations - a.registrations || a.name.localeCompare(b.name))
    .slice(0, 10)
    .map((a, i) => ({ rank: i + 1, ...a }));

  return {
    event: { id: 'yourday-2027', name: 'Harcourts Your Day 2027' },
    scope: { allowed, selected, canCombine },
    generatedAt: '2027-04-08T22:00:00.000Z',
    timezone: 'Australia/Sydney',
    synthetic: true,
    thresholds: { minGroup: 3, minPriceCampaigns: 5, minOpinionsPerCampaign: 3 },
    overview: {
      participatingAgents: sum(codes.map((c) => BASE[c].agents)),
      participatingOffices: sum(codes.map((c) => BASE[c].offices)),
      campaignsCreated: campaigns,
      activeCampaigns: sum(codes.map((c) => BASE[c].activeCampaigns)),
      // The sponsorship cap is one pool shared by both countries, so places are reported event-wide in every view.
      sponsorship: { cap: 100, redeemed: 88, reserved: 5, remaining: 7, valueUtilised: { amount: 88 * YOURDAY.sponsorship.valueAmount, currency: 'AUD' } },
      views, priceOpinions, registrations,
      engagementRate: ratio(priceOpinions, views),
      registrationRate: ratio(registrations, views),
    },
    weekly,
    activation,
    countries: codes.map((country, i) => ({
      country, agents: BASE[country].agents, offices: BASE[country].offices, campaigns: t[i].campaigns,
      views: t[i].views, priceOpinions: t[i].priceOpinions, registrations: t[i].registrations,
      engagementRate: ratio(t[i].priceOpinions, t[i].views),
    })),
    regions,
    pricing: {
      method: "Each genuine buyer opinion on an eligible campaign is compared with that campaign's agent reference price. The headline is the median of those gaps; the bars show how the gaps are spread.",
      byCurrency: codes.map((c) => {
        const p = BASE[c].pricing;
        return {
          currency: p.currency, campaignsWithReference: p.campaignsWithReference, campaignsUsed: p.campaignsUsed, opinionsUsed: p.opinionsUsed,
          medianGapPct: p.medianGapPct, withinFivePctShare: p.withinFivePctShare,
          distribution: BUCKETS.map((bucket, i) => ({ bucket, share: p.shares[i] })),
          suppressed: false, suppressedReason: null,
        };
      }),
    },
    topAgents,
    notes: [
      'Synthetic demonstration data: every agent, office and figure on this page is invented for design review.',
      'Views exclude suspected link scanners and automated previews.',
      'Price opinions are genuine buyer opinions only; agent, vendor and test submissions are excluded.',
      'Registered buyers are buyers who also registered their interest with the agent. Buyer names and contact details are never shown.',
      'Regions with fewer than 3 campaigns are combined, so no small group of agents or campaigns can be singled out.',
      'Weeks start on Monday, in Australia/Sydney time.',
    ],
  };
}

export function leadershipFixture({ country = 'ALL', grant = 'ALL' } = {}) {
  const allowed = grant === 'AU' || grant === 'NZ' ? [grant] : ['AU', 'NZ'];
  const canCombine = allowed.length > 1;
  let selected = String(country || '').toUpperCase();
  if (selected === 'ALL' ? !canCombine : !allowed.includes(selected)) selected = canCombine ? 'ALL' : allowed[0];
  const codes = selected === 'ALL' ? allowed : [selected];
  return build(codes, selected, allowed, canCombine);
}
