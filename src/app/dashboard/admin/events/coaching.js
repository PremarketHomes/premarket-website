/**
 * Your Day weekly coaching webinars (docs/yourday/submissions-contract.md, Webinar): the admin form state, validation
 * and the `{ action: 'upsert', webinar }` body. Pure and client-safe; the server validates again.
 */

import { TIME_ZONES, isKnownZone, utcToZoned, zonedTimeToUtc } from './timeZones';

export const DEFAULT_ZONE = 'Australia/Brisbane';
export const MAX_RESOURCES = 10;

/** A well-formed https:// link (no spaces or quotes; a real host). */
export function isHttpsUrl(value) {
  const s = String(value || '').trim();
  if (!/^https:\/\/[^\s"'<>]+$/i.test(s)) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && /\./.test(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}

export function webinarForm(w) {
  const tz = isKnownZone(w?.timeZone) ? w.timeZone : DEFAULT_ZONE;
  const wall = w?.startsAt ? utcToZoned(w.startsAt, tz) : { date: '', time: '' };
  const start = Date.parse(w?.startsAt || '');
  const end = Date.parse(w?.endsAt || '');
  const minutes = Number.isFinite(start) && Number.isFinite(end) && end > start ? Math.round((end - start) / 60000) : 45;
  return {
    id: w?.id || null,
    title: w?.title || '',
    description: w?.description || '',
    date: wall.date,
    time: wall.time,
    timeZone: tz,
    durationMinutes: String(minutes),
    joinUrl: w?.joinUrl || '',
    recordingUrl: w?.recordingUrl || '',
    resources: (w?.resources || []).map((r) => ({ title: r.title || '', url: r.url || '' })),
  };
}

export function validateResources(resources, prefix = 'resources') {
  const errors = {};
  if (resources.length > MAX_RESOURCES) errors[prefix] = `At most ${MAX_RESOURCES} resources.`;
  resources.forEach((r, i) => {
    const title = String(r.title || '').trim();
    const url = String(r.url || '').trim();
    if (!title && !url) return; // an empty row is dropped
    if (!title) errors[`${prefix}.${i}.title`] = 'Give the resource a title.';
    if (!isHttpsUrl(url)) errors[`${prefix}.${i}.url`] = 'Enter a full https:// link.';
  });
  return errors;
}

export function validateWebinar(form) {
  const errors = {};
  if (!String(form.title || '').trim()) errors.title = 'Enter a title.';
  else if (form.title.trim().length > 120) errors.title = 'Keep the title under 120 characters.';
  if (String(form.description || '').length > 2000) errors.description = 'Keep the description under 2,000 characters.';
  if (!isKnownZone(form.timeZone)) errors.timeZone = 'Choose a time zone.';
  if (!form.date || !form.time || !zonedTimeToUtc(form.date, form.time, form.timeZone)) errors.when = 'Enter the date and start time.';
  const mins = Number(form.durationMinutes);
  if (!Number.isInteger(mins) || mins < 15 || mins > 240) errors.durationMinutes = 'Between 15 and 240 minutes.';
  if (String(form.joinUrl || '').trim() && !isHttpsUrl(form.joinUrl)) errors.joinUrl = 'The joining link must be a full https:// link.';
  if (String(form.recordingUrl || '').trim() && !isHttpsUrl(form.recordingUrl)) errors.recordingUrl = 'The recording link must be a full https:// link.';
  Object.assign(errors, validateResources(form.resources || []));
  return errors;
}

export const cleanResources = (resources) => (resources || [])
  .map((r) => ({ title: String(r.title || '').trim(), url: String(r.url || '').trim() }))
  .filter((r) => r.title || r.url);

/** The `webinar` for `{ action: 'upsert', webinar }` (id only when editing; the server sets `status`). */
export function webinarPayload(form) {
  const start = zonedTimeToUtc(form.date, form.time, form.timeZone);
  const end = start ? new Date(start.getTime() + Number(form.durationMinutes) * 60000) : null;
  return {
    ...(form.id ? { id: form.id } : {}),
    title: form.title.trim(),
    description: String(form.description || '').trim(),
    startsAt: start ? start.toISOString() : null,
    endsAt: end ? end.toISOString() : null,
    timeZone: form.timeZone,
    joinUrl: String(form.joinUrl || '').trim() || null,
    resources: cleanResources(form.resources),
    recordingUrl: String(form.recordingUrl || '').trim() || null,
  };
}

export { TIME_ZONES };
