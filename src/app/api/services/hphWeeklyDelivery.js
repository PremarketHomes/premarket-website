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
import { loadHphSnapshot, snapshotAsOf } from './hphWeeklyData';
import { computeHphWeeklyFigures } from './hphWeeklyFigures';
import { buildHphWeeklyEmail } from './hphWeeklyEmail';
import { resolveHeroImages, probeImage, HERO_ROUTE } from './hphWeeklyHero';
import { getHphWeeklyConfig, reportOptions, isApprovedRecipient, maskEmail, recordFeatured, recordConfigField, CONFIG_PATH } from './hphWeeklyConfig';

export const REPORTS_COLLECTION = 'hphWeeklyReports';
export const COPIES_COLLECTION = 'hphWeeklyCopies'; // manual copies of delivered editions: their own log, server-only
export const weeklyKey = (dateKey) => `hph_weekly__${dateKey}`;
export const TEST_COOLDOWN_MS = 60e3;
export const COPY_COOLDOWN_MS = 60e3;
export const COPY_MODES = ['original', 'updated'];
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_FIGURES_JSON = 400e3;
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
      // the complete figures, frozen, so a later "updated design" copy of this edition needs no rebuild
      const frozen = frozenFiguresJson(figures);
      if (frozen) stored.figuresJson = frozen;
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

// ── copies of delivered editions ─────────────────────────────────────────────────────────────────────────────────
// A copy is never a delivery. It only READS the edition's stored record (hphWeeklyReports/{date}) and never writes
// it, the emailLog claim, the featured-campaign history, lastRun or lastTest. Each copy is logged on its own in
// hphWeeklyCopies/{requestId}, goes only to the approved recipient, and has no [TEST] prefix: it is meant to be
// forwarded.

/** An edition's complete figures as one JSON string (always a valid Firestore value), or null if unusable. */
export function frozenFiguresJson(figures) {
  try {
    const json = JSON.stringify(figures);
    return typeof json === 'string' && json.length <= MAX_FIGURES_JSON ? json : null;
  } catch {
    return null;
  }
}

const unescapeHtml = (s) => String(s).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The listing photos an edition was sent with, by address, read from its stored HTML. */
export function storedHeroes(html) {
  const out = new Map();
  for (const [tag] of String(html || '').matchAll(/<img\b[^>]*>/g)) {
    const alt = /\balt="Listing photo: ([^"]*)"/.exec(tag);
    const src = /\bsrc="([^"]+)"/.exec(tag);
    if (!alt || !src) continue;
    const w = /\bwidth="(\d+)"/.exec(tag);
    const h = /\bheight="(\d+)"/.exec(tag);
    const url = unescapeHtml(src[1]);
    out.set(unescapeHtml(alt[1]), { src: url, width: w ? Number(w[1]) : 600, height: h ? Number(h[1]) : null, kind: url.includes(HERO_ROUTE) ? 'hero' : 'original' });
  }
  return out;
}

/**
 * Every value in an edition's stored figures summary, compared with the same value in a rebuild of it. Returns the
 * differences ([] = the rebuild reproduces the edition as sent). Values the stored summary doesn't hold (a figure added
 * to the report later, such as serious buyers) aren't compared; neither are flags or the photo kind.
 */
export function compareSummaries(stored, rebuilt) {
  const diffs = [];
  const walk = (a, b, path) => {
    if (a === null || a === undefined || typeof a !== 'object') {
      if (!(a === b || (a == null && b == null))) diffs.push({ path, stored: a ?? null, rebuilt: b ?? null });
      return;
    }
    if (Array.isArray(a)) {
      if (!Array.isArray(b) || b.length !== a.length) { diffs.push({ path: `${path}.length`, stored: a.length, rebuilt: Array.isArray(b) ? b.length : null }); return; }
      a.forEach((x, i) => walk(x, b[i], `${path}[${i}]`));
      return;
    }
    for (const k of Object.keys(a)) {
      if (k === 'flags' || k === 'photo') continue;
      walk(a[k], b == null ? undefined : b[k], path ? `${path}.${k}` : k);
    }
  };
  walk(stored || {}, rebuilt || {}, '');
  return diffs;
}

