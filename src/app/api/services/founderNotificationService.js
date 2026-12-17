// Founder "campaign launched" notifications: who, when, what, exactly once.
//
// TRIGGERS (no new infrastructure):
//   - immediately, after the response, from the three web creation routes (record-charge, promo-create, managed), via
//     Next.js after(): campaign creation never waits for, or fails because of, an email;
//   - the existing hourly reconcile cron (sweepFounderNotifications) re-checks charges recorded in the last 24h. That
//     covers every other creation path (mobile app, integrations, a charge the sweep itself records) and retries
//     failed sends inside Resend's 24h idempotency window.
//
// WHAT COUNTS (the recorded billing charge is the financial source of truth, never the retail price):
//   paid          charge status pending | queued | invoiced, not a test → revenue = the charge's totalInc (wholesale)
//   complimentary charge status excluded WITH a promoCode, not a test   → $0 revenue
//   skipped       test campaigns, manual exclusions, reversed charges, drafts, demos, hidden/archived listings, a missing
//                 property, campaigns created before notifications were switched on, or older than 48h
//
// EXACTLY ONCE, PER RECIPIENT:
//   founderNotifications/{propertyId}                 created once (transaction): freezes kind + the recipient set
//   emailLog/founder_campaign__{propertyId}__{key}    one durable claim per recipient (notificationService.claim):
//                                                     sending → sent | failed (retryable) | skipped | needs-review,
//                                                     with the same key as Resend's Idempotency-Key
// A failure for one recipient never re-sends to another. Both collections are server-only (default-deny rules).
import { FieldValue } from 'firebase-admin/firestore';
import { after } from 'next/server';
import { adminDb } from '../../firebase/adminApp';
import { sendEmail } from './resendService';
import { claim, finish } from './notificationService';
import { withChargeDetails } from './chargeDetails';
import { summarizeBilling } from './billingDashboard';
import { BASE_URL } from './emailTemplates';
import { getFounderNotificationConfig, recipientKey, maskEmail } from './founderNotificationConfig';
import { buildFounderCampaignEmail } from './founderCampaignEmail';
import { safeErrorMessage } from './xeroInvoiceState';

export const FOUNDER_EMAIL_TYPE = 'founder_campaign_launch';
const MAX_AGE_MS = 48 * 3600e3;
const SWEEP_WINDOW_MS = 24 * 3600e3;
const PAID_STATUSES = new Set(['pending', 'queued', 'invoiced']);
const THUMB_HOSTS = [/\.b-cdn\.net$/i, /^firebasestorage\.googleapis\.com$/i, /^storage\.googleapis\.com$/i, /(^|\.)premarket\.homes$/i];
const INVOICED_RUN_STATUSES = ['sent', 'partial', 'failed', 'completed'];
const BRISBANE_OFFSET_MS = 10 * 3600e3; // Queensland: UTC+10 all year

export const logIdFor = (propertyId, key) => `founder_campaign__${propertyId}__${key}`;

export function toMs(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isNaN(t) ? null : t; }
  if (v._seconds != null) return v._seconds * 1000;
  if (v.seconds != null) return v.seconds * 1000;
  return null;
}

/** Brisbane day and month boundaries (UTC ms) for `now`, plus the month's label. */
export function brisbanePeriods(now = new Date()) {
  const b = new Date(now.getTime() + BRISBANE_OFFSET_MS);
  const y = b.getUTCFullYear(); const m = b.getUTCMonth(); const d = b.getUTCDate();
  return {
    dayStartMs: Date.UTC(y, m, d) - BRISBANE_OFFSET_MS,
    monthStartMs: Date.UTC(y, m, 1) - BRISBANE_OFFSET_MS,
    monthLabel: new Date(Date.UTC(y, m, 1)).toLocaleString('en-AU', { month: 'long', timeZone: 'UTC' }),
  };
}

/** 'paid' | 'complimentary' | null (anything else is never notified or counted). */
export function classifyCharge(charge) {
  if (!charge || charge.testCampaign === true) return null;
  if (PAID_STATUSES.has(charge.status)) return 'paid';
  if (charge.status === 'excluded' && charge.promoCode) return 'complimentary';
  // A sponsored event campaign (e.g. Your Day) is announced by the event's own founder alert (with its console link,
  // only to the super admins chosen there), never by this email: no duplicate, and nothing while the event is private.
  if (charge.sponsorship && typeof charge.sponsorship === 'object') return null;
  // A New Zealand campaign: a real launch, not invoiced (no NZD invoicing), labelled for review below.
  if (charge.status === 'excluded' && charge.countryHold && typeof charge.countryHold === 'object') return 'complimentary';
  return null;
}

