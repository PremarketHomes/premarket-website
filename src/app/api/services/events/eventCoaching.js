/**
 * Your Day weekly coaching webinars (admin-managed, stored on the event document as `coaching`).
 *
 * Premarket runs the sessions on the webinar tool it already uses: this stores only the schedule and the links
 * (join link, recording, resources), validated here so nothing unsafe is ever shown to agents. The join link is for
 * participants only: the public landing page gets the title and time of the next session, never the link.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { randomBytes } from 'node:crypto';
import { COLL, EventError, eventDefinition, effectiveConfig, auditEntry } from './eventStore';

export const MAX_WEBINARS = 60;
export const MAX_RESOURCES = 20;
const MAX_DURATION_MIN = 240;
const LIVE_GRACE_MS = 15 * 60 * 1000; // "live" from 15 minutes before the start

const clean = (v, max) => (typeof v === 'string' ? v.normalize('NFKC').replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, max) : '');

/** An https link without credentials, or null. */
export function safeHttpsUrl(v) {
  if (typeof v !== 'string' || !v.trim() || v.length > 1000) return null;
  let u;
  try { u = new URL(v.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) return null;
  return u.toString();
}

/** A real IANA time zone (as the runtime knows it), or null. */
export function validTimeZone(tz) {
  if (typeof tz !== 'string' || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(tz)) return null;
  try { new Intl.DateTimeFormat('en-AU', { timeZone: tz }).format(0); return tz; } catch { return null; }
}

function cleanResources(list, max = MAX_RESOURCES) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const r of list.slice(0, max)) {
    const url = safeHttpsUrl(r?.url);
    const title = clean(r?.title, 120);
    if (!url || !title) throw new EventError('Each resource needs a title and an https link.', 400, 'invalid-resource');
    out.push({ title, url });
  }
  return out;
}

/**
 * Validate one webinar from the console. `startsAt` is an ISO time (UTC or with offset); `timeZone` the host's IANA
 * zone, used for display; the duration is in minutes. Throws EventError('…', 400, 'invalid-webinar').
 */
export function validateWebinar(input, { nowMs = Date.now() } = {}) {
  const bad = (m) => { throw new EventError(m, 400, 'invalid-webinar'); };
  const title = clean(input?.title, 120);
  if (title.length < 3) bad('Give the session a title.');
  const description = clean(input?.description, 1500);
  const startsMs = Date.parse(input?.startsAt);
  if (!Number.isFinite(startsMs)) bad('Choose the date and time.');
  if (startsMs < Date.UTC(2026, 0, 1) || startsMs > nowMs + 400 * 864e5) bad('Choose a date within the next year.');
  // Length: `durationMinutes`, or worked out from `endsAt` (what the console sends); 45 minutes if neither is given.
  const endsMs = Date.parse(input?.endsAt);
  const duration = input?.durationMinutes != null ? Number(input.durationMinutes)
    : Number.isFinite(endsMs) ? Math.round((endsMs - startsMs) / 60000) : 45;
  if (!Number.isInteger(duration) || duration < 10 || duration > MAX_DURATION_MIN) bad('The session length must be 10–240 minutes.');
  const timeZone = validTimeZone(input?.timeZone);
  if (!timeZone) bad('Choose a valid time zone.');
  const joinUrl = input?.joinUrl ? safeHttpsUrl(input.joinUrl) : null;
  if (input?.joinUrl && !joinUrl) bad('The join link must be an https link.');
  const recordingUrl = input?.recordingUrl ? safeHttpsUrl(input.recordingUrl) : null;
  if (input?.recordingUrl && !recordingUrl) bad('The recording link must be an https link.');
  let resources;
  try { resources = cleanResources(input?.resources, 10); } catch (e) { bad(e.message); }
  const id = typeof input?.id === 'string' && /^[a-z0-9]{8,24}$/.test(input.id) ? input.id : null;
  return {
    id, title, description, startsAt: new Date(startsMs).toISOString(), durationMinutes: duration, timeZone,
    joinUrl, recordingUrl, resources, cancelled: input?.cancelled === true,
  };
}

/** Pure: 'upcoming' | 'live' | 'past' at `nowMs`. */
export function webinarStatus(w, nowMs = Date.now()) {
  const start = Date.parse(w.startsAt);
  const end = start + (Number(w.durationMinutes) || 45) * 60000;
  if (nowMs >= end) return 'past';
  if (nowMs >= start - LIVE_GRACE_MS) return 'live';
  return 'upcoming';
}

