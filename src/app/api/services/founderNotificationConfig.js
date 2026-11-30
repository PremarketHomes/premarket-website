// Founder campaign notifications: configuration.
//
// Stored server-side only, in `adminConfig/founderNotifications`. `adminConfig` has no Firestore rule, so the
// default deny applies: no browser (agent, buyer, office user or even a signed-in super-admin's client SDK) can read
// or write it. Only server routes using the Admin SDK can, and the only route that does is super-admin-only
// (/api/admin/founder-notifications). Recipient addresses are never in the code base, the client bundle or any
// public settings document.
//
//   enabled      boolean   master switch (default off)
//   recipients   string[]  approved addresses (lower-cased, de-duplicated, max MAX_RECIPIENTS)
//   enabledFrom  ISO       set every time notifications are switched ON: only campaigns created at/after this moment
//                          are ever notified, so switching on (or back on) never sends anything retrospective
//   updatedAt / updatedByUid
import crypto from 'crypto';
import { adminDb } from '../../firebase/adminApp';

export const CONFIG_PATH = ['adminConfig', 'founderNotifications'];
export const MAX_RECIPIENTS = 10;
const configRef = () => adminDb.collection(CONFIG_PATH[0]).doc(CONFIG_PATH[1]);

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i;

/** A stable, non-reversible key for a recipient (used in log ids instead of the address). */
export function recipientKey(email) {
  return crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0, 16);
}

/** "founder.one@example.com" -> "f•••e@example.com": enough for a super-admin to recognise, useless elsewhere. */
export function maskEmail(email) {
  const [local = '', domain = ''] = String(email || '').split('@');
  if (!domain) return '•••';
  const head = local.slice(0, 1);
  const tail = local.length > 2 ? local.slice(-1) : '';
  return `${head}•••${tail}@${domain}`;
}

/** Validates and normalises a recipient list. Throws an Error with a user-safe message. */
export function normalizeRecipients(list) {
  if (!Array.isArray(list)) throw new Error('Recipients must be a list of email addresses');
  const out = [];
  for (const raw of list) {
    const email = String(raw ?? '').trim().toLowerCase();
    if (!email) continue;
    if (!EMAIL_RE.test(email) || email.length > 254) throw new Error(`“${String(raw).slice(0, 80)}” is not a valid email address`);
    if (!out.includes(email)) out.push(email);
  }
  if (out.length > MAX_RECIPIENTS) throw new Error(`At most ${MAX_RECIPIENTS} recipients are allowed`);
  return out;
}

/** The stored configuration (defaults when absent: disabled, no recipients). */
export async function getFounderNotificationConfig() {
  const snap = await configRef().get();
  const d = snap.exists ? snap.data() || {} : {};
  return {
    enabled: d.enabled === true,
    recipients: Array.isArray(d.recipients) ? d.recipients.filter((e) => typeof e === 'string') : [],
    enabledFrom: d.enabledFrom || null,
    updatedAt: d.updatedAt || null,
    updatedByUid: d.updatedByUid || null,
    lastTest: d.lastTest || null, // the last TEST send (masked recipients only), see founderTestEmail.js
  };
}

/**
 * Updates the configuration (super-admin route only). Switching ON stamps a new enabledFrom = now, so nothing created
 * before that moment is ever notified. Returns the new configuration.
 */
export async function updateFounderNotificationConfig({ enabled, recipients }, { adminUid, now = new Date() } = {}) {
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(configRef());
    const current = snap.exists ? snap.data() || {} : {};
    const next = {
      enabled: typeof enabled === 'boolean' ? enabled : current.enabled === true,
      recipients: recipients !== undefined ? normalizeRecipients(recipients) : (Array.isArray(current.recipients) ? current.recipients : []),
      enabledFrom: current.enabledFrom || null,
      updatedAt: now.toISOString(),
      updatedByUid: adminUid || null,
      ...(current.lastTest ? { lastTest: current.lastTest } : {}),
    };
    if (next.enabled && next.recipients.length === 0) throw new Error('Add at least one recipient before switching notifications on');
    if (next.enabled && current.enabled !== true) next.enabledFrom = now.toISOString();
    tx.set(configRef(), next);
    return next;
  });
}
