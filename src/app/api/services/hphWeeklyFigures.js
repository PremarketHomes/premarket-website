// HPH weekly report: figures. A pure function of a read-only snapshot (hphWeeklyData.js), so every number can be
// tested and re-checked. It is a direct port of the rules used for the approved 26 Nov 2026 edition (the Desktop
// template's data/figures.py), which mirror the app:
//
//   price opinion  offers type 'opinion', not excluded by Premarket (reportExclusion.excluded, incl. kind 'test'),
//                  with a price > 0. Interest registrations without a price are NEVER counted as price opinions.
//   serious buyer  Premarket's existing Serious Buyers figure (the campaign report's seriousCount, the dashboard's
//                  "Registered", leadership's registrations): offers type 'opinion' with serious === true, not excluded.
//                  `registrations` counts those records campaign by campaign, as every other screen does; `seriousBuyers`
//                  counts the buyers behind them, once each (same account, email or phone = same buyer; see
//                  hphWeeklyData.js). A registration is never linked to a price opinion and never counted as one.
//   views          propertyViews rows, ignoring suspected link scanners
//   left out       hidden campaigns, test campaigns, campaigns owned by HPH staff (BSO / office admin) with no assigned
//                  agent, campaigns created before HPH launched on Premarket, and any listed in leaderboardExclusions
//   opinion holds  the campaign still counts as a campaign, but none of its opinions are counted anywhere
//   selling agent  the owner, or the unique HPH agent named in agentName for roster-assigned listings
//   leaderboard    since launch; agents with >= 1 price opinion, ranked by price opinions, then conversion
//                  (price opinions ÷ views), then views; an agent's campaigns are combined
//   NEW            the agent's first campaign was created in the last 7 days
//
// Case studies are chosen automatically from the latest reporting week (the 7 days before the snapshot), on recorded
// buyer activity only, with no score. A campaign qualifies with at least MIN_CASE_STUDY_OPINIONS price opinions IN THAT
// WEEK, from an agent not already chosen, and never if it was featured in an earlier edition. Qualifying campaigns are
// compared one fact at a time, each deciding only when everything before it is equal: serious buyers identified that
// week, then price opinions that week, then conversion (price opinions ÷ views that week), then speed (minutes from a
// surge of buyer views to the first price opinion), then views that week. When fewer than two campaigns qualify, only
// those that do are featured and a flag explains why: nothing is ever made up.
//
// Buyer privacy: the snapshot holds no buyer identity at all. A median is only computed from 3 or more price
// opinions (the app's rule) and only shown when the slider's limits could not have moved it.
import { computePriceOpinionRange } from '../../utils/priceOpinionRange';

export const HPH_OFFICE_ID = 'ioxigzf4hcRtowqL4C94';
export const HPH_LAUNCH_AT = '2026-10-22T16:57:35+10:00'; // the HPH office was created on Premarket
export const MIN_CASE_STUDY_OPINIONS = 5;
export const LEADERBOARD_ROWS = 6;
const WEEK_MS = 7 * 86400e3;

const ms = (iso) => (iso ? Date.parse(iso) : NaN);
const round1 = (x) => Math.round(x * 10) / 10;
// The buyers behind a list of registrations, once each. A registration without a reference can't be matched to any
// other, so it is its own buyer.
const buyerKey = (o, i) => o.buyerRef || `${o.propertyId}#${o.createdAt}#${i}`;
const uniqueBuyers = (regs) => new Set(regs.map(buyerKey)).size;
const norm = (s) => String(s ?? '').split(/\s+/).filter(Boolean).join(' ').toLowerCase();
const isAgent = (u) => Boolean(u?.agent || u?.isAgent || (Array.isArray(u?.roles) && u.roles.includes('agent')));

