import { describe, it, expect } from 'vitest';
import {
  icsDate, escapeIcsText, foldIcsLine, webinarIcs, webinarWindow, webinarDetails, icsFileName, googleCalendarUrl, httpsUrl,
} from '../../src/app/utils/events/calendar';

// "Add to calendar" for Your Day coaching webinars: the .ics file (RFC 5545: UTC times, TEXT escaping, 75-octet line
// folding, CRLF) and the Google Calendar template link. Built in the browser; nothing is sent anywhere.

const WEBINAR = {
  id: 'w_1',
  title: 'Kick-off: price opinions, CRM & you',
  description: 'Line one; with a semicolon, a comma\nand a second line. Back\\slash too.',
  startsAt: '2027-02-19T01:30:00.000Z', // 11:30 am Brisbane, 12:30 pm Sydney (AEDT), 2:30 pm Auckland (NZDT)
  endsAt: '2027-02-19T02:15:00.000Z',
  timeZone: 'Australia/Brisbane',
  joinUrl: 'https://example.com/join?room=a,b',
  resources: [{ title: 'Slides', url: 'https://example.com/slides' }, { title: 'Bad', url: 'javascript:alert(1)' }],
  recordingUrl: null,
  status: 'upcoming',
};
const NOW = Date.parse('2027-02-16T03:04:05.678Z');
const octets = (s) => new TextEncoder().encode(s).length;
const unfold = (ics) => ics.replace(/\r\n /g, '');
const lines = (ics) => unfold(ics).split('\r\n');

describe('UTC timestamps', () => {
  it('formats a moment as YYYYMMDDTHHMMSSZ in UTC', () => {
    expect(icsDate('2027-02-19T01:30:00.000Z')).toBe('20270219T013000Z');
    expect(icsDate(Date.parse('2027-07-20T02:30:00Z'))).toBe('20270720T023000Z');
    expect(icsDate('2027-02-19T12:30:00+11:00')).toBe('20270219T013000Z'); // an offset is converted to UTC
    expect(icsDate('nope')).toBeNull();
  });
  it('end defaults to one hour after the start; an end before the start is ignored', () => {
    const start = Date.parse(WEBINAR.startsAt);
    expect(webinarWindow({ startsAt: WEBINAR.startsAt })).toEqual({ start, end: start + 3600000 });
    expect(webinarWindow({ startsAt: WEBINAR.startsAt, endsAt: '2027-02-19T01:00:00Z' }).end).toBe(start + 3600000);
    expect(webinarWindow({ startsAt: 'x' })).toBeNull();
  });
});

describe('escaping and folding', () => {
  it('escapes backslash, semicolon, comma and newlines (in that order, no double escaping)', () => {
    expect(escapeIcsText('a,b;c\\d\ne\r\nf')).toBe('a\\,b\\;c\\\\d\\ne\\nf');
    expect(escapeIcsText(null)).toBe('');
  });
  it('folds lines over 75 octets with CRLF + space, and unfolds back to the original', () => {
    const long = `DESCRIPTION:${'x'.repeat(200)}`;
    const folded = foldIcsLine(long);
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(2);
    parts.forEach((p, i) => {
      expect(octets(p)).toBeLessThanOrEqual(75);
      if (i > 0) expect(p.startsWith(' ')).toBe(true);
    });
    expect(folded.replace(/\r\n /g, '')).toBe(long);
    expect(foldIcsLine('SHORT:line')).toBe('SHORT:line');
  });
  it('never splits a multi-byte character', () => {
    const long = `SUMMARY:${'é’'.repeat(60)}🙂🙂`;
    const folded = foldIcsLine(long);
    folded.split('\r\n').forEach((p) => expect(octets(p)).toBeLessThanOrEqual(75));
    expect(folded.replace(/\r\n /g, '')).toBe(long);
    expect(folded).not.toContain('�');
  });
});