/**
 * The email for a copy of a delivered edition. Reads only.
 *   'original': the stored subject, HTML and text, exactly as delivered.
 *   'updated':  the same edition in the current design: its own reporting cutoff, its own case studies in its order,
 *               its own figures, and serious buyers counted up to that cutoff only. Editions delivered with their
 *               complete figures frozen (figuresJson) use those as they are. Older ones are rebuilt from the records
 *               as they stood at the cutoff, and the rebuild must reproduce every figure in the stored summary, or no
 *               copy is made. The listing photos are the ones the edition was sent with.
 */
export async function editionCopy({ dateKey, mode, config, probe = probeImage } = {}) {
  if (typeof dateKey !== 'string' || !DATE_KEY_RE.test(dateKey)) throw new HphWeeklyError('Choose an edition', 400);
  if (!COPY_MODES.includes(mode)) throw new HphWeeklyError('Choose “Original edition” or “Updated design”', 400);
  const doc = await adminDb.collection(REPORTS_COLLECTION).doc(dateKey).get();
  const stored = doc.exists ? doc.data() : null;
  if (!stored || stored.status !== 'sent' || !stored.html || !stored.subject) throw new HphWeeklyError('Only an edition that was delivered can be copied', 404);
  const cutoff = stored.figures?.snapshotAt || stored.builtAt || null;
  const base = { dateKey, mode, cutoff, originalSentAt: stored.sentAt || null };
  if (mode === 'original') {
    return { ...base, source: 'stored', subject: stored.subject, html: stored.html, text: stored.text || '', featured: (stored.figures?.featured || []).map((c) => c.address), flags: stored.flags || [] };
  }

  let figures;
  let source;
  if (typeof stored.figuresJson === 'string') {
    figures = JSON.parse(stored.figuresJson);
    source = 'frozen';
  } else {
    if (!cutoff || !Number.isFinite(Date.parse(cutoff))) throw new HphWeeklyError('This edition has no recorded cutoff, so it can’t be rebuilt. Send the original instead.', 409);
    const cfg = config || await getHphWeeklyConfig();
    const live = await loadHphSnapshot(adminDb, { now: new Date(cutoff) });
    figures = computeHphWeeklyFigures(snapshotAsOf(live, cutoff), { ...reportOptions(cfg), forceFeatured: stored.featuredIds || [] });
    if (figures.missingFeatured.length) throw new HphWeeklyError('A case study from this edition can no longer be found, so it can’t be rebuilt. Send the original instead.', 409);
    const diffs = compareSummaries(stored.figures, figuresSummary(figures));
    if (diffs.length) {
      const list = diffs.slice(0, 3).map((d) => `${d.path}: ${d.stored} sent, ${d.rebuilt} now`).join('; ');
      throw new HphWeeklyError(`The rebuilt figures don’t match the edition as sent (${list}${diffs.length > 3 ? `; ${diffs.length - 3} more` : ''}), so no updated copy can be made. Send the original instead.`, 409);
    }
    const heroes = storedHeroes(stored.html);
    const photoKind = new Map((stored.figures?.featured || []).map((c) => [c.id, c.photo]));
    const missing = [];
    for (const f of figures.featured) {
      if (heroes.has(f.shortAddress)) f.hero = heroes.get(f.shortAddress);
      else if (photoKind.get(f.id) === 'none') f.hero = null; // it was sent without a photo
      else missing.push(f);
    }
    if (missing.length) await resolveHeroImages(missing, { probe });
    source = 'rebuilt';
  }
  figures.forcedFeatured = true; // the footer then states only the guardrails these case studies were chosen under
  const email = buildHphWeeklyEmail(figures, { dateKey });
  return { ...base, source, subject: email.subject, html: email.html, text: email.text, featured: figures.featured.map((c) => c.shortAddress), flags: email.flags, figures: figuresSummary(figures) };
}