/** Why a property is not a genuine live campaign, or null when it is. */
export function notGenuineReason(property) {
  if (!property) return 'property-missing';
  if (property.testCampaign === true) return 'test-campaign';
  if (property.isDemo === true || property.demo === true) return 'demo';
  if (property.status === 'draft' || property.isDraft === true || property.draft === true) return 'draft';
  if (property.hidden === true) return 'hidden';
  if (property.archived === true) return 'archived';
  return null;
}

export function safeThumbnail(property) {
  const candidates = [property?.coverImage, ...(Array.isArray(property?.imageUrls) ? property.imageUrls : []), ...(Array.isArray(property?.images) ? property.images : [])];
  for (const c of candidates) {
    const url = typeof c === 'string' ? c : c?.url;
    if (!url) continue;
    try {
      const u = new URL(url);
      if (u.protocol === 'https:' && THUMB_HOSTS.some((re) => re.test(u.hostname))) return u.toString();
    } catch { /* not a URL */ }
  }
  return null;
}

/** Errors are stored/logged without addresses or anything token-like. */
export function scrubError(err) {
  const raw = String(err?.message || err || 'Unknown error').replace(/[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}/gi, (m) => maskEmail(m));
  return safeErrorMessage(raw);
}

/**
 * Today's and this month's figures on the Brisbane calendar, from recorded charges only (created since the start of
 * the month): paid = billable wholesale charges; complimentary = promotion-waived; tests, manual exclusions and
 * reversals are excluded from everything. Revenue = sum of the paid charges' totalInc (not cash received).
 */
export async function computeLaunchTotals(now = new Date()) {
  const { dayStartMs, monthStartMs, monthLabel } = brisbanePeriods(now);
  const snap = await adminDb.collection('propertyCharges').where('createdAt', '>=', new Date(monthStartMs)).get();
  const blank = () => ({ paidCount: 0, revenue: 0, complimentary: 0, launches: 0 });
  const today = blank(); const month = { ...blank(), label: monthLabel };
  for (const doc of snap.docs) {
    const c = doc.data() || {};
    const kind = classifyCharge(c);
    const at = toMs(c.createdAt);
    if (!kind || at == null || at < monthStartMs || at > now.getTime()) continue;
    for (const bucket of at >= dayStartMs ? [today, month] : [month]) {
      bucket.launches += 1;
      if (kind === 'paid') { bucket.paidCount += 1; bucket.revenue += Number(c.totalInc) || 0; }
      else bucket.complimentary += 1;
    }
  }
  today.revenue = Math.round(today.revenue * 100) / 100;
  month.revenue = Math.round(month.revenue * 100) / 100;
  return { today, month };
}

/** Cash actually received vs still owed on sent invoices, from the Xero-synced invoice records. */
async function loadCashPosition() {
  const runs = [];
  for (const status of INVOICED_RUN_STATUSES) {
    const s = await adminDb.collection('invoiceRuns').where('status', '==', status).get();
    runs.push(...s.docs.map((d) => ({ id: d.id, ...d.data() })));
  }
  const items = [];
  for (const run of runs) {
    const s = await adminDb.collection('invoiceRunItems').where('runId', '==', run.id).get();
    items.push(...s.docs.map((d) => ({ id: d.id, ...d.data() })));
  }
  const { totals } = summarizeBilling({ runs, items });
  return { received: totals.received, outstanding: totals.outstanding };
}

const ROLE_LABEL = { bso: 'BSO', officeAdmin: 'office admin', agent: 'agent', superAdmin: 'Premarket admin' };
const fullName = (u) => `${u?.firstName || ''} ${u?.lastName || ''}`.trim() || null;

async function officeLabel(charge) {
  const key = String(charge.billingEntityKey || '');
  if (key.startsWith('office:')) {
    const id = key.slice(7);
    const [info, office] = await Promise.all([
      adminDb.collection('officeAdminInfo').doc(id).get(),
      adminDb.collection('offices').doc(id).get(),
    ]);
    return (info.exists && info.data()?.name) || (office.exists && office.data()?.name) || charge.officeName || 'Office';
  }
  if (key.startsWith('review:')) return 'Independent agent (billing review)';
  return 'Independent agent';
}

