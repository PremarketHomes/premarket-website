import { describe, it, expect } from 'vitest';
import { scrubSentryEvent, scrubString } from '../../src/app/utils/sentryScrub';

// Your Day bearer secrets (presentation link token, its cookie, activation token) never reach Sentry; everything else
// is untouched.
const TOKEN = 'Ab3_dE-fGhIjKlMnOpQrStUvWxYz0123456789abcdEf';

describe('Sentry scrubbing', () => {
  it('redacts the presentation token in paths, the cookie and the activation token', () => {
    expect(scrubString(`https://premarket.homes/yourday/access/${TOKEN}`)).toBe('https://premarket.homes/yourday/access/[redacted]');
    expect(scrubString(`GET /yourday/access/${TOKEN}?x=1`)).toBe('GET /yourday/access/[redacted]?x=1');
    expect(scrubString(`a=1; yd_presentation=${TOKEN}; b=2`)).toBe('a=1; yd_presentation=[redacted]; b=2');
    expect(scrubString(`https://premarket.homes/yourday/activate?t=${TOKEN}`)).toBe('https://premarket.homes/yourday/activate?t=[redacted]');
    expect(scrubString(`/yourday/activate?ref=x&t=${TOKEN}#top`)).toBe('/yourday/activate?ref=x&t=[redacted]#top');
  });

  it('walks a whole event (request, headers, cookies object, transaction, breadcrumbs, spans)', () => {
    const event = {
      transaction: `GET /yourday/access/${TOKEN}`,
      request: { url: `https://premarket.homes/yourday/access/${TOKEN}`, headers: { cookie: `yd_presentation=${TOKEN}` }, cookies: { yd_presentation: TOKEN, other: 'keep' } },
      breadcrumbs: [{ category: 'navigation', data: { from: `/yourday/access/${TOKEN}`, to: '/yourday' } }],
      spans: [{ description: `GET /yourday/access/${TOKEN}` }],
      extra: { n: 1, ok: true, nothing: null },
    };
    const out = JSON.stringify(scrubSentryEvent(event));
    expect(out).not.toContain(TOKEN);
    expect(out).toContain('"other":"keep"');
    expect(out).toContain('"to":"/yourday"');
    expect(out).toContain('"n":1');
  });

  it('leaves everything else exactly as it was', () => {
    const e = { request: { url: 'https://premarket.homes/dashboard?tab=1', headers: { cookie: 'session=abc' } }, message: 'Error at /p/prop1234567890' };
    expect(scrubSentryEvent(structuredClone(e))).toEqual(e);
    expect(scrubSentryEvent(null)).toBeNull();
    expect(scrubString('/yourday')).toBe('/yourday');
  });
});
