/**
 * Time-zone helpers for the event console (webinars and auction times). Pure, no dependencies: Intl does the zone maths,
 * so daylight saving (Sydney, Melbourne, Adelaide, Hobart, Auckland) is always right for the date in question.
 */

/** Zones offered when Premarket schedules a webinar or confirms an auction time. */
export const TIME_ZONES = [
  { id: 'Australia/Brisbane', label: 'Brisbane (AEST, no daylight saving)' },
  { id: 'Australia/Sydney', label: 'Sydney / Canberra (AEST/AEDT)' },
  { id: 'Australia/Melbourne', label: 'Melbourne (AEST/AEDT)' },
  { id: 'Australia/Hobart', label: 'Hobart (AEST/AEDT)' },
  { id: 'Australia/Adelaide', label: 'Adelaide (ACST/ACDT)' },
  { id: 'Australia/Darwin', label: 'Darwin (ACST)' },
  { id: 'Australia/Perth', label: 'Perth (AWST)' },
  { id: 'Pacific/Auckland', label: 'New Zealand (NZST/NZDT)' },
];
export const isKnownZone = (tz) => TIME_ZONES.some((z) => z.id === tz);

/** Where agents see a webinar time in the console preview. */
export const PREVIEW_ZONES = [
  { id: 'Australia/Sydney', who: 'Australian agent (Sydney, Melbourne, Canberra, Hobart)' },
  { id: 'Australia/Brisbane', who: 'Australian agent (Queensland)' },
  { id: 'Pacific/Auckland', who: 'New Zealand agent' },
];

/** The zone an auction is most likely held in, from the property's country and state (a default only: editable). */
export function zoneForAddress(country, state) {
  if (country === 'NZ') return 'Pacific/Auckland';
  const s = String(state || '').toUpperCase();
  return {
    QLD: 'Australia/Brisbane', NSW: 'Australia/Sydney', ACT: 'Australia/Sydney', VIC: 'Australia/Melbourne',
    TAS: 'Australia/Hobart', SA: 'Australia/Adelaide', NT: 'Australia/Darwin', WA: 'Australia/Perth',
  }[s] || 'Australia/Sydney';
}

function zoneParts(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour') % 24, mi: get('minute'), s: get('second') };
}

/** Offset (ms) of `timeZone` from UTC at instant `ms`. */
export function zoneOffsetMs(ms, timeZone) {
  const p = zoneParts(ms, timeZone);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - (Math.floor(ms / 1000) * 1000);
}

/**
 * A wall-clock date ('YYYY-MM-DD') and time ('HH:MM') in `timeZone` → the UTC instant (Date), or null if invalid.
 * Two passes, so a time near a daylight-saving change resolves to the offset in force at that time.
 */
export function zonedTimeToUtc(date, time, timeZone) {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  const tm = /^(\d{2}):(\d{2})$/.exec(String(time || ''));
  if (!dm || !tm || !timeZone) return null;
  const guess = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]));
  if (Number.isNaN(guess)) return null;
  try {
    let t = guess - zoneOffsetMs(guess, timeZone);
    const second = guess - zoneOffsetMs(t, timeZone);
    if (second !== t) t = second;
    return new Date(t);
  } catch {
    return null;
  }
}

/** An ISO instant → { date: 'YYYY-MM-DD', time: 'HH:MM' } on the wall clock of `timeZone` (empty strings if invalid). */
export function utcToZoned(iso, timeZone) {
  const ms = Date.parse(iso || '');
  if (Number.isNaN(ms) || !timeZone) return { date: '', time: '' };
  const p = zoneParts(ms, timeZone);
  const pad = (n) => String(n).padStart(2, '0');
  return { date: `${p.y}-${pad(p.mo)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.mi)}` };
}

/** "Wed, 10 Feb 2027, 10:00 am AEDT": how an agent in `timeZone` sees the instant. */
export function formatInZone(iso, timeZone) {
  const ms = Date.parse(iso || '');
  if (Number.isNaN(ms)) return '–';
  return new Intl.DateTimeFormat(timeZone === 'Pacific/Auckland' ? 'en-NZ' : 'en-AU', {
    timeZone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(ms));
}
