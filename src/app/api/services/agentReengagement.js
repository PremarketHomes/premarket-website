// HPH top-agent re-engagement: a one-off email ("Here's your Premarket report for …") to Harcourts Property Hub's
// strongest selling agents, each with a fresh copy of their campaign's existing Premarket PDF report attached.
//
// Never automatic. There is no cron and nothing runs on its own. A super-admin (Admin › Invoicing › Settings):
//   1. prepares a batch from live data (reads only, plus the batch record itself)
//   2. reviews each agent, the email and the PDF, and sends test copies to the approved inbox only (the weekly HPH
//      report's recipient, locked by hash in hphWeeklyRecipient.js)
//   3. sends to the agents, one request per agent, with a typed confirmation that names the exact list reviewed
//      (its hash). The batch must be under 48 hours old, so "current top 10" stays current.
// One email per agent per campaign key, ever: a claim on agentReengagementSends/{campaignKey}__{uid} (the same claim
// as every other Premarket notification, notificationService.claim) and the same key as Resend's Idempotency-Key.
//
// Selection (selectAgents, a pure function so every rule is tested):
//   ranking    the weekly HPH report's own leaderboard (hphWeeklyFigures.js with the live weekly config: opinion holds
//              and exclusions): genuine price opinions since HPH launched, credited to the SELLING agent (the owner,
//              or the unique HPH agent named on a roster-assigned listing), never to the BSO or office admin who
//              uploaded it. Test, hidden, pre-launch and staff-only campaigns, Premarket-excluded opinions (including
//              test opinions) and held opinions never count.
//   cross-check  the per-agent totals recomputed here must equal the leaderboard's, or nothing is prepared
//   excluded   Premarket administrators (super-admins: the email comes from the Premarket team), anyone who may not
//              receive a commercial email (commercialEligibility: inactive or disabled accounts, the account-wide
//              unsubscribe, the marketing-only unsubscribe, an address that isn't the verified sign-in email), agents
//              with no active campaign holding a price opinion (sold and archived campaigns don't count), and anyone
//              the super-admin removes. The list is never filled with made-up or zero results: if fewer agents
//              qualify, fewer are selected.
// Unsubscribe: this email's link is marketing-only (users.marketingUnsubscribed, /api/email-link/unsubscribe); it
// never stops operational emails, which only read the account-wide `unsubscribed` flag (left untouched here).
//   campaign   each agent's strongest active campaign: most price opinions, then registered buyers, then views, then
//              the newest.
//
// Privacy: the email carries counts only (views, price opinions, registered buyers, a median from 3+ opinions that
// the slider's limits couldn't have moved). Buyer identities are never read into the email. The attached PDF is the
// existing report, unchanged (reportService.generateReportPDF), going to the campaign's own selling agent, who already
// sees it in Premarket. A TEST copy's PDF has registered buyers' names and contact details anonymised. Nothing here changes Firestore rules, billing, the weekly report or other notifications; the two
// new collections are server-only (the rules' default deny).
import crypto from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../../firebase/adminApp';
import { loadHphSnapshot } from './hphWeeklyData';
import { computeHphWeeklyFigures, shortAddress, sliderLimits, median } from './hphWeeklyFigures';
import { getHphWeeklyConfig, reportOptions, isApprovedRecipient, maskEmail } from './hphWeeklyConfig';
import { campaignStatus } from './managedCampaignService';
import { checkRecipientEligibility, claim } from './notificationService';
import { buildReport, generateReportPDF } from './reportService';
import { separateOpinions } from './opinionPrivacy';
import { sendEmail, resend as resendClient } from './resendService';
import { resolveHeroImages } from './hphWeeklyHero';
import { loadTestCampaignIds } from './testCampaigns';
import { buildReengagementEmail } from './agentReengagementEmail';

export const BATCHES = 'agentReengagementBatches';
export const SENDS = 'agentReengagementSends';
export const DEFAULT_CAMPAIGN_KEY = 'hph-top10-2026-12';
export const TOP_N = 10;
export const RESERVE_N = 3;
export const REPLY_TO = 'knockknock@premarket.homes'; // the published contact inbox (Contact, Privacy and Terms pages)
export const SITE = 'https://premarket.homes';
export const CREATE_CAMPAIGN_PATH = '/dashboard/add'; // signed-out agents are sent to /login?returnTo=… and brought back
export const MAX_BATCH_AGE_MS = 48 * 3600e3;
export const TEST_COOLDOWN_MS = 15e3;
export const DAY_MS = 86400e3;
const INACTIVE = new Set(['sold', 'archived']);
const KEY_RE = /^[a-z0-9][a-z0-9-]{2,48}$/;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export const EXCLUSION_TEXT = {
  'no-unique-account': 'The listing names an agent who does not match exactly one HPH account',
  'removed-by-admin': 'Removed by a Premarket administrator',
  'premarket-team': 'Premarket administrator (super-admin): this email comes from the Premarket team',
  'email-not-sign-in-address': 'The account email is not the agent’s sign-in email',
  'no-active-campaign': 'No active campaign with a price opinion (sold and archived campaigns are not used)',
  'eligibility-check-failed': 'The account could not be checked, so it was left out',
  unsubscribed: 'Unsubscribed from Premarket emails',
  'no-user-document': 'No Premarket profile',
  'no-email': 'No email address on the account',
  'account-disabled': 'Account disabled',
  'auth-disabled': 'Sign-in disabled',
  'no-auth-account': 'No sign-in account',
  'marketing-unsubscribed': 'Unsubscribed from Premarket updates',
  'email-not-verified': 'Sign-in email not verified',
};
// Why each recipient may receive this commercial email (Spam Act 2003, inferred consent): an existing business
// relationship, checked for every recipient at selection and again at send time.
export const CONSENT_BASIS = 'Inferred consent: active Premarket agent account (verified sign-in email) that has run a Premarket campaign with HPH; message relates to their work as a selling agent; not opted out';
const exclusionText = (reason) => EXCLUSION_TEXT[reason] || (String(reason).startsWith('account-') ? `Account is ${String(reason).slice(8)}, not active` : String(reason));

