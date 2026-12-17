/**
 * Your Day founder alerts: an internal email to the chosen Premarket super admins (Luke and Phil) when something needs
 * their attention, each with a direct link into the event console (which asks them to sign in as usual).
 *
 *   activated     the event leaves its private presentation and goes public
 *   application   a new agent application (or self-registration) is received
 *   submission    an agent submits a property (sent once the import has run, with its outcome)
 *   needs_info    a property needs more information (Premarket asked the agent, or the import needs preparing by hand)
 *   campaign      a property is approved and its sponsored campaign is live
 *   threshold     sponsored places in use reach 50, 75, 90 and 100 (once each)
 *
 * OFF until a super admin switches it on (Settings › Founder alerts), and never while the event is a private
 * presentation ('draft', 'preview'), whatever the switch says. Reuses the platform's email path: resendService.sendEmail
 * (recorded, never sent, on isolated staging), a durable emailLog claim per alert and recipient
 * (notificationService.claim) and Resend's Idempotency-Key, so each alert reaches each recipient at most once.
 *
 * Recipients are super admin ACCOUNTS (uids), not typed addresses: each send re-reads the account and skips anyone who
 * is no longer a super admin. Nobody else can receive these emails.
 *
 *   events/{eventId}.founderAlerts = { enabled: bool, recipientUids: [uid], updatedAt, updatedBy }
 */
import { after } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../../../firebase/adminApp';
import { sendEmail } from '../resendService';
import { claim } from '../notificationService';
import { esc } from '../emailTemplates';
import { COLL, EventError, eventDefinition, loadEvent, auditEntry } from './eventStore';
import { isPublicStatus } from './eventPresentation';
import { placeSummary } from './eventLedger';
import { publicOrigin } from './eventOrigin';

export const ALERT_KINDS = Object.freeze(['activated', 'application', 'submission', 'needs_info', 'campaign', 'threshold']);
export const PLACE_THRESHOLDS = Object.freeze([50, 75, 90, 100]);
const MAX_RECIPIENTS = 5;

/** The alert switch and recipients for an event (defaults: off, nobody). */
export function alertConfig(raw) {
  const a = raw?.founderAlerts || {};
  const uids = Array.isArray(a.recipientUids) ? a.recipientUids.filter((u) => typeof u === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(u)) : [];
  return { enabled: a.enabled === true, recipientUids: [...new Set(uids)].slice(0, MAX_RECIPIENTS) };
}

async function readRaw(db, eventId) {
  const snap = await db.collection(COLL.events).doc(eventId).get();
  return snap.exists ? snap.data() : null;
}

async function superAdmins(db) {
  const snap = await db.collection('users').where('superAdmin', '==', true).limit(20).get();
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}

const maskEmail = (e) => {
  const [u, d] = String(e || '').split('@');
  return u && d ? `${u.slice(0, 1)}•••@${d}` : null;
};
const nameOf = (u) => [u?.firstName, u?.lastName].filter(Boolean).join(' ').trim() || null;

/** Console view: the switch, the chosen recipients and every super admin who could be chosen (emails masked). */
export async function getAlertSettings(db, eventId) {
  eventDefinition(eventId);
  const [raw, admins] = await Promise.all([readRaw(db, eventId), superAdmins(db)]);
  const cfg = alertConfig(raw);
  const config = await loadEvent(db, eventId);
  return {
    enabled: cfg.enabled,
    recipientUids: cfg.recipientUids,
    superAdmins: admins.map((u) => ({ uid: u.uid, name: nameOf(u) || 'Super admin', email: maskEmail(u.email) })),
    thresholds: [...PLACE_THRESHOLDS],
    eventStatus: config.status,
    sending: cfg.enabled && cfg.recipientUids.length > 0 && isPublicStatus(config.status),
  };
}

export async function saveAlertSettings(db, { eventId, enabled, recipientUids, actorUid }) {
  eventDefinition(eventId);
  const admins = new Set((await superAdmins(db)).map((u) => u.uid));
  const chosen = [...new Set((Array.isArray(recipientUids) ? recipientUids : []).filter((u) => typeof u === 'string'))];
  if (chosen.some((u) => !admins.has(u))) throw new EventError('Founder alerts can go only to Premarket super admins.', 400, 'invalid-recipient');
  if (chosen.length > MAX_RECIPIENTS) throw new EventError(`Choose at most ${MAX_RECIPIENTS} people.`, 400, 'invalid');
  if (enabled === true && !chosen.length) throw new EventError('Choose who receives the alerts before switching them on.', 400, 'invalid');
  const founderAlerts = { enabled: enabled === true, recipientUids: chosen, updatedAt: FieldValue.serverTimestamp(), updatedBy: actorUid };
  await db.collection(COLL.events).doc(eventId).set({ founderAlerts }, { merge: true });
  await auditEntry(db, { eventId, action: 'founder-alerts.settings', actorUid, actorRole: 'superAdmin', target: { eventId }, detail: { enabled: founderAlerts.enabled, recipients: chosen.length } });
  return getAlertSettings(db, eventId);
}

