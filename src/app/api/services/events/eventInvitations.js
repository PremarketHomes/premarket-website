/**
 * Prepared Your Day onboarding: the Harcourts roster import, activation links, activation, and the branded password
 * recovery request. SERVER-ONLY; every collection here is covered by the firestore.rules default deny.
 *
 * Roster import (superadmin, from an authorised Harcourts roster): for each agent Premarket records the name, email,
 * office, country, eligibility and sponsorship entitlement, so the agent repeats nothing.
 *   - New email    → a Premarket agent account is prepared (Firebase Auth user with NO password, `accountStatus:
 *                    'invited'`, the same shape as an office-invited agent, but with no office membership) and an
 *                    'invited' participation record. The agent sets their own password from the activation link.
 *   - Existing agent → never a second account, never a password reset, never a change to their account: only an
 *                    'invited' participation record; they activate by signing in with their existing password.
 *   - Anything else (a buyer-only account, a disabled account, an office that isn't taking part) is reported, unchanged.
 * Importing never reserves a place: a place is reserved (or the agent waitlisted) when they activate, so the 100-place
 * cap and its ledger are exactly as before.
 *
 * Activation links (`eventInvitations/{sha256(token)}`) follow officeActivationService.js: a random token, only its
 * hash stored, 14 days, revoked when a newer link is issued, and a page load changes nothing (link scanners).
 * Password set-up mints a fresh Firebase password code only when the agent submits a password, and the password goes
 * straight from the browser to Firebase. Activation itself is authorised by the signed-in account (the participant
 * record is theirs), never by the token alone.
 */
import crypto from 'node:crypto';
import { after } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import {
  COLL, EventError, eventDefinition, loadEvent, participantDocId, auditEntry,
} from './eventStore';
import { isPublicStatus } from './eventPresentation';

// During the private presentation ('draft', 'preview') no agent account, invitation or activation may be created.
const PRESENTATION_ONLY = 'Your Day is a private presentation until Harcourts approves the partnership and Premarket opens it. Agent onboarding starts then.';
import { officeKeyFor, participantView } from './eventParticipants';
import { validateRosterRow, MAX_ROSTER_ROWS } from '../../../utils/events/roster';
import { PLACEHOLDER_AVATAR_URL } from '../../../utils/avatar';
import { publicOrigin } from './eventOrigin';

const TOKEN_TTL_MS = 14 * 24 * 3600 * 1000;
const MAX_USES = 25;
const isAgentUser = (u) => !!(u?.agent || u?.isAgent || u?.roles?.includes?.('agent'));

export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// Links in emails use eventOrigin.publicOrigin: never the request's Host header.
export { publicOrigin };

export const activationUrl = (def, token, env) => `${publicOrigin(env)}/${def.slug}/activate?t=${token}`;

/* ───────────────────────────── activation links ───────────────────────────── */

/** Issues a fresh activation link for one participant (revoking any earlier one). Returns { url, expiresAtMs, key }. */
export async function issueInvitation(db, { eventId, uid, email, existingAccount, actorUid, nowMs = Date.now() }) {
  const def = eventDefinition(eventId);
  const old = await db.collection(COLL.invitations).where('eventId', '==', eventId).where('uid', '==', uid).get();
  await Promise.all(old.docs.filter((d) => d.data().revoked !== true).map((d) => d.ref.update({ revoked: true, revokedAtMs: nowMs })));
  const token = crypto.randomBytes(32).toString('base64url');
  const key = hashToken(token);
  await db.collection(COLL.invitations).doc(key).set({
    eventId, uid, email: String(email || '').toLowerCase(), existingAccount: existingAccount === true,
    createdAt: FieldValue.serverTimestamp(), createdAtMs: nowMs, expiresAtMs: nowMs + TOKEN_TTL_MS,
    uses: 0, revoked: false, activatedAtMs: null, issuedBy: actorUid || null,
  });
  return { url: activationUrl(def, token), expiresAtMs: nowMs + TOKEN_TTL_MS, key };
}