export class ReengagementError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const norm = (s) => String(s ?? '').split(/\s+/).filter(Boolean).join(' ').toLowerCase();
const isAgentUser = (u) => Boolean(u?.agent || u?.isAgent || (Array.isArray(u?.roles) && u.roles.includes('agent')));
const fullName = (u) => `${u?.firstName || ''} ${u?.lastName || ''}`.trim();
const ms = (iso) => (iso ? Date.parse(iso) : NaN);
const priced = (o) => Number.isFinite(Number(o.offerAmount)) && Number(o.offerAmount) > 0;
const sha256 = (x) => crypto.createHash('sha256').update(x).digest('hex');
const toIso = (t) => {
  if (!t) return null;
  if (typeof t === 'string') return Number.isFinite(Date.parse(t)) ? new Date(t).toISOString() : null;
  if (typeof t.toDate === 'function') return t.toDate().toISOString();
  if (typeof t._seconds === 'number') return new Date(t._seconds * 1000).toISOString();
  if (typeof t.seconds === 'number') return new Date(t.seconds * 1000).toISOString();
  if (t instanceof Date) return t.toISOString();
  return null;
};
const httpsImages = (urls, max = 3) => (Array.isArray(urls) ? urls.filter((x) => typeof x === 'string' && /^https:\/\/[^\s"'<>]+$/.test(x)).slice(0, max) : []);
export const sendId = (campaignKey, uid) => `${campaignKey}__${uid}`;

/** The selling agent's uid, by the weekly report's rule: the owner, or the unique HPH agent named on a roster listing. */
export function sellingAgentUid(p, users) {
  if (p.agentId) {
    const want = norm(p.agentName);
    const m = want ? users.filter((u) => isAgentUser(u) && norm(fullName(u)) === want) : [];
    return m.length === 1 ? m[0].id : null;
  }
  return p.userId || null;
}

/**
 * A campaign's email figures from its opinion records ({ offerAmount, serious, excluded }), by the report's rules:
 * excluded opinions never count, each price opinion counts once, registered buyers are the report's Serious Buyers.
 * The median is only given from 3+ price opinions and only when the buyer slider's limits could not have moved it.
 */
export function campaignFigures(property, opinions, { views = 0, held = false } = {}) {
  const live = held ? [] : (opinions || []).filter((o) => o.excluded !== true);
  const amounts = live.filter(priced).map((o) => Number(o.offerAmount)).sort((a, b) => a - b);
  const med = amounts.length >= 3 ? median(amounts) : null;
  const limits = amounts.length ? sliderLimits(property, amounts) : null;
  const show = med !== null && limits && !limits.medianAffectedByLimits;
  return {
    views: Number(views) || 0,
    priceOpinions: amounts.length,
    registered: live.filter((o) => o.serious === true).length,
    medianOpinion: show ? med : null,
    medianWithheld: med === null ? (amounts.length ? 'fewer-than-3-opinions' : 'no-opinions') : show ? null : 'slider-limits',
    atSliderFloor: limits?.atFloor ?? 0,
    atSliderCeiling: limits?.atCeiling ?? 0,
  };
}

/**
 * Who gets the email, from a weekly-report snapshot and its figures. Pure.
 * @param people   Map uid -> { email, firstName, superAdmin, eligibility: {ok, reason}, emailMatchesAuth }
 * @param statuses Map propertyId -> 'live' | 'hidden' | 'archived' | 'sold'
 * @param removed  { uid: note } removed by the super-admin before sending
 */
export function selectAgents({ snap, figures, opts = {}, people, statuses, size = TOP_N, removed = {} }) {
  const START = ms(figures.period.start);
  const END = ms(figures.period.end);
  const inPeriod = (t) => Number.isFinite(t) && t >= START && t <= END;
  const users = snap.users || [];
  const staff = new Set(snap.staffUids || []);
  const testIds = new Set(snap.testCampaignIds || []);
  const holds = opts.opinionHolds || {};
  const manual = opts.leaderboardExclusions || {};
  const opinionsBy = new Map();
  for (const o of snap.opinions || []) { if (!opinionsBy.has(o.propertyId)) opinionsBy.set(o.propertyId, []); opinionsBy.get(o.propertyId).push(o); }
  const viewRows = new Map();
  for (const v of snap.views || []) viewRows.set(v.propertyId, (viewRows.get(v.propertyId) || 0) + 1);
  const byUid = new Map(users.map((u) => [u.id, u]));

  // Every campaign, by the weekly report's rules (hphWeeklyFigures.js).
  const agg = new Map();
  for (const p of snap.properties || []) {
    const created = ms(p.createdAt);
    const leftOut = p.hidden === true ? 'hidden' : testIds.has(p.id) || p.testCampaign === true ? 'test campaign'
      : staff.has(p.userId) && !p.agentId ? 'owned by HPH staff'
        : Number.isFinite(created) && created < START ? 'created before HPH launched on Premarket' : manual[p.id] || null;
    if (leftOut) continue;
    const held = Boolean(holds[p.id]);
    const ops = opinionsBy.get(p.id) || [];
    const uid = sellingAgentUid(p, users);
    const label = uid ? fullName(byUid.get(uid)) : (p.agentName || null);
    const key = uid || `name:${norm(label)}` || `campaign:${p.id}`;
    if (!agg.has(key)) agg.set(key, { key, uid, label, periodPriced: 0, periodViews: 0, campaigns: [] });
    const g = agg.get(key);
    g.periodPriced += held ? 0 : ops.filter((o) => o.excluded !== true && priced(o) && inPeriod(ms(o.createdAt))).length;
    g.periodViews += (snap.views || []).filter((v) => v.propertyId === p.id && inPeriod(ms(v.at))).length;
    const address = p.formattedAddress || p.address || '';
    g.campaigns.push({
      id: p.id, address, shortAddress: shortAddress(address), createdAt: p.createdAt || null, created, held,
      status: statuses.get(p.id) || null, imageUrls: Array.isArray(p.imageUrls) ? p.imageUrls : [],
      figures: campaignFigures(p, ops, { held, views: p.statsViews ?? viewRows.get(p.id) ?? 0 }),
    });
  }

  // The leaderboard, matched to the recomputed totals: any difference stops the batch.
  const mismatches = [];
  const rows = (figures.leaderboard || []).map((g) => {
    const matches = [...agg.values()].filter((a) => norm(a.label) === norm(g.agent));
    if (matches.length !== 1 || matches[0].periodPriced !== g.priceOpinions || matches[0].periodViews !== g.views) {
      mismatches.push({ agent: g.agent, leaderboard: { priceOpinions: g.priceOpinions, views: g.views }, recomputed: matches.map((m) => ({ priceOpinions: m.periodPriced, views: m.periodViews })) });
      return { g, a: matches.length === 1 ? matches[0] : null };
    }
    return { g, a: matches[0] };
  });

  const selected = [];
  const excluded = [];
  const reserve = [];
  for (const { g, a } of rows) {
    const base = { rank: g.rank, agent: g.agent, agentPriceOpinions: g.priceOpinions, agentViews: g.views };
    const exclude = (reason, extra = {}) => excluded.push({ ...base, uid: a?.uid || null, reason, reasonText: exclusionText(reason), ...extra });
    if (!a || !a.uid) { exclude('no-unique-account'); continue; }
    const uid = a.uid;
    const person = people.get(uid);
    if (removed[uid]) { exclude('removed-by-admin', { note: String(removed[uid]).slice(0, 200) }); continue; }
    if (!person) { exclude('eligibility-check-failed'); continue; }
    if (person.superAdmin === true) { exclude('premarket-team'); continue; }
    if (!person.eligibility?.ok) { exclude(person.eligibility?.reason || 'eligibility-check-failed'); continue; }
    if (person.marketingUnsubscribed === true) { exclude('marketing-unsubscribed'); continue; }
    if (!person.emailMatchesAuth) { exclude('email-not-sign-in-address'); continue; }
    if (person.emailVerified !== true) { exclude('email-not-verified'); continue; }
    const options = a.campaigns
      .filter((c) => !c.held && c.figures.priceOpinions > 0 && c.status && !INACTIVE.has(c.status))
      .sort((x, y) => (y.figures.priceOpinions - x.figures.priceOpinions) || (y.figures.registered - x.figures.registered)
        || (y.figures.views - x.figures.views) || ((y.created || 0) - (x.created || 0)));
    if (!options.length) {
      exclude('no-active-campaign', { campaigns: a.campaigns.map((c) => ({ address: c.shortAddress, status: c.status, priceOpinions: c.figures.priceOpinions })) });
      continue;
    }
    const [pick, ...others] = options;
    const row = {
      ...base, uid, firstName: person.firstName || String(g.agent).split(' ')[0], email: person.email,
      campaign: { id: pick.id, address: pick.address, shortAddress: pick.shortAddress, status: pick.status, createdAt: pick.createdAt, imageUrls: pick.imageUrls, figures: pick.figures },
      otherCampaigns: others.map((c) => ({ id: c.id, shortAddress: c.shortAddress, status: c.status, priceOpinions: c.figures.priceOpinions })),
    };
    if (selected.length < size) selected.push(row);
    else if (reserve.length < RESERVE_N) reserve.push(row);
  }
  return { selected, excluded, reserve, checks: { leaderboardRows: rows.length, mismatches } };
}

/** The exact list being approved: who, at which address, about which campaign, in rank order. */
export function listHash(selected) {
  return sha256(JSON.stringify((selected || []).map((r) => [r.uid, String(r.email || '').toLowerCase(), r.campaign.id])));
}
export const confirmPhrase = (batch) => `SEND ${batch.selected.length} EMAILS`;

/**
 * May this account receive a commercial (marketing) email? Every existing opt-out is respected: the account-wide
 * "unsubscribed" flag and inactive or disabled accounts (notificationService.checkRecipientEligibility), plus the
 * marketing-only opt-out this email's own Unsubscribe link sets (users.marketingUnsubscribed, which operational
 * emails ignore). The address must be the agent's verified sign-in email.
 */
export async function commercialEligibility(uid, user, auth = getAuth()) {
  const out = { eligibility: null, emailMatchesAuth: false, emailVerified: false, reason: null };
  try {
    out.eligibility = await checkRecipientEligibility(uid, user);
    if (out.eligibility.ok) {
      const a = await auth.getUser(uid);
      out.emailMatchesAuth = Boolean(user.email && a?.email && String(user.email).trim().toLowerCase() === String(a.email).trim().toLowerCase());
      out.emailVerified = a?.emailVerified === true;
    }
  } catch {
    out.eligibility = { ok: false, reason: 'eligibility-check-failed' };
  }
  out.reason = !out.eligibility.ok ? out.eligibility.reason
    : user?.marketingUnsubscribed === true ? 'marketing-unsubscribed'
      : !out.emailMatchesAuth ? 'email-not-sign-in-address'
        : !out.emailVerified ? 'email-not-verified' : null;
  return out;
}

/** Live data -> selection (reads only). */
export async function loadSelection({ db = adminDb, auth = getAuth(), now = new Date(), size = TOP_N, removed = {} } = {}) {
  const config = await getHphWeeklyConfig();
  const opts = reportOptions(config);
  const snap = await loadHphSnapshot(db, { now });
  const figures = computeHphWeeklyFigures(snap, opts);

  // Status of every campaign that could be picked (agents on the leaderboard), from the full campaign record.
  const ranked = new Set((figures.leaderboard || []).map((g) => norm(g.agent)));
  const statuses = new Map();
  const candidates = snap.properties.filter((p) => {
    const uid = sellingAgentUid(p, snap.users);
    const u = snap.users.find((x) => x.id === uid);
    return ranked.has(norm(uid ? fullName(u) : p.agentName));
  });
  await Promise.all(candidates.map(async (p) => {
    const d = await db.collection('properties').doc(p.id).get();
    if (d.exists) statuses.set(p.id, campaignStatus(d.data() || {}));
  }));

  // Each ranked agent's account: may they receive a commercial email? (commercialEligibility)
  const people = new Map();
  const uids = [...new Set(candidates.map((p) => sellingAgentUid(p, snap.users)).filter(Boolean))];
  await Promise.all(uids.map(async (uid) => {
    const d = await db.collection('users').doc(uid).get();
    const u = d.exists ? d.data() || {} : null;
    const c = await commercialEligibility(uid, u, auth);
    people.set(uid, {
      email: u?.email ? String(u.email).trim().toLowerCase() : null, firstName: u?.firstName || null, superAdmin: u?.superAdmin === true,
      eligibility: c.eligibility, marketingUnsubscribed: u?.marketingUnsubscribed === true, emailMatchesAuth: c.emailMatchesAuth, emailVerified: c.emailVerified,
    });
  }));

  const selection = selectAgents({ snap, figures, opts, people, statuses, size, removed });
  return { ...selection, snapshotAt: snap.snapshotAt, launchAt: figures.period.start };
}

async function getBatch(batchId, db = adminDb) {
  if (typeof batchId !== 'string' || !/^[a-z0-9-]{3,60}__\d{14}$/.test(batchId)) throw new ReengagementError('Invalid batch', 400);
  const snap = await db.collection(BATCHES).doc(batchId).get();
  if (!snap.exists) throw new ReengagementError('Batch not found', 404);
  return snap.data();
}

/** Super-admin: prepare a batch from live data. Writes only the batch record. Sends nothing. */
export async function prepareBatch({ adminUid, campaignKey = DEFAULT_CAMPAIGN_KEY, removed = {}, now = new Date(), db = adminDb, auth } = {}) {
  if (!KEY_RE.test(String(campaignKey))) throw new ReengagementError('Invalid campaign key', 400);
  const cleanRemoved = {};
  for (const [uid, note] of Object.entries(removed && typeof removed === 'object' ? removed : {})) {
    if (UID_RE.test(uid)) cleanRemoved[uid] = String(note || 'Removed').slice(0, 200);
  }
  const sel = await loadSelection({ db, auth: auth || getAuth(), now, removed: cleanRemoved });
  if (sel.checks.mismatches.length) {
    throw new ReengagementError('The selection does not match the weekly HPH leaderboard, so nothing was prepared. No email was sent.', 409);
  }
  if (!sel.selected.length) throw new ReengagementError('No agent qualifies right now. Nothing was prepared.', 409);
  // Agents this campaign key already reached stay on the list (they are part of it) but can never be emailed twice.
  const already = await Promise.all(sel.selected.map(async (r) => {
    const s = await db.collection(SENDS).doc(sendId(campaignKey, r.uid)).get();
    return s.exists ? s.data()?.status || null : null;
  }));
  sel.selected.forEach((r, i) => { r.priorStatus = already[i]; });
  const stamp = now.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const batchId = `${campaignKey}__${stamp}`;
  const batch = {
    batchId, campaignKey, status: 'prepared', preparedAt: now.toISOString(), preparedByUid: adminUid || null,
    snapshotAt: sel.snapshotAt, launchAt: sel.launchAt, size: TOP_N, removed: cleanRemoved,
    selected: sel.selected, excluded: sel.excluded,
    reserve: sel.reserve.map((r) => ({ rank: r.rank, agent: r.agent, agentPriceOpinions: r.agentPriceOpinions, address: r.campaign.shortAddress })),
    checks: sel.checks, listHash: listHash(sel.selected), approvedAt: null, approvedByUid: null, lastTest: null, testLog: [],
  };
  await db.collection(BATCHES).doc(batchId).set(batch);
  return batch;
}

/** The most recent batch, and the send records of its campaign key. */
export async function batchStatus({ batchId = null, db = adminDb } = {}) {
  let batch = null;
  if (batchId) batch = await getBatch(batchId, db);
  else {
    const all = await db.collection(BATCHES).get();
    batch = all.docs.map((d) => d.data()).sort((a, b) => String(b.preparedAt).localeCompare(String(a.preparedAt)))[0] || null;
  }
  if (!batch) return { batch: null, sends: [] };
  const sends = await db.collection(SENDS).where('campaignKey', '==', batch.campaignKey).get();
  return { batch, sends: sends.docs.map((d) => ({ id: d.id, ...d.data() })), confirmPhrase: confirmPhrase(batch) };
}

// ── building one agent's email + report (preview, test and live share this) ──────────────────────────────────────

/**
 * The report data for a TEST copy's PDF: registered buyers' names and contact details replaced, everything else as
 * the agent's copy, and the title marked TEST COPY. The PDF code itself is the agent's, unchanged; only its input
 * differs. Agents always receive their normal report.
 */
export function anonymiseReportForTest(report) {
  return {
    ...report,
    property: { ...report.property, title: `TEST COPY · ${report.property?.title || 'Untitled Property'}` },
    seriousBuyerDetails: (report.seriousBuyerDetails || []).map((b, i) => ({
      ...b, name: `Registered buyer ${i + 1} (anonymised in this test copy)`, email: 'Contact details hidden in test copy', phone: null,
      preferredLocations: [], minBudget: null, maxBudget: null,
    })),
  };
}

/** The agent's email and a FRESH copy of the campaign's existing PDF report, from the same moment's data. */
export async function buildForRecipient(row, { recipientEmail, ctaUrl, unsubscribeUrl, test = null, now = new Date(), db = adminDb, probe } = {}) {
  const report = await buildReport(row.campaign.id); // the existing report, unchanged (reportService.js)
  const property = report.property;
  if (!property || property.id !== row.campaign.id) throw new ReengagementError('The report does not match the selected campaign', 500);
  const status = campaignStatus(property);
  const sellerOk = property.agentId ? norm(property.agentName) === norm(row.agent) : property.userId === row.uid;
  const offers = await db.collection('offers').where('propertyId', '==', property.id).where('type', '==', 'opinion').get();
  const docs = offers.docs.map((d) => d.data());
  const sep = separateOpinions(docs, { withIdentity: false }); // the report's own counting and exclusion rules
  const shape = { price: property.price, toPrice: property.toPrice, showPriceRange: property.showPriceRange, priceGuide: property.priceGuide, priceEstimate: property.propertyJob?.price_estimate || null };
  const figures = campaignFigures(shape, sep.priceOpinions.map((o) => ({ offerAmount: o.offerAmount })), { views: property.stats?.views || 0 });
  figures.registered = sep.summary.serious;
  // The email and the attached report must agree.
  const checks = {
    propertyMatches: property.id === row.campaign.id,
    sellingAgentMatches: sellerOk,
    active: !INACTIVE.has(status),
    registeredMatchesReport: figures.registered === report.seriousCount,
    medianMatchesReport: figures.medianOpinion === null || figures.medianOpinion === report.combinedMedian,
    priceOpinionsMatchReport: figures.priceOpinions === report.priceOpinionCount, // the PDF's "Price Opinions"
    reportPriceOpinions: report.priceOpinionCount,
    dashboardPriceOpinions: sep.summary.opinions, // the campaign dashboard's "Price Opinions" (utils/opinionRecords.countsAsOpinion)
  };
  const pdf = await generateReportPDF(test ? anonymiseReportForTest(report) : report);
  const images = httpsImages(property.imageUrls);
  const [withHero] = await resolveHeroImages([{ imageUrls: images, imageUrl: images[0] || null }], probe ? { probe } : {});
  const address = shortAddress(property.formattedAddress || property.address) || row.campaign.shortAddress;
  const email = buildReengagementEmail({
    firstName: row.firstName, address, figures, hero: withHero?.hero || null, launchedAt: toIso(property.createdAt),
    asAt: now.toISOString(), ctaUrl, recipientEmail, unsubscribeUrl: unsubscribeUrl || (test ? TEST_UNSUBSCRIBE_URL : marketingUnsubscribeUrl(row.uid)), test,
  });
  const slug = address.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'Property';
  return {
    email, figures, checks, status, address,
    pdf: { filename: `${test ? 'TEST-' : ''}Premarket-Report-${slug}.pdf`, content: pdf, bytes: pdf.length, sha256: sha256(pdf), generatedAt: new Date().toISOString(), anonymised: Boolean(test) },
    heroKind: withHero?.hero?.kind || null,
  };
}

// The marketing-only unsubscribe, in the email's own header as well (mail apps show it as an Unsubscribe button).
export const listUnsubscribe = (url) => ({
  'List-Unsubscribe': `<${url}>, <mailto:${REPLY_TO}?subject=Unsubscribe>`,
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
});
const findRow = (batch, uid) => {
  const row = (batch.selected || []).find((r) => r.uid === uid);
  if (!row) throw new ReengagementError('That agent is not in this batch', 404);
  return row;
};

/** Super-admin preview of one agent's email (HTML) or report (PDF). Reads only; sends and writes nothing. */
export async function previewForAgent({ batchId, uid, now = new Date() }) {
  const batch = await getBatch(batchId);
  const row = findRow(batch, uid);
  // The preview's Unsubscribe link is the inert test one, so opening a preview can never unsubscribe the agent.
  return buildForRecipient(row, { recipientEmail: row.email, ctaUrl: `${SITE}${CREATE_CAMPAIGN_PATH}`, unsubscribeUrl: TEST_UNSUBSCRIBE_URL, now });
}

/** Super-admin: one TEST copy of one agent's email, sent ONLY to the approved inbox. Writes only the batch's test log. */
export async function sendTest({ batchId, uid, adminUid, requestId, now = new Date(), send = sendEmail, db = adminDb }) {
  if (typeof requestId !== 'string' || !REQUEST_ID_RE.test(requestId)) throw new ReengagementError('Invalid request', 400);
  const batch = await getBatch(batchId, db);
  const row = findRow(batch, uid);
  const config = await getHphWeeklyConfig();
  if (!isApprovedRecipient(config.recipient)) throw new ReengagementError('Save the approved recipient in the weekly HPH report panel first', 400);
  const last = batch.lastTest;
  if (last && last.requestId !== requestId && now.getTime() - Date.parse(last.at) < TEST_COOLDOWN_MS) {
    throw new ReengagementError('A test email was just sent. Wait a few seconds before sending another.', 429);
  }
  const built = await buildForRecipient(row, {
    recipientEmail: config.recipient, ctaUrl: `${SITE}${CREATE_CAMPAIGN_PATH}`, test: { agent: row.agent, maskedEmail: maskEmail(row.email) }, now, db,
  });
  let result;
  try {
    const res = await send({
      to: config.recipient, subject: built.email.subject, html: built.email.html, text: built.email.text,
      attachments: [{ filename: built.pdf.filename, content: built.pdf.content }], replyTo: REPLY_TO,
      headers: listUnsubscribe(TEST_UNSUBSCRIBE_URL), idempotencyKey: `reengage_test__${requestId}`,
    });
    result = { accepted: !res?.suppressed, suppressed: res?.suppressed === true, providerId: res?.data?.id || null, error: null };
  } catch (err) {
    result = { accepted: false, suppressed: false, providerId: null, error: String(err?.message || err).slice(0, 300) };
  }
  const entry = {
    at: now.toISOString(), byUid: adminUid || null, requestId, uid, agent: row.agent, address: built.address,
    recipient: maskEmail(config.recipient), figures: built.figures, checks: built.checks,
    report: { bytes: built.pdf.bytes, sha256: built.pdf.sha256, generatedAt: built.pdf.generatedAt }, ...result,
  };
  const ref = db.collection(BATCHES).doc(batchId);
  await db.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data() || {};
    tx.update(ref, { lastTest: entry, testLog: [entry, ...(cur.testLog || [])].slice(0, 30) });
  });
  return entry;
}

// ── signed links (keys derived from CRON_SECRET, one per purpose) ────────────────────────────────────────────────
const CLICK_PURPOSE = 'agent-reengagement-link/v1';
const UNSUBSCRIBE_PURPOSE = 'agent-marketing-unsubscribe/v1';
const CLICK_ID_RE = /^[a-z0-9-]{3,60}__[A-Za-z0-9_-]{1,128}$/;
const linkKey = (purpose, env) => (env.CRON_SECRET ? crypto.createHmac('sha256', env.CRON_SECRET).update(purpose).digest() : null);
function sign(id, purpose, env) {
  const key = linkKey(purpose, env);
  if (!key) return null;
  return `${Buffer.from(id).toString('base64url')}.${crypto.createHmac('sha256', key).update(id).digest('base64url').slice(0, 32)}`;
}
function verify(token, purpose, idRe, env) {
  const key = linkKey(purpose, env);
  if (!key || typeof token !== 'string' || token.length > 400) return null;
  const [idPart, sig] = token.split('.');
  if (!idPart || !sig || !/^[A-Za-z0-9_-]{32}$/.test(sig)) return null;
  const id = Buffer.from(idPart, 'base64url').toString('utf8');
  if (!idRe.test(id)) return null;
  const expected = crypto.createHmac('sha256', key).update(id).digest('base64url').slice(0, 32);
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
}

// The button: records that an agent pressed it (counts and times only), then always opens the create-campaign page.
export const linkToken = (id, env = process.env) => sign(id, CLICK_PURPOSE, env);
export const readLinkToken = (token, env = process.env) => verify(token, CLICK_PURPOSE, CLICK_ID_RE, env);
export const trackedCreateUrl = (id, env = process.env) => {
  const t = linkToken(id, env);
  return t ? `${SITE}/api/email-link/reengage?t=${t}` : `${SITE}${CREATE_CAMPAIGN_PATH}`;
};

// Unsubscribe from Premarket updates (marketing only). Never expires. Test copies and previews carry an inert link.
export const MARKETING_UNSUBSCRIBE_PATH = '/api/email-link/unsubscribe';
export const TEST_UNSUBSCRIBE_URL = `${SITE}${MARKETING_UNSUBSCRIBE_PATH}?t=test`;
export const marketingUnsubscribeToken = (uid, env = process.env) => sign(uid, UNSUBSCRIBE_PURPOSE, env);
export const readMarketingUnsubscribeToken = (token, env = process.env) => verify(token, UNSUBSCRIBE_PURPOSE, /^[A-Za-z0-9_-]{1,128}$/, env);
export const marketingUnsubscribeUrl = (uid, env = process.env) => {
  const t = marketingUnsubscribeToken(uid, env);
  return t ? `${SITE}${MARKETING_UNSUBSCRIBE_PATH}?t=${t}` : null;
};

/**
 * Records a marketing-only opt-out on the account. Operational emails (buyer registrations, campaign links, weekly
 * notices about the agent's own campaigns) do not read this flag, so they continue. The account-wide `unsubscribed`
 * flag is not touched.
 */
export async function recordMarketingUnsubscribe(uid, { now = new Date(), source = 'agent-reengagement-email', db = adminDb } = {}) {
  const ref = db.collection('users').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) return { recorded: false };
  if (snap.data()?.marketingUnsubscribed === true) return { recorded: true, already: true };
  await ref.update({ marketingUnsubscribed: true, marketingUnsubscribedAt: now.toISOString(), marketingUnsubscribedSource: source });
  return { recorded: true, already: false };
}
// Mail security scanners (Microsoft Safe Links, Proofpoint, Mimecast …) open links before the person does.
export const LIKELY_SCANNER_UA = /bot|crawl|spider|preview|scan|safelinks|proofpoint|mimecast|barracuda|python|curl|wget|headless|go-http|java\/|okhttp|axios|node-fetch|undici/i;

