// Campaign milestone emails, platform-wide: one email to a campaign's selling agent when it reaches 3 genuine buyer
// price opinions, and one when it reaches 10. Off until a super-admin switches it on (Admin › Invoicing › Settings).
//
// How it runs: a Vercel cron every 15 minutes (/api/cron/campaign-milestones). It never touches the buyer's
// submission: opinions are saved by the buyer page as before, and this job only reads them afterwards, so nothing here
// can slow down or break a submission.
//
//   counting      the corrected report's own rule (opinionPrivacy.separateOpinions → summary.priceCount, the PDF and
//                 Send Report "Price Opinions"): priced opinions only; a registration without a price never counts; an
//                 older record holding both a price and a registration counts once; excluded opinions (including
//                 test submissions) never count. A campaign whose opinions are on hold (the weekly report's
//                 opinionHolds) is not processed while the hold lasts.
//   once only     one durable record per (campaign, milestone) in the server-only `emailLog` collection, claimed in
//                 a transaction (notificationService.claim: the same machinery as every other operational email), plus
//                 the same key as Resend's Idempotency-Key. Runs never overlap (a lock on the config document), so
//                 simultaneous submissions, retries and deployments can never send a milestone twice.
//   highest only  a campaign that has passed both 3 and 10 by the time it is processed gets the 10 email only; the 3
//                 is recorded as superseded.
//   no backlog    switching on stamps `enabledFrom`. A milestone the campaign had already reached at that moment (its
//                 genuine opinions created at or before enabledFrom; a record with no time counts as before) is
//                 recorded as reached-before-activation and never emailed. Later milestones can still be reached.
//   recipient     the campaign's selling agent (teamAccess.sellingAgentOfProperty) who is also its owner, so the
//                 report link opens for them under the existing access rules; an agent account (not a Premarket
//                 super-admin) that passes the same commercial-email checks as the re-engagement email: active
//                 account, not unsubscribed from anything, not opted out of marketing, verified sign-in address.
//                 Sold, archived, removed and test campaigns are skipped. Every skip is recorded with its reason.
//   content       no buyer details, no prices, no attachment: a link to the signed-in report, a marketing-only
//                 unsubscribe link (with one-click List-Unsubscribe headers) and Reply-To knockknock@premarket.homes.
import crypto from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../../firebase/adminApp';
import { claim, finish } from './notificationService';
import { separateOpinions } from './opinionPrivacy';
import { campaignStatus } from './managedCampaignService';
import { sellingAgentOfProperty } from './teamAccess';
import { isAgent } from '../../utils/roles';
import { isTestCampaignId } from './testCampaigns';
import { getHphWeeklyConfig, reportOptions, isApprovedRecipient, maskEmail } from './hphWeeklyConfig';
import { commercialEligibility, marketingUnsubscribeUrl, listUnsubscribe, TEST_UNSUBSCRIBE_URL, REPLY_TO, SITE } from './agentReengagement';
import { shortAddress } from './hphWeeklyFigures';
import { resolveHeroImages } from './hphWeeklyHero';
import { sendEmail } from './resendService';
import { buildMilestoneEmail, MILESTONES } from './campaignMilestoneEmail';

export { MILESTONES };
export const LOG = 'emailLog';
export const LOG_TYPE = 'campaign_milestone';
export const CONFIG_PATH = ['adminConfig', 'campaignMilestones'];
export const RUN_LOCK_MS = 110e3; // longer than the cron's maxDuration (90 s): a run can never overlap the next
export const OVERLAP_MS = 5 * 60e3; // each run re-reads 5 minutes before the last one finished
// A time budget, not a count: every candidate is processed unless the run is close to its 90 s limit, and then the rest
// carry over to the next run (a count cap could make the next run repeat the same first campaigns when many share a
// timestamp, never reaching the others).
export const RUN_BUDGET_MS = 60e3;
export const TEST_COOLDOWN_MS = 15e3;
const TERMINAL = new Set(['sent', 'skipped', 'needs-review']);