/** Shared token checks: a generic message for every failure, so a link reveals nothing about any account. */
async function loadInvitation(db, token, nowMs = Date.now()) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) throw new EventError('This activation link isn’t valid.', 404, 'invalid-link');
  const ref = db.collection(COLL.invitations).doc(hashToken(token));
  const snap = await ref.get();
  if (!snap.exists) throw new EventError('This activation link isn’t valid.', 404, 'invalid-link');
  const inv = snap.data();
  if (inv.revoked) throw new EventError('This activation link has been replaced by a newer one. Use the latest email, or ask Premarket for a new link.', 410, 'link-replaced');
  if (nowMs > inv.expiresAtMs) throw new EventError('This activation link has expired. Ask Premarket for a new one.', 410, 'link-expired');
  if ((inv.uses || 0) >= MAX_USES) throw new EventError('This activation link has been used too many times. Ask Premarket for a new one.', 429, 'link-overused');
  let authUser = null;
  try { authUser = await getAuth().getUser(inv.uid); } catch { /* removed */ }
  if (!authUser || authUser.disabled) throw new EventError('This activation link isn’t valid.', 404, 'invalid-link');
  const [userSnap, partSnap] = await Promise.all([
    db.collection('users').doc(inv.uid).get(),
    db.collection(COLL.participants).doc(participantDocId(inv.eventId, inv.uid)).get(),
  ]);
  if (!userSnap.exists || !partSnap.exists) throw new EventError('This activation link isn’t valid.', 404, 'invalid-link');
  // An agent Premarket has removed (or who withdrew) can't use their link any more.
  if (['removed', 'declined', 'withdrawn'].includes(partSnap.data().status)) throw new EventError('This activation link isn’t valid any more. Contact Premarket if you think this is a mistake.', 410, 'not-participating');
  return { ref, inv, authUser, user: userSnap.data(), part: partSnap.data() };
}

/** "l•••@example.com" */
const maskEmail = (email) => {
  const s = String(email || ''); const at = s.lastIndexOf('@');
  return at < 1 ? '' : `${s[0]}${'•'.repeat(Math.min(Math.max(at - 1, 2), 6))}${s.slice(at)}`;
};

/**
 * Read-only (the activation page LOADING): what the page needs to greet the agent. Changes nothing, mints nothing.
 * { eventId, firstName, officeName, country, needsPassword, existingAccount, emailHint, hasPhoto, activated }
 */
export async function inspectInvitation(db, { eventId, token, nowMs = Date.now() }) {
  const { inv, user, part } = await loadInvitation(db, token, nowMs);
  if (inv.eventId !== eventId) throw new EventError('This activation link isn’t valid.', 404, 'invalid-link');
  return {
    eventId,
    firstName: user.firstName || '',
    officeName: part.declaredOffice?.name || null,
    country: part.country || null,
    needsPassword: user.accountStatus === 'invited' && inv.existingAccount !== true,
    existingAccount: inv.existingAccount === true,
    emailHint: maskEmail(inv.email),
    hasPhoto: !!user.avatar && user.avatar !== PLACEHOLDER_AVATAR_URL,
    activated: part.status !== 'invited',
    status: part.status,
  };
}

/**
 * The agent submitted their new password (prepared accounts only): mints a FRESH Firebase password code for the
 * browser to complete with Firebase's own client SDK. { oobCode } — or { alreadyActive: true }.
 */
export async function beginPasswordSetup(db, { eventId, token, nowMs = Date.now() }) {
  const { ref, inv, authUser, user } = await loadInvitation(db, token, nowMs);
  if (inv.eventId !== eventId) throw new EventError('This activation link isn’t valid.', 404, 'invalid-link');
  if (inv.existingAccount === true || user.accountStatus !== 'invited') return { alreadyActive: true };
  await ref.update({ uses: (inv.uses || 0) + 1, lastUsedAtMs: nowMs });
  const link = await getAuth().generatePasswordResetLink(authUser.email);
  const oobCode = new URL(link).searchParams.get('oobCode');
  if (!oobCode) throw new Error('Could not create a password set-up code');
  return { oobCode };
}