/** Super-admin preview of a copy: the exact email that would be sent. Reads only; sends and writes nothing. */
export async function previewEditionCopy({ dateKey, mode, probe } = {}) {
  const c = await editionCopy({ dateKey, mode, probe });
  return { dateKey: c.dateKey, mode: c.mode, source: c.source, cutoff: c.cutoff, originalSentAt: c.originalSentAt, subject: c.subject, html: c.html, text: c.text, featured: c.featured, flags: c.flags };
}

/**
 * Super-admin: email ONE copy of a delivered edition to the approved recipient (see editionCopy for the two modes).
 * Requires explicit confirmation, once per requestId (create-only log entry + Resend Idempotency-Key), at most one
 * copy a minute. Logged in hphWeeklyCopies/{requestId} only.
 */
export async function sendEditionCopy({ adminUid, requestId, dateKey, mode, confirmed, now = new Date(), send = sendEmail, probe } = {}) {
  if (typeof requestId !== 'string' || !REQUEST_ID_RE.test(requestId)) throw new HphWeeklyError('Invalid request', 400);
  if (confirmed !== true) throw new HphWeeklyError('Confirm the copy before it is sent', 400);
  const config = await getHphWeeklyConfig();
  if (!isApprovedRecipient(config.recipient)) throw new HphWeeklyError('Copies go only to the approved recipient. Save it first.', 400);
  const copies = adminDb.collection(COPIES_COLLECTION);
  const recent = await copies.where('at', '>=', new Date(now.getTime() - COPY_COOLDOWN_MS).toISOString()).get();
  if (recent.docs.some((d) => d.id !== requestId)) throw new HphWeeklyError('A copy was just sent. Wait a minute before sending another.', 429);

  const copy = await editionCopy({ dateKey, mode, config, probe });
  const ref = copies.doc(requestId);
  const entry = {
    type: 'hph_weekly_copy', requestId, dateKey: copy.dateKey, mode: copy.mode, source: copy.source, cutoff: copy.cutoff,
    byUid: adminUid || null, recipient: maskEmail(config.recipient), at: now.toISOString(), subject: copy.subject,
    featured: copy.featured, status: 'sending',
  };
  try {
    await ref.create(entry);
  } catch (err) {
    if (err?.code === 6 || /ALREADY_EXISTS/i.test(String(err?.message))) throw new HphWeeklyError('This copy was already requested', 409);
    throw err;
  }
  let result;
  try {
    const res = await send({ to: config.recipient, subject: copy.subject, html: copy.html, text: copy.text, idempotencyKey: `hph_weekly_copy__${requestId}` });
    result = { status: res?.suppressed ? 'skipped' : 'sent', accepted: !res?.suppressed, providerId: res?.data?.id || null, error: null };
  } catch (err) {
    result = { status: 'failed', accepted: false, providerId: null, error: scrubError(err) };
  }
  await ref.update({ status: result.status, providerId: result.providerId, error: result.error, finishedAt: new Date().toISOString() }).catch(() => {});
  return { ...entry, ...result };
}

/** Recent manual copies for the admin panel, newest first. */
export async function getCopyActivity({ now = new Date(), days = 60, limit = 8 } = {}) {
  const res = await adminDb.collection(COPIES_COLLECTION).where('at', '>=', new Date(now.getTime() - days * 86400e3).toISOString()).get();
  return res.docs.map((d) => d.data())
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, limit)
    .map((c) => ({ dateKey: c.dateKey, mode: c.mode, source: c.source, at: c.at, status: c.status, recipient: c.recipient, providerId: c.providerId || null, error: c.error || null }));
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
