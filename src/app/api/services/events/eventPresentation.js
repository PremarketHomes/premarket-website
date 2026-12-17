/**
 * Private presentation access for an event that is not yet public (status 'draft' or 'preview').
 *
 * While Harcourts has not approved the partnership, the Your Day pages are a private presentation: only people holding
 * a personal presentation link may see them. A Premarket super admin creates one link per recipient in the event
 * console (Presentation tab), sends it, and can revoke it at any time. Opening a link sets an httpOnly cookie holding
 * the same token, so the recipient can move between the landing page and the leadership demonstration.
 *
 *   eventPresentationLinks/{sha256(token)}  { eventId, linkId, label, organisation, createdAt, createdBy, expiresAtMs,
 *                                            revokedAt, revokedBy, lastOpenedAt, openCount }
 *
 * Only the SHA-256 of a token is stored, so the database never holds a usable link; the token is shown once, when the
 * link is created. The collection is covered by the firestore.rules default deny (server-only).
 *
 * Links work only while the event is 'preview' (the private presentation). 'draft' hides the event from everyone,
 * link holders included (the console's "Hide"), and the links work again if the presentation restarts. Once the event
 * is opened (status 'open', and afterwards 'paused' or 'closed'), the pages are public and no link is needed.
 * 'archived' is a 404 for everyone.
 */
import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { eventDefinition, auditEntry, EventError } from './eventStore';

export const PRESENTATION_COLL = 'eventPresentationLinks';
export const PRESENTATION_COOKIE = 'yd_presentation';
/** Statuses in which the event's pages are private (presentation links only). */
export const PRIVATE_STATUSES = Object.freeze(['draft', 'preview']);
export const PUBLIC_STATUSES = Object.freeze(['open', 'paused', 'closed']);
export const DEFAULT_DAYS = 30;
export const MAX_DAYS = 90;
const MAX_LINKS_LISTED = 200;

const TOKEN_RE = /^[A-Za-z0-9_-]{40,64}$/;
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const toIso = (v) => {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate().toISOString();
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'number') return new Date(v).toISOString();
  return null;
};
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export const isPrivateStatus = (status) => PRIVATE_STATUSES.includes(status);
export const isPublicStatus = (status) => PUBLIC_STATUSES.includes(status);
export const looksLikeToken = (t) => typeof t === 'string' && TOKEN_RE.test(t);

/** The link a recipient opens: /yourday/access/{token}. */
export function presentationPath(def, token) {
  return `/${def.slug}/access/${token}`;
}

function linkStatus(d, nowMs) {
  if (d.revokedAt) return 'revoked';
  if (!Number.isFinite(d.expiresAtMs) || d.expiresAtMs <= nowMs) return 'expired';
  return 'active';
}

/** The admin view of a link: never the token or its hash. */
function adminView(d, nowMs) {
  return {
    linkId: d.linkId,
    label: d.label || '',
    organisation: d.organisation || '',
    createdAt: toIso(d.createdAt),
    createdBy: d.createdBy || null,
    expiresAt: toIso(d.expiresAtMs),
    revokedAt: toIso(d.revokedAt),
    lastOpenedAt: toIso(d.lastOpenedAt),
    openCount: Number.isInteger(d.openCount) ? d.openCount : 0,
    status: linkStatus(d, nowMs),
  };
}

/** Create a personal presentation link. Returns the path ONCE (with the token); only its hash is stored. */
export async function createPresentationLink(db, { eventId, label, organisation = '', days = DEFAULT_DAYS, actorUid, nowMs = Date.now() }) {
  const def = eventDefinition(eventId);
  const name = clean(label, 80);
  if (!name) throw new EventError('Enter who the link is for.', 400, 'invalid');
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > MAX_DAYS) throw new EventError(`The link can last from 1 to ${MAX_DAYS} days.`, 400, 'invalid');
  const token = crypto.randomBytes(32).toString('base64url');
  const linkId = crypto.randomBytes(8).toString('hex');
  const data = {
    eventId,
    linkId,
    label: name,
    organisation: clean(organisation, 120),
    createdAt: FieldValue.serverTimestamp(),
    createdBy: actorUid || null,
    expiresAtMs: nowMs + n * 24 * 3600e3,
    revokedAt: null,
    revokedBy: null,
    lastOpenedAt: null,
    openCount: 0,
  };
  await db.collection(PRESENTATION_COLL).doc(sha256(token)).create(data);
  await auditEntry(db, { eventId, action: 'presentation.link.create', actorUid, actorRole: 'superAdmin', target: { linkId }, detail: { label: data.label, organisation: data.organisation, days: n } });
  return { path: presentationPath(def, token), link: adminView({ ...data, createdAt: new Date(nowMs) }, nowMs) };
}