/* ───────────────────────────── activation ───────────────────────────── */

/**
 * The signed-in agent accepts the participation terms and activates their prepared participation: 'invited' →
 * 'approved', then a place is reserved (or they join the waitlist) through the ordinary ledger. A prepared account
 * becomes 'active' here. Idempotent: activating again returns the current state. Never changes an office, a role,
 * a password or any other account detail.
 */
export async function activateParticipation(db, { eventId, uid, token = null, acceptTerms, termsVersion, nowMs = Date.now() }) {
  const def = eventDefinition(eventId);
  const config = await loadEvent(db, eventId);
  if (acceptTerms !== true || termsVersion !== def.termsVersion) throw new EventError('Please accept the Your Day participation terms.', 400, 'terms');
  const partRef = db.collection(COLL.participants).doc(participantDocId(eventId, uid));
  const userRef = db.collection('users').doc(uid);

  const changed = await db.runTransaction(async (tx) => {
    const [partSnap, userSnap] = await Promise.all([tx.get(partRef), tx.get(userRef)]);
    if (!partSnap.exists) throw new EventError('There’s no Your Day invitation for this account. Check you’re signed in with the email your invitation was sent to.', 404, 'not-invited');
    const p = partSnap.data();
    if (p.status !== 'invited') return false; // already activated (or decided by Premarket): nothing to do
    // Activation (accepting the terms) is possible once the event is public ('open' or 'paused'). It never takes a
    // sponsored place. Never during the private presentation ('draft', 'preview').
    if (['draft', 'preview', 'closed', 'archived'].includes(config.status)) throw new EventError('Your Day activation isn’t open right now. Please check back soon.', 409, 'event-closed');
    tx.update(partRef, {
      status: 'approved',
      termsVersion: def.termsVersion,
      termsAcceptedAtMs: nowMs,
      appliedAt: FieldValue.serverTimestamp(),
      appliedAtMs: nowMs,
      activatedAtMs: nowMs,
      decidedAtMs: nowMs,
      decidedBy: 'roster',
      history: [...(p.history || []), { at: nowMs, status: 'approved', by: uid, note: 'activated' }].slice(-20),
    });
    const u = userSnap.exists ? userSnap.data() : null;
    if (u?.accountStatus === 'invited') tx.update(userRef, { accountStatus: 'active', activatedAt: FieldValue.serverTimestamp() });
    auditEntry(db, { eventId, action: 'participant.activated', actorUid: uid, actorRole: 'agent', target: { uid }, detail: { termsVersion: def.termsVersion, via: token ? 'activation-link' : 'signed-in' } }, tx);
    return true;
  });

  if (token) {
    // Best effort: mark the link used (it is the participant record, not the link, that matters from here on).
    const ref = db.collection(COLL.invitations).doc(hashToken(token));
    await ref.get().then((s) => (s.exists && s.data().uid === uid ? ref.update({ activatedAtMs: nowMs }) : null)).catch(() => {});
  }

  // Activation never reserves a place: sponsored places belong to property submissions (see eventLedger.js).
  const part = (await partRef.get()).data();
  return { participant: participantView(part), activated: changed, allocation: null };
}

/* ───────────────────────────── roster import ───────────────────────────── */

const NEW_AGENT_DOC = (v, actorUid, eventId) => ({
  // The same shape as an individually joined or office-invited agent (join/page.js, officeImportService.js), with no
  // office membership: the Harcourts office is recorded on the participation record for Your Day only.
  activeCampaigns: 0,
  availableCampaigns: 9999,
  avatar: PLACEHOLDER_AVATAR_URL,
  buyerMetrics: { budget: 0, cashBuyer: false, investor: false },
  created: FieldValue.serverTimestamp(),
  email: v.email,
  firstName: v.firstName,
  lastName: v.lastName,
  companyName: v.officeName,
  pro: true,
  agent: true,
  active: true,
  roles: ['agent'],
  showLeaderboard: true,
  tags: ['new', 'event-roster'],
  updatedAt: FieldValue.serverTimestamp(),
  accountStatus: 'invited',
  invitedAt: FieldValue.serverTimestamp(),
  invitedBy: actorUid,
  createdVia: `event-roster:${eventId}`,
});