export async function recordClick(id, { userAgent = '', now = new Date(), db = adminDb } = {}) {
  const ref = db.collection(SENDS).doc(id);
  const scanner = !userAgent || LIKELY_SCANNER_UA.test(userAgent);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data()?.status !== 'sent') return { recorded: false };
    const d = snap.data();
    if (scanner) { tx.update(ref, { scannerOpens: (d.scannerOpens || 0) + 1 }); return { recorded: true, scanner: true }; }
    tx.update(ref, { clickCount: (d.clickCount || 0) + 1, firstClickAt: d.firstClickAt || now.toISOString(), lastClickAt: now.toISOString() });
    return { recorded: true, scanner: false };
  });
}

// ── the agent's campaigns, for the baseline (before sending) and the results (after) ────────────────────────────
export async function agentCampaignIds(uid, name, { db = adminDb, testIds } = {}) {
  const tests = testIds || await loadTestCampaignIds(db);
  const [own, roster] = await Promise.all([
    db.collection('properties').where('userId', '==', uid).get(),
    name ? db.collection('properties').where('agentName', '==', name).get() : Promise.resolve({ docs: [] }),
  ]);
  const out = new Map();
  for (const d of own.docs) { const p = d.data() || {}; if (!p.agentId) out.set(d.id, p); }
  for (const d of roster.docs) { const p = d.data() || {}; if (p.agentId && norm(p.agentName) === norm(name)) out.set(d.id, p); }
  return [...out.entries()]
    .filter(([id, p]) => !tests.has(id) && p.testCampaign !== true && p.hidden !== true)
    .map(([id, p]) => ({ id, createdAt: toIso(p.createdAt) }));
}