describe('the .ics file', () => {
  const ics = webinarIcs(WEBINAR, { nowMs: NOW });

  it('is a CRLF iCalendar file with one event', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/); // no bare LF or CR
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics.match(/END:VEVENT/g)).toHaveLength(1);
  });

  it('every physical line is at most 75 octets', () => {
    ics.split('\r\n').forEach((l) => expect(octets(l)).toBeLessThanOrEqual(75));
  });

  it('times are UTC, with a DTSTAMP and a stable UID', () => {
    const l = lines(ics);
    expect(l).toContain('DTSTART:20270219T013000Z');
    expect(l).toContain('DTEND:20270219T021500Z');
    expect(l).toContain('DTSTAMP:20270216T030405Z');
    expect(l).toContain('UID:yourday-webinar-w_1@premarket.homes');
    expect(webinarIcs(WEBINAR, { nowMs: NOW + 5000 })).toContain('UID:yourday-webinar-w_1@premarket.homes');
    expect(ics).not.toMatch(/TZID/); // no floating or zoned times: calendars show it in the viewer's own zone
  });

  it('title and description are escaped; the joining link and https resources are included', () => {
    const l = lines(ics);
    expect(l).toContain('SUMMARY:Kick-off: price opinions\\, CRM & you');
    const desc = l.find((x) => x.startsWith('DESCRIPTION:Line one'));
    expect(desc).toContain('Line one\\; with a semicolon\\, a comma\\nand a second line. Back\\\\slash too.');
    expect(desc).toContain('Join: https://example.com/join?room=a\\,b');
    expect(desc).toContain('Slides: https://example.com/slides');
    expect(l).toContain('LOCATION:https://example.com/join?room=a\\,b');
    expect(l).toContain('URL:https://example.com/join?room=a,b');
    expect(ics).not.toMatch(/javascript/i);
  });

  it('a 15-minute reminder', () => {
    expect(lines(ics)).toEqual(expect.arrayContaining(['BEGIN:VALARM', 'TRIGGER:-PT15M', 'END:VALARM']));
  });

  it('a non-https joining link is left out entirely', () => {
    const out = webinarIcs({ ...WEBINAR, joinUrl: 'javascript:alert(1)' }, { nowMs: NOW });
    expect(out).not.toMatch(/javascript|LOCATION|^URL:/m);
    expect(webinarIcs({ ...WEBINAR, joinUrl: 'http://example.com/x' }, { nowMs: NOW })).not.toMatch(/LOCATION/);
  });

  it('no valid start: no file', () => {
    expect(webinarIcs({ ...WEBINAR, startsAt: null })).toBeNull();
  });

  it('file name from the UTC start date', () => {
    expect(icsFileName(WEBINAR)).toBe('your-day-coaching-2027-02-19.ics');
    expect(icsFileName({})).toBe('your-day-coaching-session.ics');
  });
});

describe('Google Calendar link', () => {
  it('is a calendar.google.com TEMPLATE link with UTC dates, details and location', () => {
    const u = new URL(googleCalendarUrl(WEBINAR));
    expect(u.origin).toBe('https://calendar.google.com');
    expect(u.pathname).toBe('/calendar/render');
    expect(u.searchParams.get('action')).toBe('TEMPLATE');
    expect(u.searchParams.get('text')).toBe(WEBINAR.title);
    expect(u.searchParams.get('dates')).toBe('20270219T013000Z/20270219T021500Z');
    expect(u.searchParams.get('location')).toBe('https://example.com/join?room=a,b');
    expect(u.searchParams.get('details')).toBe(webinarDetails(WEBINAR));
    expect(u.searchParams.get('details')).toContain('Join: https://example.com/join?room=a,b');
  });
  it('without a joining link there is no location; without a start there is no link', () => {
    const u = new URL(googleCalendarUrl({ ...WEBINAR, joinUrl: null }));
    expect(u.searchParams.has('location')).toBe(false);
    expect(googleCalendarUrl({ title: 'x' })).toBeNull();
  });
  it('only https URLs are ever used', () => {
    expect(httpsUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(httpsUrl('http://example.com/a')).toBeNull();
    expect(httpsUrl('javascript:alert(1)')).toBeNull();
    expect(httpsUrl('data:text/html,x')).toBeNull();
    expect(httpsUrl(42)).toBeNull();
  });
});