export const milestoneKey = (propertyId, milestone) => `${LOG_TYPE}__${propertyId}__${milestone}`;
export const reportUrl = (propertyId) => `${SITE}/dashboard/property/${encodeURIComponent(propertyId)}`;
const configRef = (db) => db.collection(CONFIG_PATH[0]).doc(CONFIG_PATH[1]);
const toMs = (t) => {
  if (!t) return NaN;
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (typeof t._seconds === 'number') return t._seconds * 1000;
  if (typeof t.seconds === 'number') return t.seconds * 1000;
  return Date.parse(t);
};
const httpsImages = (urls, max = 3) => (Array.isArray(urls) ? urls.filter((x) => typeof x === 'string' && /^https:\/\/[^\s"'<>]+$/.test(x)).slice(0, max) : []);

export class MilestoneError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

// ── configuration (adminConfig: server-only, no client rule) ─────────────────────────────────────────────────────

export async function getMilestoneConfig(db = adminDb) {
  const snap = await configRef(db).get();
  const d = snap.exists ? snap.data() || {} : {};
  return {
    enabled: d.enabled === true,
    enabledFrom: d.enabledFrom || null,
    cursor: d.cursor || null,
    lastRun: d.lastRun || null,
    lastTest: d.lastTest || null,
    updatedAt: d.updatedAt || null,
    updatedByUid: d.updatedByUid || null,
    runLockUntilMs: d.runLockUntilMs || 0,
    runLockId: d.runLockId || null,
  };
}

/** Super-admin only (route). Switching ON stamps enabledFrom = now and starts reading new opinions from now. */
export async function setMilestonesEnabled({ enabled, adminUid, now = new Date(), db = adminDb }) {
  if (typeof enabled !== 'boolean') throw new MilestoneError('enabled must be true or false');
  return db.runTransaction(async (tx) => {
    const ref = configRef(db);
    const snap = await tx.get(ref);
    const cur = snap.exists ? snap.data() || {} : {};
    const next = { enabled, updatedAt: now.toISOString(), updatedByUid: adminUid || null };
    if (enabled && cur.enabled !== true) { next.enabledFrom = now.toISOString(); next.cursor = now.toISOString(); }
    if (snap.exists) tx.update(ref, next); else tx.set(ref, next);
    return { ...cur, ...next };
  });
}

// ── counting (the corrected report's rule) ──────────────────────────────────────────────────────────────────────

/** The campaign's opinion-type records: exactly what reportService.buildReport reads. */
export async function loadOpinionDocs(db, propertyId) {
  const snap = await db.collection('offers').where('propertyId', '==', propertyId).where('type', '==', 'opinion').get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** Genuine buyer price opinions: the PDF / Send Report "Price Opinions" (reportService priceOpinionCount). */
export const genuineCount = (docs) => separateOpinions(docs, { withIdentity: false }).summary.priceCount;

/**
 * Genuine price opinions created at or before `atMs`. A record without a readable time counts as before, and with no
 * activation time everything does: when in doubt, nothing is treated as new.
 */
export const countAt = (docs, atMs) => (!Number.isFinite(atMs) ? genuineCount(docs)
  : genuineCount(docs.filter((o) => { const t = toMs(o.createdAt); return !Number.isFinite(t) || t <= atMs; })));

/**
 * What to do for one campaign, from its genuine count now, its count when sending was switched on, and the statuses of
 * its existing milestone records ({3: status|null, 10: status|null}).
 *   target            the one milestone to email now (the highest open one), or null
 *   beforeActivation  milestones already reached when sending was switched on: recorded, never emailed
 *   superseded        lower open milestones passed together with the target: recorded, never emailed
 * A milestone at or below one that is already settled (sent / skipped) is never reopened.
 */
export function decide({ count, baseline, records = {} }) {
  const settled = MILESTONES.filter((m) => TERMINAL.has(records[m]));
  const highestSettled = settled.length ? Math.max(...settled) : 0;
  const fresh = MILESTONES.filter((m) => count >= m && m > highestSettled && !TERMINAL.has(records[m]));
  const beforeActivation = fresh.filter((m) => baseline >= m);
  const open = fresh.filter((m) => baseline < m);
  const target = open.length ? Math.max(...open) : null;
  return { target, beforeActivation, superseded: target ? open.filter((m) => m < target) : [] };
}

/** Reads only: a campaign's counts, records and decision. */
export async function evaluateCampaign(propertyId, { db = adminDb, enabledFrom }) {
  const docs = await loadOpinionDocs(db, propertyId);
  const count = genuineCount(docs);
  const baseline = countAt(docs, Date.parse(enabledFrom));
  const refs = Object.fromEntries(MILESTONES.map((m) => [m, db.collection(LOG).doc(milestoneKey(propertyId, m))]));
  const snaps = await Promise.all(MILESTONES.map((m) => refs[m].get()));
  const records = Object.fromEntries(MILESTONES.map((m, i) => [m, snaps[i].exists ? snaps[i].data()?.status || null : null]));
  return { propertyId, count, baseline, records, refs, decision: decide({ count, baseline, records }) };
}

/** Records a milestone that is settled without an email. Never overwrites a settled record or a live claim. */
async function settleWithoutEmail(db, ref, base, reason) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (d && (TERMINAL.has(d.status) || (d.status === 'sending' && Date.now() - (d.claimedAtMs || 0) < 120e3))) return false;
    tx.set(ref, { ...base, ...(d || {}), status: 'skipped', reason, decidedAt: new Date().toISOString(), ...(d ? {} : { createdAt: FieldValue.serverTimestamp() }) });
    return true;
  });
}

// ── one campaign ────────────────────────────────────────────────────────────────────────────────────────────────

async function heroFor(property, probe) {
  const images = httpsImages(property.imageUrls);
  if (!images.length && typeof property.imageUrl === 'string') images.push(...httpsImages([property.imageUrl]));
  const [h] = await resolveHeroImages([{ imageUrls: images, imageUrl: images[0] || null }], probe ? { probe } : {});
  return h.hero || null;
}

/** The campaign's selling agent who may open its report (the owner), or { reason } when there is none. */
export async function reportRecipient(db, property) {
  const ownerSnap = property.userId ? await db.collection('users').doc(property.userId).get() : null;
  const owner = ownerSnap?.exists ? ownerSnap.data() : null;
  const agent = owner ? await sellingAgentOfProperty(db, { property, owner }) : null;
  if (!agent) return { reason: 'no-selling-agent' };
  // A roster-assigned listing's selling agent is not its owner and cannot open its report (propertyAccessService), so
  // the email's one link would not work for them: never emailed (and the uploader is never emailed instead).
  if (agent.uid !== property.userId) return { reason: 'selling-agent-not-campaign-owner' };
  if (!isAgent(agent.user)) return { reason: 'not-an-agent' };
  if (agent.user.superAdmin === true) return { reason: 'premarket-team' };
  return { uid: agent.uid, user: agent.user };
}

/**
 * Sends one milestone email for one campaign, once (emailLog claim + Resend Idempotency-Key). Returns
 * { sent, reason }; never throws for an ordinary skip or a failed send, which is recorded for the next run to retry.
 */
async function sendMilestoneOnce({ db, property, milestone, count, baseline, send, auth, probe }) {
  const key = milestoneKey(property.id, milestone);
  const ref = db.collection(LOG).doc(key);
  const claimed = await claim(ref, { type: LOG_TYPE, propertyId: property.id, milestone, createdAt: FieldValue.serverTimestamp() });
  if (!claimed.proceed) return { sent: false, reason: claimed.reason };
  let attempted = false;
  try {
    const status = campaignStatus(property);
    if (property.hidden === true) return await finish(ref, 'skipped', 'campaign-removed');
    if (status === 'sold' || property.soldAt || property.soldPrice) return await finish(ref, 'skipped', 'campaign-sold');
    if (status === 'archived') return await finish(ref, 'skipped', 'campaign-archived');
    if (await isTestCampaignId(db, property.id)) return await finish(ref, 'skipped', 'test-campaign');
    const recipient = await reportRecipient(db, property);
    if (!recipient.uid) return await finish(ref, 'skipped', recipient.reason);
    const { uid, user } = recipient;
    const ce = await commercialEligibility(uid, user, auth);
    if (ce.reason === 'eligibility-check-failed') throw new Error('Could not confirm the agent account (will retry)');
    if (ce.reason) return await finish(ref, 'skipped', ce.reason);
    const unsubscribeUrl = marketingUnsubscribeUrl(uid);
    if (!unsubscribeUrl) throw new Error('No unsubscribe link could be made (signing key missing)');

    const address = shortAddress(property.formattedAddress || property.address) || 'your property';
    const email = buildMilestoneEmail({
      milestone, firstName: user.firstName, address, hero: await heroFor(property, probe),
      ctaUrl: reportUrl(property.id), recipientEmail: user.email, unsubscribeUrl,
    });
    await ref.update({ recipientUid: uid, recipient: maskEmail(user.email), address, genuineOpinions: count, genuineOpinionsAtActivation: baseline, subject: email.subject });
    attempted = true;
    const res = await send({
      to: user.email, subject: email.subject, html: email.html, text: email.text,
      replyTo: REPLY_TO, headers: listUnsubscribe(unsubscribeUrl), idempotencyKey: key,
    });
    if (res?.suppressed) return await finish(ref, 'skipped', 'suppressed-outside-production');
    await ref.update({ status: 'sent', sentAt: FieldValue.serverTimestamp(), providerId: res?.data?.id || null });
    return { sent: true, reason: null };
  } catch (err) {
    const message = String(err?.message || err);
    console.error(`campaign milestone email failed (${key}):`, message);
    // Only a send that may have reached Resend is "uncertain" (then it is retried only under the same Idempotency-Key,
    // inside Resend's 24h window: notificationService.claim).
    const uncertain = attempted && !/^Resend rejected the email/.test(message);
    try { await ref.update({ status: 'failed', uncertain, lastError: message.slice(0, 300) }); } catch (logErr) { console.error(`could not record failure for ${key}:`, logErr?.message); }
    return { sent: false, reason: 'send-failed' };
  }
}

/** Evaluates one campaign and acts on the decision. */
export async function processCampaign(propertyId, { db = adminDb, enabledFrom, holds = {}, send = sendEmail, auth = getAuth(), probe } = {}) {
  const pSnap = await db.collection('properties').doc(propertyId).get();
  if (!pSnap.exists) return { propertyId, action: 'none', reason: 'property-missing' };
  const property = { id: propertyId, ...pSnap.data() };
  if (holds[propertyId]) return { propertyId, action: 'none', reason: 'opinions-on-hold' };
  const ev = await evaluateCampaign(propertyId, { db, enabledFrom });
  const { decision: d, count, baseline } = ev;
  const base = (m) => ({ type: LOG_TYPE, propertyId, milestone: m, genuineOpinions: count, genuineOpinionsAtActivation: baseline });
  for (const m of d.beforeActivation) await settleWithoutEmail(db, ev.refs[m], base(m), 'reached-before-activation');
  if (!d.target) return { propertyId, action: 'none', reason: count < MILESTONES[0] ? 'below-first-milestone' : 'nothing-new', count, baseline };
  for (const m of d.superseded) await settleWithoutEmail(db, ev.refs[m], base(m), `superseded-by-${d.target}`);
  const r = await sendMilestoneOnce({ db, property, milestone: d.target, count, baseline, send, auth, probe });
  return { propertyId, action: r.sent ? 'sent' : r.reason === 'send-failed' ? 'failed' : 'skipped', milestone: d.target, reason: r.reason, count, baseline };
}

// ── the scheduled run ───────────────────────────────────────────────────────────────────────────────────────────

async function acquireRunLock(db, now) {
  const id = crypto.randomUUID();
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(configRef(db));
    const d = snap.exists ? snap.data() || {} : {};
    if (d.enabled !== true) return { ok: false, reason: 'disabled' };
    if ((d.runLockUntilMs || 0) > now.getTime()) return { ok: false, reason: 'locked' };
    tx.update(configRef(db), { runLockUntilMs: now.getTime() + RUN_LOCK_MS, runLockId: id });
    return { ok: true, id, enabledFrom: d.enabledFrom, cursor: d.cursor || d.enabledFrom };
  });
}