/** Everything the email shows, from the property, its charge and the people involved. No buyer data is read. */
export async function buildLaunchDetails({ propertyId, property, charge, kind, now = new Date() }) {
  const [[row], office, totals, cash] = await Promise.all([
    withChargeDetails([{ propertyId }], 'address'),
    officeLabel(charge),
    computeLaunchTotals(now),
    loadCashPosition().catch(() => null),
  ]);
  let createdBy = null;
  const creatorUid = property.createdByUid || property.managedByUid || null;
  if (creatorUid && creatorUid !== (charge.agentUserId || property.userId)) {
    const snap = await adminDb.collection('users').doc(creatorUid).get();
    const name = snap.exists ? fullName(snap.data()) : null;
    const role = ROLE_LABEL[property.createdByRole] || null;
    createdBy = name ? `${name}${role ? ` (${role})` : ''}` : (role ? `A ${role}` : null);
  }
  const launchedMs = toMs(property.createdAt) ?? toMs(charge.createdAt);
  return {
    kind,
    revenue: kind === 'paid' ? Number(charge.totalInc) || 0 : 0,
    wholesaleAmount: Number(charge.totalInc) || null,
    promoLabel: kind === 'complimentary' ? charge.promoCode || (charge.sponsorship ? 'Sponsored: Your Day' : null) || (charge.countryHold ? 'New Zealand: not invoiced (review)' : null) || null : null,
    address: row?.address || property.formattedAddress || property.address || charge.propertyAddress || null,
    thumbnailUrl: safeThumbnail(property),
    sellingAgent: row?.sellingAgentName || charge.agentName || null,
    office,
    createdBy,
    launchedAt: launchedMs != null ? new Date(launchedMs).toISOString() : null,
    adminUrl: `${BASE_URL}/dashboard/property/${encodeURIComponent(propertyId)}`,
    totals,
    cash,
  };
}

/** Creates the per-campaign record once (freezing kind + recipients), or returns the existing one. */
async function claimCampaignRecord(propertyId, { kind, config, trigger, now }) {
  const ref = adminDb.collection('founderNotifications').doc(propertyId);
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) return snap.data();
    const record = {
      propertyId,
      kind,
      trigger,
      createdAt: now.toISOString(),
      recipients: config.recipients.map((e) => ({ key: recipientKey(e), masked: maskEmail(e) })),
    };
    tx.create(ref, record);
    return record;
  });
}

/**
 * Notify the founders about one campaign, if (and only if) it is a genuine new launch and notifications are on.
 * Never throws for ordinary outcomes; returns a summary. Safe to call any number of times, concurrently.
 */
export async function notifyCampaignLaunch(propertyId, { trigger = 'unknown', now = new Date() } = {}) {
  if (!propertyId) return { notified: false, reason: 'invalid-arguments' };
  const config = await getFounderNotificationConfig();
  if (!config.enabled || config.recipients.length === 0) return { notified: false, reason: 'disabled' };

  const chargeSnap = await adminDb.collection('propertyCharges').doc(propertyId).get();
  const charge = chargeSnap.exists ? chargeSnap.data() : null;
  if (!charge) return { notified: false, reason: 'no-charge-yet' };
  const kind = classifyCharge(charge);
  if (!kind) return { notified: false, reason: charge.testCampaign ? 'test-campaign' : `not-notifiable-${charge.status}` };

  const propertySnap = await adminDb.collection('properties').doc(propertyId).get();
  const property = propertySnap.exists ? propertySnap.data() : null;
  const notGenuine = notGenuineReason(property);
  if (notGenuine) return { notified: false, reason: notGenuine };

  const createdMs = toMs(property.createdAt) ?? toMs(charge.createdAt);
  const enabledFromMs = toMs(config.enabledFrom);
  if (createdMs == null) return { notified: false, reason: 'no-created-date' };
  if (enabledFromMs == null || createdMs < enabledFromMs) return { notified: false, reason: 'before-enabled' };
  if (now.getTime() - createdMs > MAX_AGE_MS) return { notified: false, reason: 'too-old' };

  const record = await claimCampaignRecord(propertyId, { kind, config, trigger, now });
  const results = [];
  let email = null; // built lazily, once, only if someone still needs it
  for (const r of record.recipients || []) {
    const logRef = adminDb.collection('emailLog').doc(logIdFor(propertyId, r.key));
    const claimed = await claim(logRef, {
      type: FOUNDER_EMAIL_TYPE,
      propertyId,
      recipientKey: r.key,
      recipientMasked: r.masked,
      kind: record.kind,
      createdAt: FieldValue.serverTimestamp(),
    });
    if (!claimed.proceed) { results.push({ recipient: r.masked, status: claimed.reason }); continue; }
    const address = config.recipients.find((e) => recipientKey(e) === r.key);
    if (!address) { await finish(logRef, 'skipped', 'recipient-removed'); results.push({ recipient: r.masked, status: 'skipped' }); continue; }
    try {
      if (!email) email = buildFounderCampaignEmail(await buildLaunchDetails({ propertyId, property, charge, kind: record.kind, now }));
      await sendEmail({ to: address, subject: email.subject, html: email.html, text: email.text, idempotencyKey: logRef.id });
      await logRef.update({ status: 'sent', sentAt: FieldValue.serverTimestamp() });
      results.push({ recipient: r.masked, status: 'sent' });
    } catch (err) {
      const message = scrubError(err);
      // A definite Resend rejection sent nothing; anything else may have been delivered, so it is retried only under
      // the same Idempotency-Key inside Resend's window (notificationService.claim enforces that).
      const uncertain = !/^Resend rejected the email/.test(String(err?.message || ''));
      console.error(`Founder notification failed for ${propertyId} → ${r.masked}: ${message}`);
      try { await logRef.update({ status: 'failed', uncertain, lastError: message }); } catch (e) { console.error('Could not record founder notification failure:', scrubError(e)); }
      results.push({ recipient: r.masked, status: 'failed' });
    }
  }
  return { notified: results.some((x) => x.status === 'sent'), kind: record.kind, results };
}

