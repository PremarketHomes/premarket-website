// HPH weekly report: delivery. The Thursday 8am (Brisbane) send, the super-admin test send and the preview.
//
// Exactly once per week:
//   - the cron runs four times in the Thursday 08:00–08:59 Brisbane hour (vercel.json); each run first checks the
//     Brisbane clock, the first-delivery date, the on/off switch and the approved recipient
//   - one durable claim per week in the server-only `emailLog` collection, id hph_weekly__YYYY-MM-DD, using the same
//     claim() as every other once-only email (notificationService.js): sent / in-progress / needs-review stop a
//     second send; a failed attempt may be retried by the next run in the hour (at most 5 attempts in all)
//   - the email is rendered ONCE per week and stored in the server-only `hphWeeklyReports/{YYYY-MM-DD}` document;
//     a retry sends exactly the same subject and body with the same Resend Idempotency-Key, so if an earlier attempt
//     did reach Resend, Resend returns that send instead of delivering a second copy
//   - it only ever sends to the single approved address (hphWeeklyConfig.isApprovedRecipient), never to agents,
//     HPH staff or any list
// Logged: status, attempts, provider id, scrubbed error and a figures summary (aggregates only, no buyer data).
// Touches nothing else: no campaign, charge, invoice, Xero, promo or founder-notification data is read for writing.
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../../firebase/adminApp';
import { sendEmail } from './resendService';
import { claim } from './notificationService';
import { brisbaneParts, isDeliveryWindow, nextDeliveryAt, FIRST_DELIVERY_DATE } from './hphWeeklyTime';
import { loadHphSnapshot } from './hphWeeklyData';
import { computeHphWeeklyFigures } from './hphWeeklyFigures';
import { buildHphWeeklyEmail } from './hphWeeklyEmail';
import { resolveHeroImages, probeImage } from './hphWeeklyHero';
import { getHphWeeklyConfig, reportOptions, isApprovedRecipient, maskEmail, recordFeatured, recordConfigField, CONFIG_PATH } from './hphWeeklyConfig';

export const REPORTS_COLLECTION = 'hphWeeklyReports';
export const weeklyKey = (dateKey) => `hph_weekly__${dateKey}`;
export const TEST_COOLDOWN_MS = 60e3;
const SEND_TRIES = 2;
const RETRY_DELAY_MS = 4000;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class HphWeeklyError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