async function finishRun(db, lock, { cursor, lastRun }) {
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(configRef(db));
    const d = snap.exists ? snap.data() || {} : {};
    if (d.runLockId !== lock.id) return;
    const update = { runLockUntilMs: 0, runLockId: null, lastRun };
    // Only move the cursor if sending was not switched off and on again during this run.
    if (cursor && d.enabled === true && d.enabledFrom === lock.enabledFrom) update.cursor = cursor;
    tx.update(configRef(db), update);
  });
}

/**
 * One scheduled run. Does nothing while switched off. Never throws for one campaign's problem: each campaign is
 * handled on its own, and a campaign that could not be processed is picked up again by the next run.
 */
export async function runMilestones({ db = adminDb, now = new Date(), send = sendEmail, auth = getAuth(), probe } = {}) {
  const config = await getMilestoneConfig(db);
  if (!config.enabled) return { status: 'disabled' };
  const lock = await acquireRunLock(db, now);
  if (!lock.ok) return { status: lock.reason };
  const started = Date.now();
  const summary = { status: 'ok', startedAt: now.toISOString(), candidates: 0, processed: 0, sent: 0, skipped: 0, failed: 0, errors: 0, carriedOver: 0 };
  let cursor = null;
  try {
    const since = new Date(Date.parse(lock.cursor) - OVERLAP_MS);
    const [fresh, failed, stale] = await Promise.all([
      db.collection('offers').where('createdAt', '>', since).get(),
      db.collection(LOG).where('type', '==', LOG_TYPE).where('status', '==', 'failed').get(),
      db.collection(LOG).where('type', '==', LOG_TYPE).where('status', '==', 'sending').get(),
    ]);
    const firstNew = new Map(); // propertyId -> earliest new opinion (ms); retries first (-Infinity)
    for (const d of [...failed.docs, ...stale.docs]) if (d.data()?.propertyId) firstNew.set(d.data().propertyId, -Infinity);
    for (const d of fresh.docs) {
      const o = d.data() || {};
      if (o.type !== 'opinion' || !o.propertyId) continue;
      const t = toMs(o.createdAt);
      if (!firstNew.has(o.propertyId) || t < firstNew.get(o.propertyId)) firstNew.set(o.propertyId, t);
    }
    const queue = [...firstNew.entries()].sort((a, b) => a[1] - b[1]);
    summary.candidates = queue.length;
    const holds = reportOptions(await getHphWeeklyConfig()).opinionHolds || {};
    let resumeAt = null;
    for (let i = 0; i < queue.length; i++) {
      const [propertyId, t] = queue[i];
      if (Date.now() - started > RUN_BUDGET_MS) { summary.carriedOver = queue.length - i; if (Number.isFinite(t) && (resumeAt === null || t < resumeAt)) resumeAt = t; break; }
      try {
        const r = await processCampaign(propertyId, { db, enabledFrom: lock.enabledFrom, holds, send, auth, probe });
        summary.processed++;
        if (r.action === 'sent') summary.sent++;
        else if (r.action === 'failed') summary.failed++;
        else if (r.action === 'skipped') summary.skipped++;
      } catch (err) {
        summary.errors++;
        console.error(`campaign milestone check failed for ${propertyId}:`, err?.message);
        if (Number.isFinite(t) && (resumeAt === null || t < resumeAt)) resumeAt = t; // read this campaign again next run
      }
    }
    // Next run reads from the earliest campaign not fully handled; otherwise from the start of this run.
    cursor = new Date(resumeAt !== null ? Math.min(resumeAt, now.getTime()) : now.getTime()).toISOString();
  } catch (err) {
    summary.status = 'failed';
    summary.error = String(err?.message || err).slice(0, 200);
    console.error('campaign milestone run failed:', err?.message);
  } finally {
    summary.finishedAt = new Date().toISOString();
    try { await finishRun(db, lock, { cursor, lastRun: summary }); } catch (err) { console.error('campaign milestone run: could not save its state:', err?.message); }
  }
  return summary;
}