const webinarView = (w, nowMs, includeJoin) => ({
  id: w.id,
  title: w.title,
  description: w.description || '',
  startsAt: w.startsAt,
  endsAt: new Date(Date.parse(w.startsAt) + (Number(w.durationMinutes) || 45) * 60000).toISOString(),
  durationMinutes: Number(w.durationMinutes) || 45,
  timeZone: w.timeZone,
  joinUrl: includeJoin && webinarStatus(w, nowMs) !== 'past' ? (w.joinUrl || null) : null,
  resources: includeJoin ? (Array.isArray(w.resources) ? w.resources : []) : [],
  recordingUrl: includeJoin ? (w.recordingUrl || null) : null,
  status: webinarStatus(w, nowMs),
});

/**
 * The coaching schedule as shown to a PARTICIPANT (`includeJoin`) or anyone (no links). Re-validates every stored
 * entry, so a malformed one is left out rather than shown.
 */
export function coachingView(coaching, { nowMs = Date.now(), includeJoin = false } = {}) {
  const valid = (Array.isArray(coaching?.webinars) ? coaching.webinars : [])
    .map((w) => { try { return { ...validateWebinar(w, { nowMs: Date.parse(w?.startsAt) || nowMs }), id: w.id }; } catch { return null; } })
    .filter((w) => w && w.id && !w.cancelled)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const views = valid.map((w) => webinarView(w, nowMs, includeJoin));
  const upcoming = views.filter((w) => w.status !== 'past');
  const past = views.filter((w) => w.status === 'past').reverse().slice(0, 12);
  let resources = [];
  try { resources = includeJoin ? cleanResources(coaching?.resources) : []; } catch { resources = []; }
  return { next: upcoming[0] || null, upcoming: upcoming.slice(0, 12), past, resources };
}

/** For the public landing page: the next session's title and time only. */
export function nextWebinarPublic(coaching, nowMs = Date.now()) {
  const n = coachingView(coaching, { nowMs, includeJoin: false }).next;
  return n ? { title: n.title, startsAt: n.startsAt, endsAt: n.endsAt, timeZone: n.timeZone, status: n.status } : null;
}

/** Admin: the full stored schedule (every link), newest last. */
export function coachingAdminView(coaching, nowMs = Date.now()) {
  const list = (Array.isArray(coaching?.webinars) ? coaching.webinars : [])
    .filter((w) => w && w.id)
    .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)))
    .map((w) => ({ ...w, status: Number.isFinite(Date.parse(w.startsAt)) ? webinarStatus(w, nowMs) : 'past' }));
  return { webinars: list, resources: Array.isArray(coaching?.resources) ? coaching.resources : [] };
}

/** Admin console: { action: 'upsert', webinar } | { action: 'delete', id } | { action: 'resources', resources }. */
export async function updateCoaching(db, { eventId, body, actorUid, nowMs = Date.now() }) {
  const def = eventDefinition(eventId);
  const ref = db.collection(COLL.events).doc(eventId);
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const config = effectiveConfig(def, snap.exists ? snap.data() : null);
    const webinars = [...config.coaching.webinars];
    let resources = [...config.coaching.resources];
    let detail;
    if (body?.action === 'upsert') {
      const w = validateWebinar(body.webinar, { nowMs });
      const i = w.id ? webinars.findIndex((x) => x.id === w.id) : -1;
      if (w.id && i < 0) throw new EventError('That session no longer exists.', 404, 'not-found');
      const record = { ...w, id: w.id || randomBytes(6).toString('hex'), updatedAtMs: nowMs, updatedBy: actorUid };
      if (i >= 0) webinars[i] = record; else {
        if (webinars.length >= MAX_WEBINARS) throw new EventError(`At most ${MAX_WEBINARS} sessions.`, 400, 'too-many');
        webinars.push(record);
      }
      detail = { id: record.id, title: record.title, startsAt: record.startsAt };
    } else if (body?.action === 'delete') {
      const i = webinars.findIndex((x) => x.id === body.id);
      if (i < 0) throw new EventError('That session no longer exists.', 404, 'not-found');
      detail = { id: body.id, title: webinars[i].title };
      webinars.splice(i, 1);
    } else if (body?.action === 'resources') {
      resources = cleanResources(body.resources);
      detail = { count: resources.length };
    } else {
      throw new EventError('Unknown action', 400, 'invalid');
    }
    tx.set(ref, { coaching: { webinars, resources }, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    auditEntry(db, { eventId, action: `coaching.${body.action}`, actorUid, actorRole: 'superAdmin', target: null, detail }, tx);
    return { webinars, resources };
  });
  return coachingAdminView(result, nowMs);
}
