/**
 * Harcourts leadership intelligence: an event-scoped, AGGREGATE-ONLY analytics response.
 *
 * Built field by field (an explicit allowlist; nothing is spread from a stored record), from event-attributed campaigns
 * only, using the shared definitions in eventMetrics.js. It never contains: buyer identities or contact details,
 * individual opinion amounts, vendor information, property addresses or ids, unrelated campaigns, agent sign-in
 * activity, or Premarket financials beyond the sponsorship value.
 *
 * "Leading Your Day Agents": participating agents are named (photo, name, office, country and their Your Day campaign
 * totals) because the participation terms they accepted disclose it (`namedReportingTermsVersions` in the event
 * definition); there is no individual opt-out toggle. An agent who accepted an EARLIER terms version is named only if
 * they opted in under it (`leadershipNameConsent`), so no earlier choice is overridden. A grant can still switch
 * named reporting off for one leadership account (`namedAgentReporting: false`); it is on by default.
 *
 * Access: `eventLeadershipGrants/{eventId}_{uid}` (server-only), re-read on every request; a grant names the countries
 * the account may see. A superAdmin may view everything (for administration and demonstrations).
 *
 * Small groups: regional rows with fewer than MIN_GROUP campaigns are merged ("Other regions"), and dropped if the
 * merged row is still small. Pricing sentiment needs MIN_PRICE_CAMPAIGNS campaigns, each with at least
 * MIN_OPINIONS_PER_CAMPAIGN price opinions, per currency. AUD and NZD figures are never combined. The only filter is
 * the country (fixed groups), so repeated filtering can't isolate a smaller group.
 */
import { COLL, EventError, grantDocId, toMs } from './eventStore';
import { isLiveReservation, placeSummary } from './eventLedger';
import { PLACEHOLDER_AVATAR_URL } from '../../../utils/avatar';

export const MIN_GROUP = 3;
export const MIN_PRICE_CAMPAIGNS = 5;
export const MIN_OPINIONS_PER_CAMPAIGN = 3;
const DAY = 86400000;

/* ───────────────────────────── access ───────────────────────────── */

/** { allowed, canCombine, namedAgentReporting, role } for this viewer, or throws 403. */
export async function requireEventLeadership(db, { eventId, uid, config }) {
  if (!uid) throw new EventError('Unauthorized', 401, 'unauthenticated');
  const [userSnap, grantSnap] = await Promise.all([
    db.collection('users').doc(uid).get(),
    db.collection(COLL.grants).doc(grantDocId(eventId, uid)).get(),
  ]);
  if (userSnap.exists && userSnap.data()?.superAdmin === true) {
    return { allowed: [...config.countries], canCombine: true, namedAgentReporting: true, role: 'superAdmin' };
  }
  const g = grantSnap.exists ? grantSnap.data() : null;
  if (!g || g.status !== 'active') throw new EventError('Forbidden', 403, 'no-grant');
  const allowed = (Array.isArray(g.countries) ? g.countries : []).filter((c) => config.countries.includes(c));
  if (!allowed.length) throw new EventError('Forbidden', 403, 'no-grant');
  return { allowed, canCombine: allowed.length > 1, namedAgentReporting: g.namedAgentReporting !== false, role: 'leadership' };
}

/** How many agents "Leading Your Day Agents" lists (per selection), and only agents with a genuine price opinion. */
export const LEADERBOARD_SIZE = 10;

/** Pure: may this participant be named in leadership reporting, under the terms they accepted? */
export function namedInReporting(p, termsVersions = []) {
  if (!p) return false;
  if (typeof p.termsVersion === 'string' && termsVersions.includes(p.termsVersion)) return true;
  return p.leadershipNameConsent === true; // an explicit opt-in under earlier terms is still honoured
}

/** Pure: a profile photo URL that is safe to hand to an <img>: https, or (staging) a small inline image; else null. */
export function safeAvatarUrl(url, { placeholder = null } = {}) {
  if (typeof url !== 'string' || !url || url === placeholder) return null;
  if (/^https:\/\/[^\s"'<>]+$/i.test(url) && url.length <= 2048) return url;
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url) && url.length <= 120000) return url;
  return null;
}

