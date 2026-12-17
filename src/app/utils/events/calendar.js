/**
 * "Add to calendar" for a Your Day coaching webinar, built entirely in the browser (no calendar integration, no account,
 * no API call): an iCalendar (.ics, RFC 5545) file and a Google Calendar template link. Pure functions.
 *
 * Times are always written in UTC ("…Z"), so every calendar shows the session at the right moment in the viewer's own
 * time zone. Only https links (the joining link, resources) are ever written into the file or the link.
 */

const DEFAULT_DURATION_MS = 60 * 60 * 1000;

const ms = (iso) => {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

/** An https URL, or null (never javascript:, data:, http:). */
export function httpsUrl(url) {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' && u.hostname ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The webinar's start and end in ms (end defaults to one hour after the start); null without a valid start. */
export function webinarWindow(webinar) {
  const start = ms(webinar?.startsAt);
  if (start == null) return null;
  const end = ms(webinar?.endsAt);
  return { start, end: end != null && end > start ? end : start + DEFAULT_DURATION_MS };
}

/** 2027-02-23T01:30:00.000Z -> 20270223T013000Z */
export function icsDate(msOrIso) {
  const t = typeof msOrIso === 'number' ? msOrIso : ms(msOrIso);
  if (t == null) return null;
  return new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** TEXT value escaping (RFC 5545 3.3.11): backslash, semicolon, comma and line breaks. */
export function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

const utf8Length = (s) => new TextEncoder().encode(s).length;

/**
 * Lines longer than 75 octets are folded: CRLF followed by one space (RFC 5545 3.1). Folding happens between
 * characters, never inside a multi-byte UTF-8 character.
 */
export function foldIcsLine(line) {
  const parts = [];
  let current = '';
  let limit = 75;
  for (const ch of String(line)) {
    if (utf8Length(current + ch) > limit) {
      parts.push(current);
      current = ch;
      limit = 74; // continuation lines start with a space, which counts towards their 75 octets
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** Plain-text details for a calendar entry: the description, the joining link and the resources. */
export function webinarDetails(webinar) {
  const lines = [];
  const description = String(webinar?.description || '').trim();
  if (description) lines.push(description);
  const join = httpsUrl(webinar?.joinUrl);
  if (join) lines.push('', `Join: ${join}`);
  const resources = (Array.isArray(webinar?.resources) ? webinar.resources : [])
    .map((r) => ({ title: String(r?.title || '').trim(), url: httpsUrl(r?.url) }))
    .filter((r) => r.url);
  if (resources.length) {
    lines.push('', 'Resources:');
    for (const r of resources) lines.push(`${r.title || 'Resource'}: ${r.url}`);
  }
  lines.push('', 'Harcourts Your Day 2027 coaching, presented by Premarket.');
  return lines.join('\n').trim();
}

const titleOf = (webinar) => String(webinar?.title || '').trim() || 'Your Day coaching webinar';

/**
 * The .ics file text (CRLF line endings) for one webinar, or null without a valid start time.
 * `nowMs` is the DTSTAMP (when the file was made).
 */
export function webinarIcs(webinar, { nowMs = Date.now() } = {}) {
  const w = webinarWindow(webinar);
  if (!w) return null;
  const id = String(webinar?.id || icsDate(w.start)).replace(/[^A-Za-z0-9_.-]/g, '-');
  const join = httpsUrl(webinar?.joinUrl);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Premarket//Your Day 2027 coaching//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:yourday-webinar-${id}@premarket.homes`,
    `DTSTAMP:${icsDate(nowMs)}`,
    `DTSTART:${icsDate(w.start)}`,
    `DTEND:${icsDate(w.end)}`,
    `SUMMARY:${escapeIcsText(titleOf(webinar))}`,
    `DESCRIPTION:${escapeIcsText(webinarDetails(webinar))}`,
    ...(join ? [`LOCATION:${escapeIcsText(join)}`, `URL:${join}`] : []),
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(titleOf(webinar))}`,
    'TRIGGER:-PT15M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

/** "your-day-coaching-2027-02-23.ics" (the UTC date of the start; the file name is only a label). */
export function icsFileName(webinar) {
  const w = webinarWindow(webinar);
  const day = w ? new Date(w.start).toISOString().slice(0, 10) : 'session';
  return `your-day-coaching-${day}.ics`;
}

/** A Google Calendar "add event" link (opens Google's own page pre-filled; nothing is sent anywhere by us). */
export function googleCalendarUrl(webinar) {
  const w = webinarWindow(webinar);
  if (!w) return null;
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: titleOf(webinar),
    dates: `${icsDate(w.start)}/${icsDate(w.end)}`,
    details: webinarDetails(webinar),
  });
  const join = httpsUrl(webinar?.joinUrl);
  if (join) q.set('location', join);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