export function median(sorted) {
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** '68 Azzurra Dr, Varsity Lakes QLD 4227, Australia' -> '68 Azzurra Dr, Varsity Lakes'. */
export function shortAddress(addr) {
  const parts = String(addr || '').split(',').map((x) => x.trim()).filter((x) => x && x !== 'Australia')
    .map((x) => x.replace(/\s+(QLD|NSW|VIC|SA|WA|TAS|NT|ACT)\b.*$/, ''))
    .filter((x) => !/^(QLD|NSW|VIC|SA|WA|TAS|NT|ACT)?\s*\d{4}$/.test(x));
  return parts.slice(0, 2).join(', ');
}

/** A single advertised number ('1250000', '1,250,000', '$1,250,000', 1250000), else null. Ranges / text: null. */
export function singlePrice(p) {
  if (p?.showPriceRange === true || (p?.toPrice !== undefined && p?.toPrice !== null && p?.toPrice !== '')) return null;
  const v = p?.price;
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== 'string' || !/^\s*\$?\s*\d[\d,]*(\.\d+)?\s*$/.test(v)) return null;
  const n = Number(v.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** First moment views arrived at >= threshold per 10 minutes, and what followed (all timestamped facts). */
export function surge(viewTimes, opinionTimes, { threshold = 8, windowMs = 600e3 } = {}) {
  for (let i = 0; i < viewTimes.length; i += 1) {
    const t = viewTimes[i];
    let n = 0;
    for (let j = i; j < viewTimes.length && viewTimes[j] - t <= windowMs; j += 1) n += 1;
    if (n >= threshold) {
      const after = opinionTimes.filter((x) => x >= t);
      const win = (h) => ({
        views: viewTimes.filter((w) => w >= t && w <= t + h * 3600e3).length,
        priceOpinions: after.filter((x) => x <= t + h * 3600e3).length,
      });
      return {
        at: new Date(t).toISOString(),
        firstOpinionMinutes: after.length ? Math.round((after[0] - t) / 60e3) : null,
        h1: win(1), h2: win(2), h4: win(4),
      };
    }
  }
  return null;
}

/**
 * Opinions sitting on the buyer slider's limits, and whether they could move the median. The slider runs from
 * roundToStep(base × 0.75) to roundToStep(base × 1.25) (computePriceOpinionRange, the app's own function). An opinion
 * AT a limit means "this much or further", so the median is only reliable when the same median results with every
 * floor opinion pushed to -infinity and every ceiling opinion to +infinity.
 */
export function sliderLimits(property, amounts) {
  if (!amounts.length) return null;
  const { min, max } = computePriceOpinionRange({
    price: property.price, priceGuide: property.priceGuide, propertyJob: property.priceEstimate ? { price_estimate: property.priceEstimate } : undefined,
  });
  const sorted = [...amounts].sort((a, b) => a - b);
  const atFloor = sorted.filter((x) => x <= min).length;
  const atCeiling = sorted.filter((x) => x >= max).length;
  const stretched = sorted.map((x) => (x <= min ? -Infinity : x >= max ? Infinity : x)).sort((a, b) => a - b);
  const med = sorted.length >= 3 ? median(sorted) : null;
  const medStretched = sorted.length >= 3 ? median(stretched) : null;
  return { sliderMin: min, sliderMax: max, atFloor, atCeiling, medianAffectedByLimits: med !== null && med !== medStretched };
}

/**
 * @param snap  { snapshotAt, users[], staffUids[], properties[], opinions[], views[], testCampaignIds[], pricing }
 * @param opts  { launchAt, opinionHolds {id: reason}, leaderboardExclusions {id: reason}, featuredHistory [id],
 *               forceFeatured [id] }
 *   forceFeatured: rebuild a past edition with ITS case studies, in its order, instead of choosing them again
 *   (a campaign that can no longer be found is reported in `missingFeatured`).
 */
export function computeHphWeeklyFigures(snap, opts = {}) {
  const launchAt = opts.launchAt || HPH_LAUNCH_AT;
  const holds = opts.opinionHolds || {};
  const manual = opts.leaderboardExclusions || {};
  const featuredBefore = new Set(opts.featuredHistory || []);
  const minOpinions = opts.minCaseStudyOpinions ?? MIN_CASE_STUDY_OPINIONS;
  const END = ms(snap.snapshotAt);
  const START = ms(launchAt);
  const WEEK_START = END - WEEK_MS;
  const inPeriod = (t) => Number.isFinite(t) && t >= START && t <= END;
  const inWeek = (t) => Number.isFinite(t) && t >= WEEK_START && t <= END;

  const users = new Map((snap.users || []).map((u) => [u.id, u]));
  const name = (uid) => (users.has(uid) ? `${users.get(uid).firstName || ''} ${users.get(uid).lastName || ''}`.trim() : null);
  const staff = new Set(snap.staffUids || []);
  const testIds = new Set(snap.testCampaignIds || []);
  const sellingAgent = (p) => {
    if (p.agentId) {
      const m = [...users.keys()].filter((uid) => isAgent(users.get(uid)) && norm(name(uid)) === norm(p.agentName));
      return m.length === 1 ? [m[0], name(m[0])] : [null, p.agentName || null];
    }
    return [p.userId, name(p.userId)];
  };

  const opinionsBy = new Map();
  for (const o of snap.opinions || []) {
    if (!opinionsBy.has(o.propertyId)) opinionsBy.set(o.propertyId, []);
    opinionsBy.get(o.propertyId).push(o);
  }
  const viewsBy = new Map();
  for (const v of snap.views || []) {
    const t = ms(v.at);
    if (!Number.isFinite(t)) continue;
    if (!viewsBy.has(v.propertyId)) viewsBy.set(v.propertyId, []);
    viewsBy.get(v.propertyId).push(t);
  }
  const priced = (o) => Number.isFinite(Number(o.offerAmount)) && Number(o.offerAmount) > 0;

  const campaigns = [];
  for (const p of snap.properties || []) {
    const created = ms(p.createdAt);
    const reason = p.hidden === true ? 'hidden'
      : testIds.has(p.id) || p.testCampaign === true ? 'test campaign'
        : staff.has(p.userId) && !p.agentId ? 'owned by HPH staff'
          : Number.isFinite(created) && created < START ? 'created before HPH launched on Premarket'
            : manual[p.id] || null;
    const all = opinionsBy.get(p.id) || [];
    const live = holds[p.id] ? [] : all.filter((o) => o.excluded !== true);
    const pricedList = live.filter(priced).sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
    // Serious buyers: the app's own definition (any serious record, including older ones that also carried a price).
    const regs = live.filter((o) => o.serious === true).map((o, i) => ({ ...o, buyerRef: buyerKey(o, i) }));
    const weekRegs = regs.filter((o) => inWeek(ms(o.createdAt)));
    const views = (viewsBy.get(p.id) || []).sort((a, b) => a - b);
    const [agentUid, agent] = sellingAgent(p);
    campaigns.push({
      id: p.id, property: p, address: p.formattedAddress || p.address || '', shortAddress: shortAddress(p.formattedAddress || p.address),
      agentUid, agent, createdAt: p.createdAt || null, created, leftOut: reason, held: Boolean(holds[p.id]),
      views: views.length, statsViews: p.statsViews ?? null,
      priceOpinions: pricedList.length, registrations: regs.length, seriousBuyers: uniqueBuyers(regs), excludedOpinions: all.length - live.length,
      periodViews: views.filter(inPeriod).length,
      periodPriceOpinions: pricedList.filter((o) => inPeriod(ms(o.createdAt))).length,
      periodRegistrations: regs.filter((o) => inPeriod(ms(o.createdAt))).length,
      weekViews: views.filter(inWeek).length,
      weekPriceOpinions: pricedList.filter((o) => inWeek(ms(o.createdAt))).length,
      weekRegistrations: weekRegs.length,
      weekSeriousBuyers: uniqueBuyers(weekRegs),
      _priced: pricedList, _views: views, _regs: regs,
    });
  }
  const eligible = campaigns.filter((c) => !c.leftOut);

  const agg = new Map();
  for (const c of eligible) {
    const k = c.agentUid || c.agent || `campaign:${c.id}`;
    if (!agg.has(k)) agg.set(k, { key: k, agent: c.agent, priceOpinions: 0, views: 0, registrations: 0, campaigns: [], allCampaigns: [], campaignCount: 0, firstCampaignAt: null });
    const g = agg.get(k);
    g.priceOpinions += c.periodPriceOpinions;
    g.views += c.periodViews;
    g.registrations += c.periodRegistrations;
    if (!Number.isFinite(c.created) || c.created >= START) {
      g.campaignCount += 1;
      g.allCampaigns.push(c.shortAddress);
      if (Number.isFinite(c.created) && (g.firstCampaignAt === null || c.created < g.firstCampaignAt)) g.firstCampaignAt = c.created;
    }
    if (c.periodPriceOpinions) g.campaigns.push(c.shortAddress);
  }
  for (const g of agg.values()) {
    g.conversionPct = g.views ? round1((100 * g.priceOpinions) / g.views) : null;
    g.newThisWeek = g.firstCampaignAt !== null && g.firstCampaignAt >= WEEK_START;
    g.firstCampaignAt = g.firstCampaignAt === null ? null : new Date(g.firstCampaignAt).toISOString();
  }
  const rankCmp = (a, b) => (b.priceOpinions - a.priceOpinions) || ((b.conversionPct || 0) - (a.conversionPct || 0))
    || (b.views - a.views) || String(a.agent || '').localeCompare(String(b.agent || ''));
  const board = [...agg.values()].filter((g) => g.priceOpinions > 0).sort(rankCmp).map((g, i) => ({ ...g, rank: i + 1 }));
  const roster = [...agg.values()].filter((g) => g.campaignCount > 0).sort(rankCmp);

  // ── serious buyers across HPH: each buyer once, however many registrations or campaigns ──
  const periodRegs = eligible.flatMap((c) => c._regs.filter((o) => inPeriod(ms(o.createdAt))));
  const firstSeen = new Map();
  for (const o of periodRegs) {
    const t = ms(o.createdAt);
    if (!firstSeen.has(o.buyerRef) || t < firstSeen.get(o.buyerRef)) firstSeen.set(o.buyerRef, t);
  }

  // ── case studies: the latest reporting week, recorded buyer activity only, one fact at a time (no score) ──
  const weekConv = (c) => (c.weekViews ? c.weekPriceOpinions / c.weekViews : 0);
  const speed = (c) => {
    const s = surge(c._views, c._priced.map((o) => ms(o.createdAt)));
    return s && s.firstOpinionMinutes !== null ? s.firstOpinionMinutes : Infinity;
  };
  const candidates = eligible
    .filter((c) => !c.held && !featuredBefore.has(c.id) && c.weekPriceOpinions >= minOpinions && (c.agentUid || c.agent))
    .map((c) => ({ c, minutes: speed(c) }))
    .sort((x, y) => {
      const [a, b] = [x.c, y.c];
      return (b.weekSeriousBuyers - a.weekSeriousBuyers) || (b.weekPriceOpinions - a.weekPriceOpinions) || (weekConv(b) - weekConv(a))
        || ((x.minutes === y.minutes) ? 0 : x.minutes < y.minutes ? -1 : 1) || (b.weekViews - a.weekViews) || (b.priceOpinions - a.priceOpinions);
    })
    .map(({ c }) => c);
  const forced = Array.isArray(opts.forceFeatured) ? opts.forceFeatured : null;
  const chosen = forced ? forced.map((id) => campaigns.find((c) => c.id === id)).filter(Boolean) : [];
  const missingFeatured = forced ? forced.filter((id) => !campaigns.some((c) => c.id === id)) : [];
  for (const c of forced ? [] : candidates) {
    const k = c.agentUid || c.agent;
    if (chosen.some((x) => (x.agentUid || x.agent) === k)) continue;
    chosen.push(c);
    if (chosen.length === 2) break;
  }
  const featured = chosen.map((c) => caseStudyFacts(c));
  const featuredSeriousBuyers = uniqueBuyers(chosen.flatMap((c) => c._regs)); // a buyer on both counts once

  const flags = [];
  if (featured.length < 2) {
    flags.push({
      code: 'insufficient-case-studies',
      message: featured.length === 0
        ? `No campaign received ${minOpinions} or more price opinions in the last 7 days, so this edition has no case study.`
        : `Only one campaign received ${minOpinions} or more price opinions in the last 7 days (from an agent not already featured), so this edition has one case study instead of two.`,
    });
  }
  for (const f of featured) {
    if (f.medianOpinion !== null && f.limits?.medianAffectedByLimits) {
      flags.push({ code: 'median-withheld', message: `${f.shortAddress}: too many opinions sit at the buyer slider's limits for a reliable median, so no median is shown.` });
    }
  }
  if (!board.length) flags.push({ code: 'empty-leaderboard', message: 'No agent has a price opinion since launch, so the leaderboard is empty.' });

  return {
    snapshotAt: new Date(END).toISOString(),
    period: { start: new Date(START).toISOString(), end: new Date(END).toISOString(), weekStart: new Date(WEEK_START).toISOString() },
    totals: {
      priceOpinions: eligible.reduce((s, c) => s + c.periodPriceOpinions, 0),
      views: eligible.reduce((s, c) => s + c.periodViews, 0),
      registrations: eligible.reduce((s, c) => s + c.periodRegistrations, 0),
      seriousBuyers: firstSeen.size,
      agentsOnBoard: board.length,
      agentsWithCampaigns: roster.length,
      campaigns: roster.reduce((s, g) => s + g.campaignCount, 0),
      newAgentsThisWeek: roster.filter((g) => g.newThisWeek).length,
    },
    week: {
      priceOpinions: eligible.reduce((s, c) => s + c.weekPriceOpinions, 0),
      views: eligible.reduce((s, c) => s + c.weekViews, 0),
      newCampaigns: eligible.filter((c) => Number.isFinite(c.created) && c.created >= WEEK_START && c.created <= END).length,
      registrations: periodRegs.filter((o) => inWeek(ms(o.createdAt))).length,
      // buyers whose first serious registration since launch came in the last 7 days
      newSeriousBuyers: [...firstSeen.values()].filter((t) => inWeek(t)).length,
    },
    leaderboard: board.map(({ key, ...g }) => g),
    roster: roster.map((g) => ({ agent: g.agent, campaignCount: g.campaignCount, priceOpinions: g.priceOpinions, views: g.views, newThisWeek: g.newThisWeek })),
    featured,
    featuredSeriousBuyers,
    ...(forced ? { forcedFeatured: true, missingFeatured } : {}),
    candidatesConsidered: candidates.length,
    flags,
    leftOut: campaigns.filter((c) => c.leftOut).map((c) => ({ id: c.id, address: c.shortAddress, reason: c.leftOut })),
    held: campaigns.filter((c) => c.held).map((c) => ({ id: c.id, address: c.shortAddress, reason: holds[c.id] })),
    pricing: snap.pricing || null,
  };
}

function caseStudyFacts(c) {
  const amounts = c._priced.map((o) => Number(o.offerAmount)).sort((a, b) => a - b);
  const listed = singlePrice(c.property);
  const limits = sliderLimits(c.property, amounts);
  const med = amounts.length >= 3 ? median(amounts) : null; // the app's rule: no median below 3
  const showMedian = med !== null && limits && !limits.medianAffectedByLimits;
  const opinionTimes = c._priced.map((o) => ms(o.createdAt));
  const firstViewAt = c._views.length ? c._views[0] : null;
  const firstOpinionAt = opinionTimes.length ? opinionTimes[0] : null;
  return {
    id: c.id,
    address: c.address,
    shortAddress: c.shortAddress,
    suburb: c.shortAddress.split(', ').pop(),
    agent: c.agent,
    firstName: String(c.agent || '').split(' ')[0] || 'The agent',
    createdAt: c.createdAt,
    imageUrl: c.property.imageUrl || null,
    imageUrls: Array.isArray(c.property.imageUrls) ? c.property.imageUrls : (c.property.imageUrl ? [c.property.imageUrl] : []),
    views: c.views,
    statsViews: c.statsViews,
    priceOpinions: c.priceOpinions,
    registrations: c.registrations,
    seriousBuyers: c.seriousBuyers,
    weekPriceOpinions: c.weekPriceOpinions,
    weekViews: c.weekViews,
    weekRegistrations: c.weekRegistrations,
    weekSeriousBuyers: c.weekSeriousBuyers,
    conversionPct: c.views ? round1((100 * c.priceOpinions) / c.views) : null,
    listedPrice: listed,
    medianOpinion: showMedian ? med : null,
    medianComputed: med,
    medianVsPricePct: showMedian && listed ? round1(((med - listed) / listed) * 100) : null,
    lowOpinion: amounts[0] ?? null,
    highOpinion: amounts[amounts.length - 1] ?? null,
    limits,
    surge: surge(c._views, opinionTimes),
    firstViewAt: firstViewAt === null ? null : new Date(firstViewAt).toISOString(),
    firstOpinionAt: firstOpinionAt === null ? null : new Date(firstOpinionAt).toISOString(),
    minutesFirstViewToFirstOpinion: firstViewAt !== null && firstOpinionAt !== null && firstOpinionAt >= firstViewAt ? Math.round((firstOpinionAt - firstViewAt) / 60e3) : null,
  };
}