/** Which countries a request may see: 'ALL' only with combined access; otherwise one allowed country. */
export function resolveSelection(access, requested) {
  const r = String(requested || '').toUpperCase();
  if (r === 'ALL' || !r) {
    if (access.canCombine) return { selected: 'ALL', countries: access.allowed };
    return { selected: access.allowed[0], countries: [access.allowed[0]] };
  }
  if (!access.allowed.includes(r)) throw new EventError('Forbidden', 403, 'country-not-allowed');
  return { selected: r, countries: [r] };
}

/* ───────────────────────────── helpers ───────────────────────────── */

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const rate = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 1000 : 0);
const round1 = (x) => Math.round(x * 10) / 10;

function zonedYMD(ms, tz) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
    .formatToParts(new Date(ms)).reduce((a, x) => ({ ...a, [x.type]: x.value }), {});
  return { ymd: `${p.year}-${p.month}-${p.day}`, dow: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday) };
}
/** Monday (in tz) of the week containing ms, as YYYY-MM-DD. */
export function weekStartOf(ms, tz) {
  const { ymd, dow } = zonedYMD(ms, tz);
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
const dayOf = (ms, tz) => zonedYMD(ms, tz).ymd;

const AU_STATE_NAMES = { NSW: 'New South Wales', VIC: 'Victoria', QLD: 'Queensland', WA: 'Western Australia', SA: 'South Australia', TAS: 'Tasmania', ACT: 'Australian Capital Territory', NT: 'Northern Territory' };
export function regionOf(c) {
  const raw = c.attribution.region || c.property?.state || null;
  if (!raw) return 'Region not recorded';
  if (c.attribution.country === 'AU') return AU_STATE_NAMES[String(raw).toUpperCase()] || String(raw);
  return String(raw);
}

const BUCKETS = [
  { bucket: 'More than 10% below', test: (g) => g < -10 },
  { bucket: '5–10% below', test: (g) => g >= -10 && g < -5 },
  { bucket: 'Within 5%', test: (g) => g >= -5 && g <= 5 },
  { bucket: '5–10% above', test: (g) => g > 5 && g <= 10 },
  { bucket: 'More than 10% above', test: (g) => g > 10 },
];

export const PRICING_METHOD = 'For each campaign, the median of its genuine buyer price opinions is compared with the agent’s own '
  + 'estimated price entered when the campaign was created (the reference used privately to set the buyer slider; it is not '
  + 'an advertised price, an asking price or a valuation). Only campaigns with at least '
  + `${MIN_OPINIONS_PER_CAMPAIGN} price opinions are used, and a currency group is shown only when at least ${MIN_PRICE_CAMPAIGNS} campaigns qualify. `
  + 'Buyers choose their opinion on a slider within 25% either side of that reference, so every gap is bounded to ±25%. '
  + 'Australian and New Zealand campaigns are reported separately in their own currency and never combined. '
  + 'This is anonymous buyer sentiment, not a valuation or an indication of an auction outcome.';

/** Pure: anonymous pricing sentiment for one currency group. */
export function pricingForCurrency(currency, campaigns) {
  const withRef = campaigns.filter((c) => Number(String(c.property?.price ?? '').replace(/[^0-9.]/g, '')) > 0);
  const used = withRef.filter((c) => c.figures.opinionAmounts.length >= MIN_OPINIONS_PER_CAMPAIGN);
  const base = { currency, campaignsWithReference: withRef.length, campaignsUsed: used.length, opinionsUsed: used.reduce((n, c) => n + c.figures.opinionAmounts.length, 0) };
  if (used.length < MIN_PRICE_CAMPAIGNS) {
    return { ...base, medianGapPct: null, withinFivePctShare: null, distribution: [], suppressed: true,
      suppressedReason: `Shown once at least ${MIN_PRICE_CAMPAIGNS} campaigns each have ${MIN_OPINIONS_PER_CAMPAIGN} or more price opinions (currently ${used.length}).` };
  }
  const gaps = used.map((c) => {
    const ref = Number(String(c.property.price).replace(/[^0-9.]/g, ''));
    return (median(c.figures.opinionAmounts) / ref - 1) * 100;
  });
  return {
    ...base,
    medianGapPct: round1(median(gaps)),
    withinFivePctShare: rate(gaps.filter((g) => Math.abs(g) <= 5).length, gaps.length),
    distribution: BUCKETS.map((b) => ({ bucket: b.bucket, share: rate(gaps.filter(b.test).length, gaps.length) })),
    suppressed: false,
    suppressedReason: null,
  };
}

/* ───────────────────────────── payload ───────────────────────────── */

/**
 * Pure. Inputs:
 *   config        effective event config
 *   campaigns     loadEventCampaigns(...).campaigns (all; filtered here)
 *   participants  [{ uid, status, country, officeKey, leadershipNameConsent }]
 *   places        summarisePlaces(...) (whole-event place pool)
 *   allocations   [{ status, expiresAtMs, country }]
 *   access        requireEventLeadership(...)
 *   selection     resolveSelection(...)
 *   names         { uid: { name, office } } for consenting agents only
 */
export function buildLeadershipPayload({ config, campaigns, participants, places = null, allocations = [], access, selection, names = {}, now = new Date(), timezone = 'Australia/Sydney' }) {
  const nowMs = now.getTime();
  const inScope = (country) => selection.countries.includes(country);
  const counted = campaigns.filter((c) => c.counted && inScope(c.attribution.country));
  const parts = participants.filter((p) => p.status === 'approved' && inScope(p.country));

  const sum = (list, k) => list.reduce((n, c) => n + c.figures[k], 0);
  const views = sum(counted, 'views');
  const priceOpinions = sum(counted, 'priceOpinions');
  const registrations = sum(counted, 'registrations');
  const offices = new Set(parts.map((p) => p.officeKey).filter(Boolean));

  const redeemedInScope = allocations.filter((a) => a.status === 'redeemed' && inScope(a.country)).length;
  const reservedInScope = allocations.filter((a) => isLiveReservation(a, nowMs) && inScope(a.country)).length;
  const sponsorship = {
    cap: config.sponsorship.cap,
    redeemed: redeemedInScope,
    reserved: reservedInScope,
    remaining: places ? places.remaining : null, // the cap is shared by both countries
    valueUtilised: { amount: redeemedInScope * config.sponsorship.valueAmount, currency: config.sponsorship.valueCurrency },
  };

  // Weekly performance and activation, in the event time zone.
  const weeks = new Map();
  const wk = (ms) => {
    const key = weekStartOf(ms, timezone);
    if (!weeks.has(key)) weeks.set(key, { weekStart: key, campaigns: 0, views: 0, priceOpinions: 0, registrations: 0 });
    return weeks.get(key);
  };
  const activationDays = new Map();
  for (const cpg of counted) {
    const enrolled = cpg.attribution.enrolledAtMs || toMs(cpg.attribution.enrolledAt) || toMs(cpg.property?.createdAt);
    if (enrolled) {
      wk(enrolled).campaigns += 1;
      const d = dayOf(enrolled, timezone);
      activationDays.set(d, (activationDays.get(d) || 0) + 1);
    }
    cpg.figures.viewTimes.forEach((t) => { wk(t).views += 1; });
    cpg.figures.opinionTimes.forEach((t) => { wk(t).priceOpinions += 1; });
    cpg.figures.registrationTimes.forEach((t) => { wk(t).registrations += 1; });
  }
  const weekly = [...weeks.values()].filter((w) => w.weekStart <= weekStartOf(nowMs, timezone)).sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  let cumulative = 0;
  const activation = [...activationDays.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, n]) => ({ date, campaigns: n, cumulative: (cumulative += n) }));

  // Countries (counts and rates only).
  const countries = selection.countries.map((country) => {
    const cs = counted.filter((x) => x.attribution.country === country);
    const ps = parts.filter((p) => p.country === country);
    const v = sum(cs, 'views'); const o = sum(cs, 'priceOpinions');
    return { country, agents: ps.length, offices: new Set(ps.map((p) => p.officeKey).filter(Boolean)).size, campaigns: cs.length, views: v, priceOpinions: o, registrations: sum(cs, 'registrations'), engagementRate: rate(o, v) };
  });

  // Regions, with small groups merged and (if still small) dropped.
  const regions = [];
  for (const country of selection.countries) {
    const byRegion = new Map();
    counted.filter((x) => x.attribution.country === country).forEach((x) => {
      const r = regionOf(x);
      if (!byRegion.has(r)) byRegion.set(r, []);
      byRegion.get(r).push(x);
    });
    const big = []; const small = [];
    byRegion.forEach((list, region) => (list.length >= MIN_GROUP ? big : small).push([region, list]));
    const row = (region, list, extra = {}) => {
      const v = sum(list, 'views'); const o = sum(list, 'priceOpinions');
      return { country, region, campaigns: list.length, views: v, priceOpinions: o, registrations: sum(list, 'registrations'), engagementRate: rate(o, v), ...extra };
    };
    big.sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).forEach(([region, list]) => regions.push(row(region, list)));
    const merged = small.flatMap(([, list]) => list);
    if (merged.length >= MIN_GROUP) regions.push(row(`Other regions (fewer than ${MIN_GROUP} campaigns each)`, merged, { suppressedGroup: true }));
  }

  // Pricing sentiment, per currency, never combined.
  const pricing = { method: PRICING_METHOD, byCurrency: [] };
  if (config.pricingIntelligence) {
    for (const country of selection.countries) {
      const currency = country === 'NZ' ? 'NZD' : 'AUD';
      pricing.byCurrency.push(pricingForCurrency(currency, counted.filter((x) => x.attribution.country === country)));
    }
  } else {
    pricing.disabled = true;
    pricing.disabledReason = 'Pricing sentiment is switched off until auction pricing requirements are confirmed.';
  }

  // "Leading Your Day Agents": participating agents named under their accepted terms (namedInReporting), within the
  // viewer's countries, when the grant allows named reporting (the default). Ranked by genuine price opinions, then
  // registered buyers, then views; only agents with at least one price opinion; top LEADERBOARD_SIZE. Per-agent
  // TOTALS only: never a buyer, an opinion amount, a vendor or an address.
  let topAgents = [];
  if (access.namedAgentReporting) {
    const termsVersions = config.namedReportingTermsVersions || [];
    const named = new Set(parts.filter((p) => namedInReporting(p, termsVersions) && names[p.uid]).map((p) => p.uid));
    const perAgent = new Map();
    counted.forEach((x) => {
      if (!named.has(x.attribution.agentUid)) return;
      const a = perAgent.get(x.attribution.agentUid) || { campaigns: 0, priceOpinions: 0, registrations: 0, views: 0, country: x.attribution.country };
      a.campaigns += 1; a.priceOpinions += x.figures.priceOpinions; a.registrations += x.figures.registrations; a.views += x.figures.views;
      perAgent.set(x.attribution.agentUid, a);
    });
    topAgents = [...perAgent.entries()]
      .filter(([, a]) => a.priceOpinions > 0)
      .sort(([ua, a], [ub, b]) => b.priceOpinions - a.priceOpinions || b.registrations - a.registrations || b.views - a.views || ua.localeCompare(ub))
      .slice(0, LEADERBOARD_SIZE)
      .map(([uid, a], i) => ({
        rank: i + 1,
        name: names[uid].name,
        avatarUrl: names[uid].avatarUrl || null,
        office: names[uid].office || null,
        country: a.country,
        campaigns: a.campaigns,
        priceOpinions: a.priceOpinions,
        views: a.views,
        registrations: a.registrations,
      }));
  }

  return {
    event: { id: config.id, name: config.name },
    scope: { allowed: access.allowed, selected: selection.selected, canCombine: access.canCombine },
    generatedAt: now.toISOString(),
    timezone,
    synthetic: config.synthetic === true,
    thresholds: { minGroup: MIN_GROUP, minPriceCampaigns: MIN_PRICE_CAMPAIGNS, minOpinionsPerCampaign: MIN_OPINIONS_PER_CAMPAIGN },
    overview: {
      participatingAgents: parts.length,
      participatingOffices: offices.size,
      campaignsCreated: counted.length,
      activeCampaigns: counted.filter((x) => x.status === 'live' || x.status === 'hidden').length,
      sponsorship,
      views,
      priceOpinions,
      registrations,
      engagementRate: rate(priceOpinions, views),
      registrationRate: rate(registrations, views),
    },
    weekly,
    activation,
    countries,
    regions,
    pricing,
    topAgents,
    notes: [
      'Only campaigns attributed to Your Day by Premarket’s server are included; test campaigns and campaigns removed by their agent are left out.',
      'Views exclude suspected link scanners and bots.',
      'Price opinions are genuine buyer opinions with a price; registrations are counted separately and are never linked to a price.',
      'Opinions Premarket has excluded (for example tests) or placed on hold are not counted.',
      `Regions with fewer than ${MIN_GROUP} campaigns are combined so no single property can be identified.`,
      `Engagement rate = price opinions ÷ views. Weeks start on Monday (${timezone === 'Pacific/Auckland' ? 'New Zealand' : 'Sydney'} time).`,
      'The sponsorship cap of 100 campaigns is shared by Australia and New Zealand.',
      ...(selection.selected === 'ALL' ? [] : ['Places remaining are for the whole event (both countries).']),
    ],
  };
}