/**
 * Super-admin LIVE send to ONE agent of an approved batch. Requires the typed confirmation and the hash of the list
 * that was reviewed. Re-checks the recipient and the campaign at send time; never sends twice.
 */
export async function sendToAgent({ batchId, uid, adminUid, confirm, listHash: reviewedHash, now = new Date(), send = sendEmail, db = adminDb, auth }) {
  const batch = await getBatch(batchId, db);
  if (reviewedHash !== batch.listHash) throw new ReengagementError('This is not the list you reviewed. Reload and review it again.', 409);
  if (confirm !== confirmPhrase(batch)) throw new ReengagementError(`Type ${confirmPhrase(batch)} to confirm`, 400);
  if (now.getTime() - Date.parse(batch.preparedAt) > MAX_BATCH_AGE_MS) throw new ReengagementError('This batch is more than 48 hours old. Prepare a fresh one so the figures are current.', 409);
  const row = findRow(batch, uid);
  const unsub = marketingUnsubscribeUrl(uid);
  if (!unsub) throw new ReengagementError('The unsubscribe link cannot be created on this deployment, so nothing was sent.', 500);
  const bref = db.collection(BATCHES).doc(batchId);
  if (!batch.approvedAt) await bref.update({ status: 'sending', approvedAt: now.toISOString(), approvedByUid: adminUid || null });

  const id = sendId(batch.campaignKey, uid);
  const ref = db.collection(SENDS).doc(id);
  const claimed = await claim(ref, {
    type: 'agent_reengagement', campaignKey: batch.campaignKey, batchId, recipientUid: uid, recipientEmail: row.email, agent: row.agent,
    rank: row.rank, propertyId: row.campaign.id, address: row.campaign.shortAddress, createdAt: FieldValue.serverTimestamp(),
  });
  if (!claimed.proceed) return { sent: false, reason: claimed.reason };
  const skip = async (reason) => { await ref.update({ status: 'skipped', reason }); return { sent: false, reason }; };

  try {
    // The recipient, again, at send time: still eligible for a commercial email (every opt-out respected)?
    const userSnap = await db.collection('users').doc(uid).get();
    const user = userSnap.exists ? userSnap.data() : null;
    const commercial = await commercialEligibility(uid, user, auth || getAuth());
    if (commercial.eligibility?.reason === 'eligibility-check-failed') throw new Error('Could not confirm the account right now');
    if (commercial.reason) return await skip(commercial.reason);
    if (user.superAdmin === true) return await skip('premarket-team');
    const email = String(user.email).trim().toLowerCase();
    if (email !== String(row.email).toLowerCase()) return await skip('email-changed-since-review');

    const baseline = await agentCampaignIds(uid, row.agent, { db });
    const built = await buildForRecipient(row, { recipientEmail: email, ctaUrl: trackedCreateUrl(id), unsubscribeUrl: unsub, now, db });
    if (!built.checks.propertyMatches || !built.checks.sellingAgentMatches) return await skip('campaign-no-longer-theirs');
    if (!built.checks.active) return await skip('campaign-sold-or-archived');
    if (!built.checks.registeredMatchesReport || !built.checks.medianMatchesReport || !built.checks.priceOpinionsMatchReport) return await skip('figures-do-not-match-report');

    const res = await send({
      to: email, subject: built.email.subject, html: built.email.html, text: built.email.text,
      attachments: [{ filename: built.pdf.filename, content: built.pdf.content }], replyTo: REPLY_TO,
      headers: listUnsubscribe(unsub), idempotencyKey: id,
    });
    if (res?.suppressed) return await skip('suppressed-outside-production');
    await ref.update({
      status: 'sent', sentAt: now.toISOString(), providerId: res?.data?.id || null, subject: built.email.subject,
      figures: built.figures, tiles: built.email.tiles.map((t) => t.key), heroKind: built.heroKind,
      reportGeneratedAt: built.pdf.generatedAt, reportSha256: built.pdf.sha256, reportBytes: built.pdf.bytes, reportFilename: built.pdf.filename,
      baselineCampaignCount: baseline.length, baselineCampaignIds: baseline.map((c) => c.id),
      consent: { basis: CONSENT_BASIS, checkedAt: now.toISOString() }, unsubscribe: 'marketing-only',
      clickCount: 0, scannerOpens: 0, delivery: { lastEvent: 'sent', checkedAt: now.toISOString() },
    });
    return { sent: true, providerId: res?.data?.id || null };
  } catch (err) {
    const message = String(err?.message || err);
    console.error(`agent re-engagement send failed (${id}):`, message.slice(0, 200));
    // Same rule as notificationService: a definite Resend rejection sent nothing; anything else may have, so it is only
    // ever retried with the same Idempotency-Key (inside Resend's 24h window).
    try { await ref.update({ status: 'failed', uncertain: !/^Resend rejected the email/.test(message), lastError: message.slice(0, 300) }); } catch { /* logged above */ }
    return { sent: false, reason: 'send-failed' };
  }
}

