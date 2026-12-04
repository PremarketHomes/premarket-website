import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import { isActiveBso } from './bsoService';
import { isTeamManagerFor, sellingAgentOfProperty } from './teamAccess';

/**
 * Who may receive an email that carries a registered buyer's contact details (name, email, phone): the "New buyer
 * interest" notification and the emailed campaign report. Evaluated LIVE on every send, never cached.
 *
 * A disabled account never receives buyer contact details. "Disabled" means any of:
 *   - its Firebase sign-in account is disabled (or no longer exists);
 *   - its Premarket record is flagged disabled / deactivated, or has a status other than active or invited.
 * An invited (not yet activated) account is NOT disabled: an office-created agent who has not logged in yet still gets
 * their own campaigns' notifications, exactly as before.
 *
 * When the campaign owner cannot receive them, the replacement is someone who is ALREADY authorised to see this
 * campaign's registrations in Premarket (same live rules as the report page), in this order:
 *   1. the campaign's managing BSO (`managedByUid`, while they hold the BSO role in the owner's office);
 *   2. a manager of the campaign's team (teams/{id}.managerUids, teamAccess.isTeamManagerFor).
 * A replacement must also be activated and have a verified sign-in email. Nobody else is ever chosen: no office-wide
 * fallback and no typed address. With no replacement the caller suppresses the email and records an admin alert that
 * holds no buyer information.
 */

const USABLE_STATUSES = ['active', 'invited'];

/**
 * { ok: true } or { ok: false, reason }. Throws only when the sign-in account cannot be checked (e.g. Auth unavailable),
 * so the caller can retry rather than send without knowing.
 */
export async function contactEligibility(uid, user, { requireActivated = false, requireVerified = false, auth = getAuth() } = {}) {
  if (!uid || !user) return { ok: false, reason: 'no-user-document' };
  if (!user.email) return { ok: false, reason: 'no-email' };
  if (user.disabled === true || user.deactivated === true) return { ok: false, reason: 'account-disabled' };
  if (user.accountStatus && !USABLE_STATUSES.includes(user.accountStatus)) return { ok: false, reason: `account-${user.accountStatus}` };
  if (requireActivated && user.accountStatus === 'invited') return { ok: false, reason: 'account-not-activated' };
  let authUser;
  try {
    authUser = await auth.getUser(uid);
  } catch (err) {
    if (err?.code === 'auth/user-not-found') return { ok: false, reason: 'no-auth-account' };
    throw err;
  }
  if (authUser.disabled) return { ok: false, reason: 'auth-disabled' };
  if (requireVerified && authUser.emailVerified !== true) return { ok: false, reason: 'email-unverified' };
  return { ok: true };
}

/** The team(s) a campaign can belong to: the owner's, and the roster selling agent's (teamAccess rules). */
async function teamManagerCandidates(db, { property, owner }) {
  const teamIds = new Set();
  if (owner?.teamId) teamIds.add(owner.teamId);
  const agent = owner ? await sellingAgentOfProperty(db, { property, owner }) : null;
  if (agent?.user?.teamId) teamIds.add(agent.user.teamId);
  const out = [];
  for (const id of teamIds) {
    const t = await db.collection('teams').doc(id).get();
    for (const uid of (t.exists && Array.isArray(t.data().managerUids) ? t.data().managerUids : [])) if (!out.includes(uid)) out.push(uid);
  }
  return out;
}

/**
 * Who should receive this campaign's buyer-contact notification:
 *   { kind: 'owner' | 'managingBso' | 'teamManager', uid, user, ownerReason? }  or  { kind: null, uid: null, ownerReason }.
 */
export async function resolveBuyerContactRecipient(db, { property, auth = getAuth() }) {
  const ownerUid = property?.userId || null;
  const ownerSnap = ownerUid ? await db.collection('users').doc(ownerUid).get() : null;
  const owner = ownerSnap?.exists ? ownerSnap.data() : null;
  const primary = await contactEligibility(ownerUid, owner, { auth });
  if (primary.ok) return { kind: 'owner', uid: ownerUid, user: owner };

  const candidates = [];
  if (property.managedByUid && owner?.officeId) candidates.push({ uid: property.managedByUid, kind: 'managingBso' });
  for (const uid of await teamManagerCandidates(db, { property, owner })) candidates.push({ uid, kind: 'teamManager' });

  const tried = new Set([ownerUid]);
  for (const c of candidates) {
    if (tried.has(c.uid)) continue;
    tried.add(c.uid);
    const snap = await db.collection('users').doc(c.uid).get();
    const user = snap.exists ? snap.data() : null;
    const authorised = c.kind === 'managingBso'
      ? await isActiveBso(db, { uid: c.uid, officeId: owner.officeId })
      : await isTeamManagerFor(db, { actorUid: c.uid, actor: user, property, owner });
    if (!authorised) continue;
    if ((await contactEligibility(c.uid, user, { requireActivated: true, requireVerified: true, auth })).ok) {
      return { kind: c.kind, uid: c.uid, user, ownerReason: primary.reason };
    }
  }
  return { kind: null, uid: null, user: null, ownerReason: primary.reason };
}

/**
 * For a typed recipient address: the Premarket account it belongs to when that account is disabled (see above), else
 * null. Unknown addresses (not a Premarket account) are null: this only stops buyer details reaching disabled accounts.
 */
export async function disabledAccountForEmail(db, email, { auth = getAuth() } = {}) {
  const e = String(email || '').trim().toLowerCase();
  if (!e) return null;
  let authUser;
  try {
    authUser = await auth.getUserByEmail(e);
  } catch (err) {
    if (err?.code === 'auth/user-not-found') return null;
    throw err;
  }
  if (authUser.disabled) return { uid: authUser.uid, reason: 'auth-disabled' };
  const snap = await db.collection('users').doc(authUser.uid).get();
  const user = snap.exists ? snap.data() : null;
  if (user && (user.disabled === true || user.deactivated === true || (user.accountStatus && !USABLE_STATUSES.includes(user.accountStatus)))) {
    return { uid: authUser.uid, reason: 'account-disabled' };
  }
  return null;
}

/**
 * Server-only admin alert (`adminAlerts`, closed to every client by the catch-all rule). Never holds buyer information:
 * ids, the property address, the reason and who was (not) notified. One document per id, so retries never duplicate it.
 * Never throws: an alert that cannot be written is logged, and never blocks the caller.
 */
export async function recordAdminAlert(db, id, alert) {
  try {
    const ref = db.collection('adminAlerts').doc(id);
    const existing = await ref.get();
    if (existing.exists) await ref.update({ lastSeenAt: FieldValue.serverTimestamp() });
    else await ref.set({ ...alert, status: 'open', createdAt: FieldValue.serverTimestamp() });
    return true;
  } catch (err) {
    console.error('admin alert could not be recorded', id, err?.message);
    return false;
  }
}