/** Loads inputs and builds the payload for one viewer. */
export async function getLeadershipView(db, { eventId, uid, country, config, loadCampaigns }) {
  const access = await requireEventLeadership(db, { eventId, uid, config });
  const selection = resolveSelection(access, country);
  const [campaignData, partSnap, places, allocSnap] = await Promise.all([
    loadCampaigns(),
    db.collection(COLL.participants).where('eventId', '==', eventId).get(),
    placeSummary(db, eventId, config, { maxAgeMs: 60000 }),
    db.collection(COLL.allocations).where('eventId', '==', eventId).get(),
  ]);
  const participants = partSnap.docs.map((d) => {
    const p = d.data();
    return {
      uid: p.uid, status: p.status, country: p.country, officeKey: p.officeKey, termsVersion: p.termsVersion || null,
      leadershipNameConsent: p.leadershipNameConsent === true, declaredOffice: p.declaredOffice,
    };
  });
  const names = {};
  if (access.namedAgentReporting) {
    // Profiles are read only for agents who can be named, in the countries this viewer may see.
    const termsVersions = config.namedReportingTermsVersions || [];
    const named = participants.filter((p) => p.status === 'approved' && selection.countries.includes(p.country) && namedInReporting(p, termsVersions));
    const snaps = named.length ? await db.getAll(...named.map((p) => db.collection('users').doc(p.uid))) : [];
    snaps.forEach((s, i) => {
      if (!s.exists) return;
      const u = s.data();
      // An existing Premarket leaderboard preference is respected, never overridden: an agent whose account says
      // showLeaderboard: false is counted in the totals but not named.
      if (u.showLeaderboard === false) return;
      const name = `${u.firstName || ''} ${u.lastName || ''}`.trim();
      if (name) {
        names[s.id] = {
          name,
          office: named[i].declaredOffice?.name || null,
          avatarUrl: safeAvatarUrl(u.avatar, { placeholder: PLACEHOLDER_AVATAR_URL }),
        };
      }
    });
  }
  const allocations = allocSnap.docs.map((d) => { const a = d.data(); return { status: a.status, expiresAtMs: a.expiresAtMs, country: a.country }; });
  return buildLeadershipPayload({
    config, campaigns: campaignData.campaigns, participants, places, allocations, access, selection, names,
    timezone: selection.selected === 'NZ' ? 'Pacific/Auckland' : 'Australia/Sydney',
  });
}