/**
 * Super-admin results for a batch: delivery (from Resend, when asked), clicks, and repeat campaigns launched by each
 * recipient within 7 and 14 days of their email (the primary measure). Writes only the delivery status it read.
 */
export async function batchResults({ batchId, refreshDelivery = false, now = new Date(), db = adminDb, resend = null }) {
  const batch = await getBatch(batchId, db);
  const sendsSnap = await db.collection(SENDS).where('campaignKey', '==', batch.campaignKey).get();
  const testIds = await loadTestCampaignIds(db);
  const client = resend || (refreshDelivery ? resendClient() : null);
  const rows = [];
  for (const d of sendsSnap.docs) {
    const s = d.data();
    const row = { id: d.id, rank: s.rank, agent: s.agent, address: s.address, status: s.status, reason: s.reason || null, sentAt: s.sentAt || null, clickCount: s.clickCount || 0, firstClickAt: s.firstClickAt || null, delivery: s.delivery || null, baselineCampaignCount: s.baselineCampaignCount ?? null };
    if (s.status === 'sent') {
      if (client && s.providerId) {
        try {
          const r = await client.emails.get(s.providerId);
          const lastEvent = r?.data?.last_event || null;
          if (lastEvent) { row.delivery = { lastEvent, checkedAt: now.toISOString() }; await d.ref.update({ delivery: row.delivery }); }
        } catch { /* keep the last known status */ }
      }
      const sentMs = Date.parse(s.sentAt);
      const baseline = new Set(s.baselineCampaignIds || []);
      const later = (await agentCampaignIds(s.recipientUid, s.agent, { db, testIds }))
        .filter((c) => !baseline.has(c.id) && Date.parse(c.createdAt) > sentMs);
      row.launched7 = later.filter((c) => Date.parse(c.createdAt) <= sentMs + 7 * DAY_MS).length;
      row.launched14 = later.filter((c) => Date.parse(c.createdAt) <= sentMs + 14 * DAY_MS).length;
      row.launchedSince = later.length;
      row.daysSinceSent = Math.floor((now.getTime() - sentMs) / DAY_MS);
    }
    rows.push(row);
  }
  rows.sort((a, b) => (a.rank || 99) - (b.rank || 99));
  const sent = rows.filter((r) => r.status === 'sent');
  const summary = {
    recipients: (batch.selected || []).length,
    sent: sent.length,
    delivered: sent.filter((r) => ['delivered', 'opened', 'clicked'].includes(r.delivery?.lastEvent)).length,
    bounced: sent.filter((r) => ['bounced', 'complained'].includes(r.delivery?.lastEvent)).length,
    agentsClicked: sent.filter((r) => r.clickCount > 0).length,
    agentsLaunchedWithin7Days: sent.filter((r) => r.launched7 > 0).length,
    agentsLaunchedWithin14Days: sent.filter((r) => r.launched14 > 0).length,
    additionalCampaignsWithin14Days: sent.reduce((n, r) => n + (r.launched14 || 0), 0),
    additionalCampaignsSinceSent: sent.reduce((n, r) => n + (r.launchedSince || 0), 0),
  };
  return { batchId, campaignKey: batch.campaignKey, summary, rows };
}