/* ─────────────────────────────── the emails ─────────────────────────────── */

function consoleLink(eventId, { tab = 'overview', submission = null, status = null } = {}) {
  const q = new URLSearchParams({ tab });
  if (submission) q.set('submission', submission);
  if (status) q.set('status', status);
  return `${publicOrigin()}/dashboard/admin/events/${encodeURIComponent(eventId)}?${q.toString()}`;
}

/** Subject, lines and console link for one alert. Pure (tested). `d` holds only what the email shows. */
export function alertContent(kind, d, { eventId, eventName }) {
  const who = d.agentName || 'An agent';
  const office = d.officeName ? ` (${d.officeName})` : '';
  switch (kind) {
    case 'activated':
      return {
        subject: `${eventName} is now ${d.status === 'open' ? 'open' : d.status}`,
        lines: [
          d.status === 'open'
            ? 'The private presentation has ended: the event page is public and eligible agents can register and submit properties.'
            : `The event left its private presentation and is now ${d.status}.`,
        ],
        cta: 'Open the event console', url: consoleLink(eventId, { tab: 'overview' }),
      };
    case 'application':
      return {
        subject: `${eventName}: new agent application from ${who}`,
        lines: [`${who}${office} has applied to take part.`, d.autoApproved ? 'They met the automatic approval rules and are approved.' : 'Their application is waiting for a decision.'],
        cta: 'Review applications', url: consoleLink(eventId, { tab: 'applications', status: d.autoApproved ? 'approved' : 'applied' }),
      };
    case 'submission':
      return {
        subject: `${eventName}: ${who} submitted ${d.address || 'a property'}`,
        lines: [`${who}${office} submitted a property${d.address ? `: ${d.address}` : ''}.`, d.importOutcome || 'It is waiting for Premarket’s review.'],
        cta: 'Open the submission', url: consoleLink(eventId, { tab: 'submissions', submission: d.submissionId }),
      };
    case 'needs_info':
      return {
        subject: `${eventName}: more information needed for ${d.address || 'a property'}`,
        lines: [`${d.address || 'A submitted property'} (${who}) needs more information before its campaign can be prepared.`, d.detail || ''].filter(Boolean),
        cta: 'Open the submission', url: consoleLink(eventId, { tab: 'submissions', submission: d.submissionId }),
      };
    case 'campaign':
      return {
        subject: `${eventName}: campaign live for ${d.address || 'a property'}`,
        lines: [`The sponsored campaign for ${d.address || 'the property'} (${who}${office}) is approved and live.`, d.placesLine || ''].filter(Boolean),
        cta: 'Open the submission', url: consoleLink(eventId, { tab: 'submissions', submission: d.submissionId }),
      };
    case 'threshold':
      return {
        subject: d.threshold >= d.cap ? `${eventName}: all ${d.cap} sponsored places are in use` : `${eventName}: ${d.threshold} of ${d.cap} sponsored places in use`,
        lines: [
          `${d.used} of ${d.cap} sponsored places are now in use (${d.redeemed} campaigns live, ${d.reserved} reserved).`,
          d.threshold >= d.cap ? 'New eligible properties now go to the waitlist.' : `${Math.max(0, d.cap - d.used)} places remain.`,
        ],
        cta: 'Open the overview', url: consoleLink(eventId, { tab: 'overview' }),
      };
    default:
      throw new Error(`Unknown alert kind: ${kind}`);
  }
}