/**
 * Fire-and-forget from a request handler: runs after the response is sent (Next.js after()), so campaign creation is
 * never slowed or failed by email. Outside a request (e.g. a unit test) it does nothing; the hourly sweep covers it.
 */
export function scheduleFounderNotification(propertyId, trigger) {
  if (!propertyId) return;
  try {
    after(() => notifyCampaignLaunch(propertyId, { trigger }).catch((err) => console.error('Founder notification error:', scrubError(err))));
  } catch {
    /* not inside a request: the hourly sweep will pick it up */
  }
}

/**
 * Hourly safety net (called by the reconcile cron): every charge recorded in the last 24h (and since notifications
 * were switched on) gets notifyCampaignLaunch, which is idempotent. Catches other creation paths and retries failures.
 */
export async function sweepFounderNotifications({ now = new Date() } = {}) {
  const config = await getFounderNotificationConfig();
  if (!config.enabled || config.recipients.length === 0) return { swept: 0, skipped: 'disabled' };
  const since = Math.max(now.getTime() - SWEEP_WINDOW_MS, toMs(config.enabledFrom) || now.getTime());
  const snap = await adminDb.collection('propertyCharges').where('createdAt', '>=', new Date(since)).get();
  let sent = 0; let failed = 0;
  for (const doc of snap.docs) {
    const r = await notifyCampaignLaunch(doc.id, { trigger: 'sweep', now });
    sent += (r.results || []).filter((x) => x.status === 'sent').length;
    failed += (r.results || []).filter((x) => x.status === 'failed').length;
  }
  return { swept: snap.size, sent, failed };
}

/** For the super-admin panel: recent notifications and any problems (masked addresses, scrubbed errors). */
export async function getFounderNotificationActivity({ limit = 25 } = {}) {
  const snap = await adminDb.collection('emailLog').where('type', '==', FOUNDER_EMAIL_TYPE).get();
  const rows = snap.docs.map((d) => {
    const x = d.data() || {};
    return {
      propertyId: x.propertyId || null,
      kind: x.kind || null,
      recipient: x.recipientMasked || '•••',
      status: x.status || 'unknown',
      attempts: x.attempts || 0,
      lastError: x.lastError || null,
      reason: x.reason || null,
      at: toMs(x.sentAt) ?? toMs(x.createdAt) ?? x.claimedAtMs ?? null,
    };
  }).sort((a, b) => (b.at || 0) - (a.at || 0));
  const problems = rows.filter((r) => r.status === 'failed' || r.status === 'needs-review');
  return {
    recent: rows.slice(0, limit).map((r) => ({ ...r, at: r.at ? new Date(r.at).toISOString() : null })),
    problemCount: problems.length,
    lastSentAt: rows.find((r) => r.status === 'sent')?.at ? new Date(rows.find((r) => r.status === 'sent').at).toISOString() : null,
  };
}