/** An error message safe to store and show: no email addresses, bounded length. */
export function scrubError(err) {
  return String(err?.message || err || 'error').replace(/[^\s@<>()"']+@[^\s@<>()"']+/g, '[address]').slice(0, 300);
}

/** A rejection that will not succeed on retry (bad request, auth, validation). 409 / 429 / 5xx / network: retryable. */
export function isDefiniteRejection(err) {
  const m = /HTTP (\d{3})/.exec(String(err?.message || ''));
  const code = m ? Number(m[1]) : null;
  return code !== null && code >= 400 && code < 500 && code !== 409 && code !== 429;
}

async function sendWithRetry(send, payload, sleep) {
  let last;
  for (let i = 1; i <= SEND_TRIES; i += 1) {
    try {
      return await send(payload);
    } catch (err) {
      last = err;
      if (isDefiniteRejection(err)) { err.definite = true; throw err; }
      if (i < SEND_TRIES) await sleep(RETRY_DELAY_MS);
    }
  }
  throw last;
}

/** Aggregates only: what was reported, for the delivery log. No buyer data exists in the figures. */
export function figuresSummary(f) {
  return {
    snapshotAt: f.snapshotAt,
    totals: f.totals,
    week: f.week,
    leaderboard: f.leaderboard.slice(0, 6).map((g) => ({ rank: g.rank, agent: g.agent, priceOpinions: g.priceOpinions, views: g.views, conversionPct: g.conversionPct, newThisWeek: g.newThisWeek })),
    featured: f.featured.map((c) => ({ id: c.id, address: c.shortAddress, agent: c.agent, views: c.views, priceOpinions: c.priceOpinions, weekPriceOpinions: c.weekPriceOpinions, seriousBuyers: c.seriousBuyers ?? 0, weekSeriousBuyers: c.weekSeriousBuyers ?? 0, listedPrice: c.listedPrice, medianOpinion: c.medianOpinion, photo: c.hero ? c.hero.kind : 'none' })),
    flags: f.flags,
  };
}

/** Live data -> figures -> hero photos (checked, never assumed) -> email. Reads only. */
export async function buildReport({ now = new Date(), dateKey, test = false, config, probe = probeImage } = {}) {
  const cfg = config || await getHphWeeklyConfig();
  const snapshot = await loadHphSnapshot(adminDb, { now });
  const figures = computeHphWeeklyFigures(snapshot, reportOptions(cfg));
  await resolveHeroImages(figures.featured, { probe });
  const email = buildHphWeeklyEmail(figures, { dateKey, test });
  return { email, figures };
}

/** The Thursday edition's date ('YYYY-MM-DD'): today in the delivery hour, otherwise the next Thursday. */
export function upcomingDateKey(now = new Date()) {
  const next = nextDeliveryAt(now);
  return next ? brisbaneParts(next).dateKey : brisbaneParts(now).dateKey;
}

/**
 * Called by the cron (GET /api/cron/hph-weekly-report). Sends this week's report once, inside the delivery hour only.
 * Never throws for an ordinary skip or failure: returns { status, reason?, ... }.
 */
export async function runScheduledDelivery({ now = new Date(), send = sendEmail, sleep = defaultSleep } = {}) {
  const b = brisbaneParts(now);
  const base = { at: now.toISOString(), dateKey: b.dateKey };
  if (!isDeliveryWindow(now)) return { status: 'skipped', reason: 'outside-delivery-window', ...base };
  if (b.dateKey < FIRST_DELIVERY_DATE) return { status: 'skipped', reason: 'before-first-delivery', ...base };

  const config = await getHphWeeklyConfig();
  if (!config.enabled) {
    await recordConfigField('lastRun', { ...base, outcome: 'skipped', reason: 'disabled' });
    return { status: 'skipped', reason: 'disabled', ...base };
  }
  if (!isApprovedRecipient(config.recipient)) {
    await recordConfigField('lastRun', { ...base, outcome: 'blocked', reason: 'recipient-not-approved' });
    return { status: 'blocked', reason: 'recipient-not-approved', ...base };
  }

  const key = weeklyKey(b.dateKey);
  const logRef = adminDb.collection('emailLog').doc(key);
  const claimed = await claim(logRef, {
    type: 'hph_weekly_report', dateKey: b.dateKey, recipient: maskEmail(config.recipient), createdAt: FieldValue.serverTimestamp(),
  });
  if (!claimed.proceed) return { status: 'skipped', reason: claimed.reason, ...base };

  const reportRef = adminDb.collection(REPORTS_COLLECTION).doc(b.dateKey);
  let phase = 'build';
  try {
    const existing = await reportRef.get();
    let stored = existing.exists ? existing.data() : null;
    if (!stored?.html) {
      const { email, figures } = await buildReport({ now, dateKey: b.dateKey, config });
      stored = {
        dateKey: b.dateKey, subject: email.subject, html: email.html, text: email.text, flags: email.flags,
        figures: figuresSummary(figures), featuredIds: figures.featured.map((c) => c.id), builtAt: now.toISOString(), status: 'sending',
      };
      await reportRef.set(stored);
    }
    phase = 'send';
    const res = await sendWithRetry(send, { to: config.recipient, subject: stored.subject, html: stored.html, text: stored.text, idempotencyKey: key }, sleep);
    if (res?.suppressed) {
      await logRef.update({ status: 'skipped', reason: 'suppressed-by-environment' });
      await reportRef.set({ status: 'skipped', reason: 'suppressed-by-environment' }, { merge: true });
      return { status: 'skipped', reason: 'suppressed-by-environment', ...base };
    }
    const providerId = res?.data?.id || null;
    await logRef.update({ status: 'sent', providerId, sentAt: new Date().toISOString() });
    await reportRef.set({ status: 'sent', providerId, sentAt: new Date().toISOString(), attempts: claimed.attempts }, { merge: true });
    await recordFeatured(stored.featuredIds || []);
    await recordConfigField('lastRun', { ...base, outcome: 'sent', providerId, attempts: claimed.attempts, flags: (stored.flags || []).map((f) => f.code) });
    return { status: 'sent', providerId, attempts: claimed.attempts, flags: (stored.flags || []).map((f) => f.code), ...base };
  } catch (err) {
    const error = scrubError(err);
    // Before the send nothing can have reached Resend; a definite rejection did not deliver either.
    const uncertain = phase === 'send' && err?.definite !== true;
    await logRef.update({ status: 'failed', uncertain, lastError: error, failedAt: new Date().toISOString() }).catch(() => {});
    await reportRef.set({ status: 'failed', lastError: error }, { merge: true }).catch(() => {});
    await recordConfigField('lastRun', { ...base, outcome: 'failed', phase, error, attempts: claimed.attempts }).catch(() => {});
    console.error(`HPH weekly report ${b.dateKey} failed (${phase}, attempt ${claimed.attempts}):`, error);
    return { status: 'failed', phase, error, attempts: claimed.attempts, ...base };
  }
}

/**
 * Super-admin test send: ONE email, subject prefixed [TEST], to the approved recipient only, rendered from live data
 * exactly as Thursday's edition would be. It is not the weekly delivery: no emailLog claim, no stored report, no
 * featured-campaign history. Once per requestId (Resend Idempotency-Key), with a one-minute cooldown.
 */
export async function sendTestReport({ adminUid, requestId, now = new Date(), send = sendEmail } = {}) {
  if (typeof requestId !== 'string' || !REQUEST_ID_RE.test(requestId)) throw new HphWeeklyError('Invalid request', 400);
  const config = await getHphWeeklyConfig();
  if (!isApprovedRecipient(config.recipient)) throw new HphWeeklyError('Save the approved recipient first', 400);
  const last = config.lastTest;
  const lastMs = last?.at ? Date.parse(last.at) : NaN;
  if (last && last.requestId !== requestId && Number.isFinite(lastMs) && now.getTime() - lastMs < TEST_COOLDOWN_MS) {
    throw new HphWeeklyError('A test email was just sent. Wait a minute before sending another.', 429);
  }
  const dateKey = upcomingDateKey(now);
  const { email, figures } = await buildReport({ now, dateKey, test: true, config });
  let result;
  try {
    const res = await send({ to: config.recipient, subject: email.subject, html: email.html, text: email.text, idempotencyKey: `hph_weekly_test__${requestId}` });
    result = { accepted: !res?.suppressed, suppressed: res?.suppressed === true, providerId: res?.data?.id || null, error: null };
  } catch (err) {
    result = { accepted: false, suppressed: false, providerId: null, error: scrubError(err) };
  }
  const lastTest = {
    at: now.toISOString(), byUid: adminUid || null, requestId, subject: email.subject, recipient: maskEmail(config.recipient),
    flags: email.flags.map((f) => f.code), featured: figures.featured.map((c) => c.shortAddress), ...result,
  };
  await recordConfigField('lastTest', lastTest);
  return lastTest;
}

/** Super-admin preview: what Thursday's email would contain right now. Reads only; sends and writes nothing. */
export async function previewReport({ now = new Date() } = {}) {
  const dateKey = upcomingDateKey(now);
  const { email, figures } = await buildReport({ now, dateKey });
  return { dateKey, subject: email.subject, html: email.html, text: email.text, previewText: email.previewText, flags: email.flags, figures: figuresSummary(figures) };
}

/** Recent weekly deliveries for the admin panel (the last few Thursdays and the next one). */
export async function getDeliveryActivity({ now = new Date(), weeks = 6 } = {}) {
  const next = nextDeliveryAt(now);
  if (!next) return [];
  const keys = Array.from({ length: weeks }, (_, i) => brisbaneParts(new Date(next.getTime() - i * 7 * 86400e3)).dateKey)
    .filter((k) => k >= FIRST_DELIVERY_DATE);
  const rows = await Promise.all(keys.map(async (k) => {
    const [log, rep] = await Promise.all([adminDb.collection('emailLog').doc(weeklyKey(k)).get(), adminDb.collection(REPORTS_COLLECTION).doc(k).get()]);
    if (!log.exists && !rep.exists) return null;
    const l = log.exists ? log.data() : {};
    const r = rep.exists ? rep.data() : {};
    return {
      dateKey: k, status: l.status || r.status || null, attempts: l.attempts || 0, providerId: l.providerId || r.providerId || null,
      sentAt: l.sentAt || r.sentAt || null, lastError: l.lastError || r.lastError || null, reason: l.reason || null,
      flags: (r.flags || []).map((f) => f.code), featured: (r.figures?.featured || []).map((c) => c.address),
    };
  }));
  return rows.filter(Boolean);
}

export { CONFIG_PATH };