/**
 * Import (or, with dryRun, preview) a roster. `rows` are raw field objects ({ firstName, lastName, email, officeName,
 * officeCity, country, mobile, entitlement, line? }); each is re-validated here. Returns { results, summary, batchId }.
 * Each result: { line, email, name, country, office, outcome, uid?, status?, activationUrl?, errors? } where outcome is
 * 'new-account' | 'existing-agent' | 'already-participating' | 'error'. Activation URLs are returned once, to the
 * importing superadmin, and never stored.
 */
export async function importRoster(db, { eventId, rows, actorUid, dryRun = true, nowMs = Date.now(), onInvited = null }) {
  const def = eventDefinition(eventId);
  const config = await loadEvent(db, eventId);
  if (!Array.isArray(rows) || rows.length === 0) throw new EventError('Add at least one agent.', 400, 'invalid');
  if (rows.length > MAX_ROSTER_ROWS) throw new EventError(`Import at most ${MAX_ROSTER_ROWS} agents at a time.`, 400, 'too-many');
  // Checking a roster changes nothing and is always allowed; importing creates accounts, so only once the event is public.
  if (!dryRun && !isPublicStatus(config.status)) throw new EventError(PRESENTATION_ONLY, 409, 'presentation-only');
  const batchId = `roster_${nowMs.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const seen = new Set();
  const results = [];

  for (let i = 0; i < rows.length; i += 1) {
    const raw = rows[i] || {};
    const line = Number.isInteger(raw.line) ? raw.line : i + 2;
    const { value: v, errors } = validateRosterRow(raw);
    if (!errors.email && seen.has(v.email)) errors.email = 'This email appears earlier in the roster.';
    if (!errors.email) seen.add(v.email);
    if (v.country && !config.eligibility.countries.includes(v.country)) errors.country = 'This country isn’t part of the event.';
    const base = { line, email: v.email, name: `${v.firstName} ${v.lastName}`.trim(), country: v.country, office: v.officeName };
    if (Object.keys(errors).length) { results.push({ ...base, outcome: 'error', errors }); continue; }

    let authUser = null;
    try { authUser = await getAuth().getUserByEmail(v.email); } catch (e) { if (e?.code !== 'auth/user-not-found') throw e; }
    let user = null; let part = null;
    if (authUser) {
      if (authUser.disabled) { results.push({ ...base, outcome: 'error', errors: { email: 'This Premarket account is disabled. Nothing was changed.' } }); continue; }
      const [uSnap, pSnap] = await Promise.all([
        db.collection('users').doc(authUser.uid).get(),
        db.collection(COLL.participants).doc(participantDocId(eventId, authUser.uid)).get(),
      ]);
      user = uSnap.exists ? uSnap.data() : null;
      part = pSnap.exists ? pSnap.data() : null;
      if (!isAgentUser(user)) { results.push({ ...base, outcome: 'error', errors: { email: 'This email belongs to a Premarket account that isn’t an agent account. Nothing was changed: contact the person directly.' } }); continue; }
      if (user.officeId && config.eligibility.excludeOfficeIds.includes(user.officeId)) { results.push({ ...base, outcome: 'error', errors: { officeName: 'This agent’s office isn’t taking part. Nothing was changed.' } }); continue; }
    }
    const outcome = !authUser ? 'new-account' : part ? 'already-participating' : 'existing-agent';
    const result = { ...base, outcome, uid: authUser?.uid || null, status: part?.status || null };
    if (dryRun) { results.push(result); continue; }

    if (outcome === 'already-participating') {
      // Never changes their status or anything they chose: only records that the roster confirmed them.
      await db.collection(COLL.participants).doc(participantDocId(eventId, authUser.uid)).update({ roster: { confirmedAtMs: nowMs, batchId, importedBy: actorUid } });
      results.push(result);
      continue;
    }

    let uid = authUser?.uid || null;
    if (!uid) {
      try {
        const created = await getAuth().createUser({ email: v.email, displayName: base.name, emailVerified: false, disabled: false });
        uid = created.uid;
        await db.collection('users').doc(uid).create(NEW_AGENT_DOC(v, actorUid, eventId));
      } catch (e) {
        if (e?.code === 'auth/email-already-exists') { results.push({ ...base, outcome: 'error', errors: { email: 'An account with this email was created a moment ago. Import again to include it.' } }); continue; }
        throw e;
      }
    }

    const partRef = db.collection(COLL.participants).doc(participantDocId(eventId, uid));
    const record = {
      eventId,
      uid,
      status: 'invited',
      country: v.country,
      declaredOffice: { name: v.officeName, city: v.officeCity || '' },
      officeId: user?.officeId || null,
      officeKey: officeKeyFor({ officeId: user?.officeId, country: v.country, officeName: v.officeName, officeCity: v.officeCity }),
      mobile: v.mobile || null,
      verification: { method: 'roster', at: nowMs },
      ...(v.entitlement ? { entitlement: v.entitlement } : {}),
      roster: { importedAtMs: nowMs, batchId, importedBy: actorUid },
      termsVersion: null,
      termsAcceptedAtMs: null,
      appliedAt: FieldValue.serverTimestamp(),
      appliedAtMs: nowMs,
      decidedAtMs: nowMs,
      decidedBy: actorUid,
      history: [{ at: nowMs, status: 'invited', by: actorUid, note: batchId }],
    };
    const createdPart = await db.runTransaction(async (tx) => {
      const existing = await tx.get(partRef);
      if (existing.exists) return false;
      tx.create(partRef, record);
      auditEntry(db, { eventId, action: 'participant.invited', actorUid, actorRole: 'superAdmin', target: { uid }, detail: { country: v.country, newAccount: !authUser, batchId } }, tx);
      return true;
    });
    if (!createdPart) { results.push({ ...result, uid, outcome: 'already-participating' }); continue; }

    const link = await issueInvitation(db, { eventId, uid, email: v.email, existingAccount: !!authUser, actorUid, nowMs });
    if (typeof onInvited === 'function') onInvited({ uid, email: v.email, firstName: v.firstName, officeName: v.officeName, country: v.country, existingAccount: !!authUser, url: link.url, expiresAtMs: link.expiresAtMs, key: link.key });
    results.push({ ...result, uid, status: 'invited', activationUrl: link.url });
  }

  const count = (o) => results.filter((r) => r.outcome === o).length;
  const summary = { total: results.length, newAccounts: count('new-account'), existingAgents: count('existing-agent'), alreadyParticipating: count('already-participating'), errors: count('error') };
  if (!dryRun) await auditEntry(db, { eventId, action: 'roster.imported', actorUid, actorRole: 'superAdmin', target: null, detail: { batchId, ...summary } });
  return { results, summary, batchId: dryRun ? null : batchId, dryRun, def: { name: def.name } };
}

/** A fresh activation link for one invited participant (superadmin "Copy activation link"); revokes the previous. */
export async function reissueInvitation(db, { eventId, uid, actorUid, nowMs = Date.now() }) {
  eventDefinition(eventId);
  if (!isPublicStatus((await loadEvent(db, eventId)).status)) throw new EventError(PRESENTATION_ONLY, 409, 'presentation-only');
  const [pSnap, uSnap] = await Promise.all([
    db.collection(COLL.participants).doc(participantDocId(eventId, uid)).get(),
    db.collection('users').doc(uid).get(),
  ]);
  if (!pSnap.exists || pSnap.data().status !== 'invited') throw new EventError('Only an agent who hasn’t activated yet can be sent a new activation link.', 409, 'not-invited');
  const user = uSnap.exists ? uSnap.data() : {};
  const link = await issueInvitation(db, { eventId, uid, email: user.email, existingAccount: user.accountStatus !== 'invited', actorUid, nowMs });
  await auditEntry(db, { eventId, action: 'participant.invitation-reissued', actorUid, actorRole: 'superAdmin', target: { uid }, detail: null });
  return { uid, url: link.url, expiresAtMs: link.expiresAtMs, key: link.key, email: user.email, firstName: user.firstName || '', officeName: pSnap.data().declaredOffice?.name || null, country: pSnap.data().country, existingAccount: user.accountStatus !== 'invited' };
}

/* ───────────────────────────── password recovery ───────────────────────────── */

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

/** Fixed-window counter (transactional). true = allowed. */
export async function allowRequest(db, key, { max, windowMs, nowMs = Date.now() }) {
  const ref = db.collection(COLL.throttle).doc(hashToken(key));
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const d = s.exists ? s.data() : null;
    if (!d || nowMs - (d.windowStartMs || 0) >= windowMs) {
      tx.set(ref, { windowStartMs: nowMs, count: 1, expiresAt: new Date(nowMs + windowMs) });
      return true;
    }
    if ((d.count || 0) >= max) return false;
    tx.update(ref, { count: (d.count || 0) + 1 });
    return true;
  });
}

/** A Your Day branded password link: Firebase's own reset code, completed on /yourday/reset-password. */
export async function yourDayPasswordLink(def, email, { purpose = 'reset' } = {}) {
  const link = await getAuth().generatePasswordResetLink(email);
  const oobCode = new URL(link).searchParams.get('oobCode');
  if (!oobCode) throw new Error('Could not create a password code');
  return `${publicOrigin()}/${def.slug}/reset-password?oobCode=${encodeURIComponent(oobCode)}${purpose === 'setup' ? '&setup=1' : ''}`;
}

/**
 * "Forgotten your password?" from Your Day. Always answers the same way, straight away (the lookup and email happen
 * after the response), so it reveals nothing about which emails have accounts. Throttled per email (3/hour) and per
 * client (20/hour). `send({ email, firstName, url })` delivers the branded email (recorded, never sent, on staging).
 */
export async function requestPasswordRecovery(db, { eventId, email, clientKey, send, nowMs = Date.now() }) {
  const def = eventDefinition(eventId);
  const addr = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(addr) || addr.length > 254) throw new EventError('Enter a valid email address.', 400, 'invalid-email');
  const work = async () => {
    const okClient = await allowRequest(db, `recovery-client:${clientKey || 'unknown'}`, { max: 20, windowMs: 3600e3, nowMs });
    const okEmail = okClient && await allowRequest(db, `recovery-email:${addr}`, { max: 3, windowMs: 3600e3, nowMs });
    if (!okEmail) return { sent: false, reason: 'throttled' };
    let authUser = null;
    try { authUser = await getAuth().getUserByEmail(addr); } catch (e) { if (e?.code !== 'auth/user-not-found') throw e; }
    if (!authUser || authUser.disabled) return { sent: false, reason: 'no-account' };
    // The Your Day branded reset is only for Your Day accounts (a participant or a leadership grant), and only once the
    // event is public. Anyone else is answered the same way and sent nothing (the ordinary Premarket reset still works).
    const [config, partSnap, grantSnap] = await Promise.all([
      loadEvent(db, eventId),
      db.collection(COLL.participants).doc(participantDocId(eventId, authUser.uid)).get(),
      db.collection(COLL.grants).doc(`${eventId}_${authUser.uid}`).get(),
    ]);
    if (!isPublicStatus(config.status)) return { sent: false, reason: 'presentation-only' };
    if (!partSnap.exists && !(grantSnap.exists && grantSnap.data().status === 'active')) return { sent: false, reason: 'not-a-participant' };
    const userSnap = await db.collection('users').doc(authUser.uid).get();
    const url = await yourDayPasswordLink(def, addr);
    await send({ email: addr, firstName: userSnap.exists ? userSnap.data().firstName || '' : '', url, uid: authUser.uid });
    return { sent: true };
  };
  return { ok: true, work };
}

/** For routes: runs `work` after the response, so its timing never shows whether an account exists. */
export function runAfterResponse(work) {
  const run = () => Promise.resolve().then(work).catch((e) => console.error('yourday recovery failed:', e?.message));
  try { after(run); } catch { run(); }
}