export async function listPresentationLinks(db, eventId, nowMs = Date.now()) {
  eventDefinition(eventId);
  const snap = await db.collection(PRESENTATION_COLL).where('eventId', '==', eventId).limit(MAX_LINKS_LISTED).get();
  return snap.docs.map((d) => adminView(d.data(), nowMs)).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function revokePresentationLink(db, { eventId, linkId, actorUid }) {
  eventDefinition(eventId);
  if (typeof linkId !== 'string' || !/^[a-f0-9]{16}$/.test(linkId)) throw new EventError('Not found', 404, 'not-found');
  const snap = await db.collection(PRESENTATION_COLL).where('eventId', '==', eventId).where('linkId', '==', linkId).limit(1).get();
  if (snap.empty) throw new EventError('Not found', 404, 'not-found');
  const ref = snap.docs[0].ref;
  if (!snap.docs[0].data().revokedAt) {
    await ref.update({ revokedAt: FieldValue.serverTimestamp(), revokedBy: actorUid || null });
    await auditEntry(db, { eventId, action: 'presentation.link.revoke', actorUid, actorRole: 'superAdmin', target: { linkId } });
  }
  return { revoked: true };
}

/** Presentation links open the event only while it is a private presentation ('preview'), or once it is public. */
export const linksWork = (status) => status === 'preview';

/**
 * Is this token a live presentation link for the event? Returns { ref, data } or null. One document read; never throws
 * for a bad token (a database error does throw, and callers treat that as "no access").
 */
export async function findPresentationLink(db, eventId, token, nowMs = Date.now()) {
  if (!looksLikeToken(token)) return null;
  const ref = db.collection(PRESENTATION_COLL).doc(sha256(token));
  const snap = await ref.get();
  if (!snap.exists) return null;
  const data = snap.data();
  if (data.eventId !== eventId || linkStatus(data, nowMs) !== 'active') return null;
  return { ref, data };
}

/** Record that a link was opened (the access route only, not every page view). Best effort. */
export async function recordPresentationOpen(ref) {
  try {
    await ref.update({ lastOpenedAt: FieldValue.serverTimestamp(), openCount: FieldValue.increment(1) });
  } catch (e) {
    console.error('presentation link: could not record the open:', e?.message);
  }
}

/** Cookie lifetime for an opened link: until the link expires, at most MAX_DAYS. */
export function cookieMaxAgeSeconds(data, nowMs = Date.now()) {
  const s = Math.floor((data.expiresAtMs - nowMs) / 1000);
  return Math.max(60, Math.min(s, MAX_DAYS * 24 * 3600));
}

/**
 * The access decision for a page or public route of the event, given its status and the request's presentation
 * cookie. `{ allowed, private, presentation }`: presentation = the visitor holds a live presentation link.
 */
export async function presentationAccess(db, { eventId, status, cookieToken, nowMs = Date.now() }) {
  // 'draft' hides the event from everyone, presentation links included (the console's "Hide"); 'archived' is finished.
  if (!linksWork(status) && !isPublicStatus(status)) return { allowed: false, private: true, presentation: false };
  const link = cookieToken ? await findPresentationLink(db, eventId, cookieToken, nowMs) : null;
  const presentation = !!link;
  if (isPrivateStatus(status)) return { allowed: presentation, private: true, presentation };
  return { allowed: true, private: false, presentation };
}
