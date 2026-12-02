// HPH weekly report: configuration, in `adminConfig/hphWeeklyReport`.
//
// `adminConfig` has no Firestore rule, so the default deny applies: no browser can read or write it. Only server
// routes using the Admin SDK can, and the only ones that do are super-admin-only (/api/admin/hph-weekly-report).
//
//   enabled        boolean  master switch for the automatic Thursday delivery (default OFF)
//   recipient      string   the ONE address the report goes to. Only the approved address is accepted: its SHA-256
//                           must equal APPROVED_RECIPIENT_SHA256 (hphWeeklyRecipient.js), checked on save AND again
//                           before every send (test sends included). The address itself is not in the code base.
//   enabledFrom    ISO      set each time the report is switched on
//   featuredHistory string[] campaigns already used as case studies (never featured twice)
//   opinionHolds   {id: reason}  campaigns whose opinions are not counted while something is being checked
//   leaderboardExclusions {id: reason}  campaigns left out of the report entirely
//   lastTest / lastRun  outcome of the last test send / scheduled run (recipient masked)
import crypto from 'crypto';
import { adminDb } from '../../firebase/adminApp';
import { APPROVED_RECIPIENT_SHA256 } from './hphWeeklyRecipient';

export const CONFIG_PATH = ['adminConfig', 'hphWeeklyReport'];
const configRef = () => adminDb.collection(CONFIG_PATH[0]).doc(CONFIG_PATH[1]);

export { APPROVED_RECIPIENT_SHA256 };

// Edition 1 (26 Nov 2026, sent by hand) featured these two campaigns: never feature them again.
export const DEFAULT_FEATURED_HISTORY = ['m_4f5dde97f19d3f585db914ca', 'm_917c8c4a963f3fb7346a994c'];
// Carried over from edition 1: a possible internal test opinion, held until confirmed either way.
export const DEFAULT_OPINION_HOLDS = {
  m_a0b504c1b7a40821fcda6c48: 'Possible internal test opinion (created and given within minutes of the campaign); held since edition 1 pending confirmation',
};

const normalise = (email) => String(email ?? '').trim().toLowerCase();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** True only for the approved address (case and surrounding spaces ignored). */
export function isApprovedRecipient(email) {
  const e = normalise(email);
  return Boolean(e) && sha256(e) === APPROVED_RECIPIENT_SHA256;
}

/** "lukew@example.com" -> "l•••w@example.com". */
export function maskEmail(email) {
  const [local = '', domain = ''] = String(email || '').split('@');
  if (!domain) return '•••';
  return `${local.slice(0, 1)}•••${local.length > 2 ? local.slice(-1) : ''}@${domain}`;
}

const asMap = (m) => (m && typeof m === 'object' && !Array.isArray(m) ? m : {});

export async function getHphWeeklyConfig() {
  const snap = await configRef().get();
  const d = snap.exists ? snap.data() || {} : {};
  return {
    enabled: d.enabled === true,
    recipient: typeof d.recipient === 'string' ? d.recipient : null,
    enabledFrom: d.enabledFrom || null,
    updatedAt: d.updatedAt || null,
    updatedByUid: d.updatedByUid || null,
    featuredHistory: Array.isArray(d.featuredHistory) ? d.featuredHistory.filter((x) => typeof x === 'string') : [],
    opinionHolds: asMap(d.opinionHolds),
    leaderboardExclusions: asMap(d.leaderboardExclusions),
    lastTest: d.lastTest || null,
    lastRun: d.lastRun || null,
  };
}

/** Options for computeHphWeeklyFigures: stored lists merged with the defaults above. */
export function reportOptions(config = {}) {
  return {
    featuredHistory: [...new Set([...DEFAULT_FEATURED_HISTORY, ...(config.featuredHistory || [])])],
    opinionHolds: { ...DEFAULT_OPINION_HOLDS, ...asMap(config.opinionHolds) },
    leaderboardExclusions: { ...asMap(config.leaderboardExclusions) },
  };
}

/** What the admin panel may see: the recipient masked, never the address. */
export function publicConfig(config) {
  return {
    enabled: config.enabled,
    recipient: config.recipient ? maskEmail(config.recipient) : null,
    recipientApproved: isApprovedRecipient(config.recipient),
    enabledFrom: config.enabledFrom,
    updatedAt: config.updatedAt,
    lastTest: config.lastTest,
    lastRun: config.lastRun,
    featuredCount: reportOptions(config).featuredHistory.length,
    opinionHolds: Object.keys(reportOptions(config).opinionHolds).length,
  };
}

export class HphWeeklyConfigError extends Error {}

/**
 * Super-admin update: { enabled?: boolean, recipient?: string }. The recipient must be the approved address.
 * Switching on needs the approved recipient saved, and stamps enabledFrom.
 */
export async function updateHphWeeklyConfig({ enabled, recipient }, { adminUid, now = new Date() } = {}) {
  if (recipient !== undefined && !isApprovedRecipient(recipient)) {
    throw new HphWeeklyConfigError('Only the approved address can receive this report. Ask for a code change to use a different one.');
  }
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(configRef());
    const current = snap.exists ? snap.data() || {} : {};
    const nextRecipient = recipient !== undefined ? normalise(recipient) : (typeof current.recipient === 'string' ? current.recipient : null);
    const nextEnabled = typeof enabled === 'boolean' ? enabled : current.enabled === true;
    if (nextEnabled && !isApprovedRecipient(nextRecipient)) throw new HphWeeklyConfigError('Save the approved recipient before switching the report on.');
    const patch = {
      enabled: nextEnabled,
      recipient: nextRecipient,
      updatedAt: now.toISOString(),
      updatedByUid: adminUid || null,
      ...(nextEnabled && current.enabled !== true ? { enabledFrom: now.toISOString() } : {}),
    };
    tx.set(configRef(), patch, { merge: true });
    return { ...current, ...patch };
  });
}

/** After a successful weekly delivery: never feature these campaigns again. */
export async function recordFeatured(ids) {
  if (!ids?.length) return;
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(configRef());
    const have = snap.exists && Array.isArray(snap.data()?.featuredHistory) ? snap.data().featuredHistory : [];
    tx.set(configRef(), { featuredHistory: [...new Set([...have, ...ids])] }, { merge: true });
  });
}

export async function recordConfigField(field, value) {
  await configRef().set({ [field]: value }, { merge: true });
}