// ── super-admin: status, preview and test copies ────────────────────────────────────────────────────────────────

/** Recent milestone records (newest first) and the campaigns a test can use. No buyer data. */
export async function milestoneStatus({ db = adminDb } = {}) {
  const config = await getMilestoneConfig(db);
  const [logs, props] = await Promise.all([
    db.collection(LOG).where('type', '==', LOG_TYPE).get(),
    db.collection('properties').get(),
  ]);
  const records = logs.docs.map((d) => {
    const r = d.data() || {};
    return {
      id: d.id, propertyId: r.propertyId, milestone: r.milestone, status: r.status, reason: r.reason || null,
      address: r.address || null, recipient: r.recipient || null, genuineOpinions: r.genuineOpinions ?? null,
      attempts: r.attempts || 0, lastError: r.lastError || null,
      createdAt: Number.isFinite(toMs(r.createdAt)) ? new Date(toMs(r.createdAt)).toISOString() : null,
      sentAt: Number.isFinite(toMs(r.sentAt)) ? new Date(toMs(r.sentAt)).toISOString() : null,
    };
  }).sort((a, b) => String(b.sentAt || b.createdAt || '').localeCompare(String(a.sentAt || a.createdAt || '')));
  const campaigns = props.docs.map((d) => ({ id: d.id, ...d.data() }))
    .filter((p) => p.hidden !== true && !['sold', 'archived'].includes(campaignStatus(p)))
    .map((p) => ({ id: p.id, address: shortAddress(p.formattedAddress || p.address) || p.title || p.id, createdAt: Number.isFinite(toMs(p.createdAt)) ? toMs(p.createdAt) : 0 }))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 80)
    .map(({ id, address }) => ({ id, address }));
  const { runLockUntilMs, runLockId, ...safe } = config;
  return {
    config: safe,
    totals: { sent: records.filter((r) => r.status === 'sent').length, failed: records.filter((r) => ['failed', 'needs-review'].includes(r.status)).length },
    records: records.slice(0, 30),
    campaigns,
  };
}