function renderAlert({ subject, lines, cta, url }) {
  const body = lines.map((l) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#0f172a">${esc(l)}</p>`).join('');
  const html = `<!doctype html><html><body style="margin:0;background:#f5f7fa;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px">
<p style="margin:0 0 16px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#64748b">Premarket · internal alert</p>
<div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:22px">
<h1 style="margin:0 0 14px;font-size:18px;line-height:1.35;color:#0f172a">${esc(subject)}</h1>${body}
<p style="margin:18px 0 0"><a href="${esc(url)}" style="display:inline-block;background:#f97316;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 16px;border-radius:8px">${esc(cta)}</a></p>
</div>
<p style="margin:14px 0 0;font-size:12px;line-height:1.5;color:#64748b">Sent to Premarket super admins chosen in the event console (Settings › Founder alerts). The link asks you to sign in as usual.</p>
</div></body></html>`;
  const text = `${subject}\n\n${lines.join('\n')}\n\n${cta}: ${url}\n`;
  return { html, text };
}

/**
 * Send one alert to every chosen recipient, once per (kind, key, recipient). Never throws: an alert must never break
 * the action that triggered it. Returns { sent, reason }.
 */
export async function sendFounderAlert(db, { eventId, kind, key, data = {} }) {
  try {
    if (!ALERT_KINDS.includes(kind)) return { sent: 0, reason: 'unknown-kind' };
    const def = eventDefinition(eventId);
    const [raw, config] = await Promise.all([readRaw(db, eventId), loadEvent(db, eventId)]);
    if (!isPublicStatus(config.status)) return { sent: 0, reason: 'event-not-public' };
    const cfg = alertConfig(raw);
    if (!cfg.enabled || !cfg.recipientUids.length) return { sent: 0, reason: 'off' };
    const content = alertContent(kind, data, { eventId, eventName: def.name });
    const { html, text } = renderAlert(content);
    let sent = 0;
    for (const uid of cfg.recipientUids) {
      const uSnap = await db.collection('users').doc(uid).get();
      if (!uSnap.exists || uSnap.data().superAdmin !== true) continue;
      let email = null;
      try { email = (await getAuth().getUser(uid)).email || null; } catch { email = null; }
      if (!email) continue;
      const logId = `yourday_alert__${eventId}__${kind}__${String(key).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 200)}__${uid}`;
      const logRef = db.collection('emailLog').doc(logId);
      const claimed = await claim(logRef, { kind: 'event-founder-alert', eventId, type: kind, recipientUid: uid, createdAt: new Date() });
      if (!claimed.proceed) continue;
      try {
        const res = await sendEmail({ to: email, subject: content.subject, html, text, idempotencyKey: logId.slice(0, 256), headers: { 'X-Premarket-Type': `event:founderAlert:${kind}` } });
        await logRef.update({ status: 'sent', reason: res?.suppressed ? 'suppressed-non-production' : null, sentAt: new Date() });
        sent += 1;
      } catch (e) {
        await logRef.update({ status: 'failed', lastError: String(e?.message || e).slice(0, 300), uncertain: true }).catch(() => {});
      }
    }
    return { sent, reason: null };
  } catch (e) {
    console.error('Your Day founder alert failed:', kind, e?.message);
    return { sent: 0, reason: 'error' };
  }
}

/** Places in use (reserved + redeemed) against the cap: one alert per threshold reached, ever. */
export async function checkPlaceThresholds(db, { eventId, nowMs = Date.now() }) {
  try {
    const config = await loadEvent(db, eventId);
    if (!isPublicStatus(config.status)) return [];
    const s = await placeSummary(db, eventId, config, { maxAgeMs: 0, nowMs });
    const cap = config.sponsorship.cap;
    const used = (s.reserved || 0) + (s.redeemed || 0);
    const reached = PLACE_THRESHOLDS.filter((t) => t <= cap && used >= t);
    for (const t of reached) {
      await sendFounderAlert(db, { eventId, kind: 'threshold', key: `places_${t}`, data: { threshold: t, cap, used, reserved: s.reserved || 0, redeemed: s.redeemed || 0 } });
    }
    return reached;
  } catch (e) {
    console.error('Your Day threshold check failed:', e?.message);
    return [];
  }
}

/** For routes: run after the response (never delays or fails the request). */
export function queueFounderAlert(job) {
  const run = () => Promise.resolve().then(job).catch((e) => console.error('Your Day founder alert failed:', e?.message));
  try { after(run); } catch { run(); }
}

/** The fields an alert shows about a submission, from its admin view (getAdminSubmission / adminSubmissionView). */
export function submissionAlertData(view) {
  return {
    submissionId: view?.id || null,
    address: view?.address || null,
    agentName: view?.agent?.name || null,
    officeName: view?.agent?.office || null,
  };
}

/** What the "submitted" alert says about the import (from the admin view's import block). */
export function importOutcomeLine(view) {
  const st = view?.import?.status || view?.importStatus || null;
  if (st === 'done') return 'Imported automatically: ready for Premarket’s review.';
  if (st === 'manual' || st === 'failed' || st === 'skipped') return 'The listing could not be imported automatically: Premarket prepares it by hand (more information may be needed).';
  return 'It is waiting for Premarket’s review.';
}

/** Queue the alerts that follow an agent's new submission (after its import has run). */
export function alertNewSubmission(db, { eventId, submissionId, getView }) {
  queueFounderAlert(async () => {
    const view = await getView();
    const data = { ...submissionAlertData(view), submissionId, importOutcome: importOutcomeLine(view) };
    await sendFounderAlert(db, { eventId, kind: 'submission', key: submissionId, data });
  });
}