/** The email a campaign's selling agent would receive for `milestone`, as a test copy. Reads only. */
export async function buildTestCopy({ propertyId, milestone, recipientEmail, db = adminDb, probe }) {
  const m = Number(milestone);
  if (!MILESTONES.includes(m)) throw new MilestoneError('Choose the 3 or 10 milestone');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(String(propertyId || ''))) throw new MilestoneError('Choose a campaign');
  const pSnap = await db.collection('properties').doc(propertyId).get();
  if (!pSnap.exists) throw new MilestoneError('That campaign does not exist', 404);
  const property = { id: propertyId, ...pSnap.data() };
  const recipient = await reportRecipient(db, property);
  const address = shortAddress(property.formattedAddress || property.address) || 'your property';
  const agentName = recipient.uid ? `${recipient.user.firstName || ''} ${recipient.user.lastName || ''}`.trim() || 'The selling agent' : 'The selling agent';
  const email = buildMilestoneEmail({
    milestone: m, firstName: recipient.uid ? recipient.user.firstName : null, address, hero: await heroFor(property, probe),
    ctaUrl: reportUrl(propertyId), recipientEmail, unsubscribeUrl: TEST_UNSUBSCRIBE_URL,
    test: { agent: agentName, maskedEmail: recipient.uid ? maskEmail(recipient.user.email) : 'no eligible agent' },
  });
  return { email, address, milestone: m, recipientNote: recipient.uid ? null : recipient.reason };
}

/** One test copy to the approved inbox only (the weekly HPH report's, locked by hash). Nothing goes to an agent. */
export async function sendMilestoneTest({ propertyId, milestone, adminUid, requestId, now = new Date(), send = sendEmail, db = adminDb }) {
  if (!/^[A-Za-z0-9-]{8,64}$/.test(String(requestId || ''))) throw new MilestoneError('Missing request id');
  const weekly = await getHphWeeklyConfig();
  if (!isApprovedRecipient(weekly.recipient)) throw new MilestoneError('Save the approved recipient in the weekly HPH report panel first');
  const config = await getMilestoneConfig(db);
  const last = config.lastTest;
  if (last && last.requestId !== requestId && now.getTime() - Date.parse(last.at) < TEST_COOLDOWN_MS) {
    throw new MilestoneError('A test email was just sent. Wait a few seconds before sending another.', 429);
  }
  const { email, address, milestone: m } = await buildTestCopy({ propertyId, milestone, recipientEmail: weekly.recipient, db });
  let result;
  try {
    const res = await send({
      to: weekly.recipient, subject: email.subject, html: email.html, text: email.text,
      replyTo: REPLY_TO, headers: listUnsubscribe(TEST_UNSUBSCRIBE_URL), idempotencyKey: `milestone_test__${requestId}`,
    });
    result = { accepted: !res?.suppressed, suppressed: res?.suppressed === true, providerId: res?.data?.id || null, error: null };
  } catch (err) {
    result = { accepted: false, suppressed: false, providerId: null, error: String(err?.message || err).slice(0, 300) };
  }
  const entry = { at: now.toISOString(), byUid: adminUid || null, requestId, propertyId, milestone: m, address, recipient: maskEmail(weekly.recipient), ...result };
  await db.runTransaction(async (tx) => {
    const ref = configRef(db);
    const snap = await tx.get(ref);
    const cur = snap.exists ? snap.data() || {} : {};
    const update = { lastTest: entry, testLog: [entry, ...(cur.testLog || [])].slice(0, 20) };
    if (snap.exists) tx.update(ref, update); else tx.set(ref, update);
  });
  return entry;
}
