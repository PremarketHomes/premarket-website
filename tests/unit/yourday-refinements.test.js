/**
 * Your Day staging refinements (December 2026): A$199 pricing, the "Leading Your Day Agents" leaderboard model, the
 * roster import parser, the branded auth journey's redirect rules, link origins and the account emails.
 * Pure functions only; the Firestore-backed flows (roster import, activation, recovery, billing exclusion) are covered
 * in tests/e2e/yourday-event.test.js against the emulators.
 */
import { describe, it, expect } from 'vitest';
import { YOURDAY, EVENTS } from '../../src/app/utils/events/yourday';
import {
  safeYourDayReturnTo, yourDaySignInUrl, afterSignInDestination, signOutDestination, isYourDayPath, maskEmail,
  validateNewPassword, SIGN_IN_PATH, WORKSPACE_PATH, LANDING_PATH,
} from '../../src/app/yourday/_lib/auth';
import { parseRoster, validateRosterRow, rosterCountry, splitCsv, SAMPLE_ROSTER_CSV, MAX_ROSTER_ROWS } from '../../src/app/utils/events/roster';
import { namedInReporting, safeAvatarUrl, LEADERBOARD_SIZE } from '../../src/app/api/services/events/eventLeadership';
import { participantLimit, effectiveConfig, EVENT_EMAIL_TYPES, PARTICIPANT_STATUSES } from '../../src/app/api/services/events/eventStore';
import { publicOrigin } from '../../src/app/api/services/events/eventOrigin';
import { renderActivationInvitation, renderPasswordRecovery } from '../../src/app/api/services/events/eventAccountEmails';
import { renderEventEmail } from '../../src/app/api/services/events/eventEmails';
import { PLACEHOLDER_AVATAR_URL } from '../../src/app/utils/avatar';

/* ───────────── pricing ───────────── */

describe('A$199 standard campaign value (Your Day only)', () => {
  it('100 × A$199 = A$19,900; $0 payable; the runtime config can never change the value', () => {
    expect(YOURDAY.sponsorship).toMatchObject({ cap: 100, valueAmount: 199, valueCurrency: 'AUD', payableAmount: 0 });
    expect(YOURDAY.sponsorship.cap * YOURDAY.sponsorship.valueAmount).toBe(19900);
    // A stored event document can't override the value (it always comes from the definition).
    const cfg = effectiveConfig(EVENTS['yourday-2027'], { sponsorship: { valueAmount: 200, payableAmount: 50 } });
    expect(cfg.sponsorship.valueAmount).toBe(199);
  });
});

/* ───────────── leaderboard ───────────── */

describe('Leading Your Day Agents: who may be named', () => {
  const versions = YOURDAY.namedReportingTermsVersions;

  it('the current terms include leadership reporting; earlier explicit opt-ins are still honoured', () => {
    expect(versions).toEqual(['yourday-2027-draft-2', 'yourday-2027-draft-3']);
    expect(versions).toContain(YOURDAY.termsVersion);
    expect(namedInReporting({ termsVersion: 'yourday-2027-draft-2' }, versions)).toBe(true);
    expect(namedInReporting({ termsVersion: 'yourday-2027-draft-3' }, versions)).toBe(true);
    expect(namedInReporting({ termsVersion: 'yourday-2027-draft-1', leadershipNameConsent: true }, versions)).toBe(true);
    // An earlier participant who didn't opt in is never named: their recorded choice is not overridden.
    expect(namedInReporting({ termsVersion: 'yourday-2027-draft-1', leadershipNameConsent: false }, versions)).toBe(false);
    expect(namedInReporting({ termsVersion: 'yourday-2027-draft-1' }, versions)).toBe(false);
    expect(namedInReporting({}, versions)).toBe(false);
    expect(namedInReporting(null, versions)).toBe(false);
    expect(LEADERBOARD_SIZE).toBe(10);
  });

  it('profile photos: https or a small inline image only; never the placeholder, javascript: or SVG', () => {
    expect(safeAvatarUrl('https://cdn.example/a.jpg')).toBe('https://cdn.example/a.jpg');
    expect(safeAvatarUrl('http://cdn.example/a.jpg')).toBeNull();
    expect(safeAvatarUrl('javascript:alert(1)')).toBeNull();
    expect(safeAvatarUrl('https://cdn.example/a.jpg" onerror="x')).toBeNull();
    expect(safeAvatarUrl('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(safeAvatarUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(safeAvatarUrl(`data:image/jpeg;base64,${'A'.repeat(130000)}`)).toBeNull();
    expect(safeAvatarUrl(PLACEHOLDER_AVATAR_URL, { placeholder: PLACEHOLDER_AVATAR_URL })).toBeNull();
    expect(safeAvatarUrl(null)).toBeNull();
  });
});

/* ───────────── roster ───────────── */

describe('Harcourts roster import (parsing)', () => {
  it('the synthetic sample parses cleanly: three agents, two countries, undeliverable .invalid addresses', () => {
    const { rows, fileError } = parseRoster(SAMPLE_ROSTER_CSV);
    expect(fileError).toBeNull();
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => Object.keys(r.errors).length === 0)).toBe(true);
    expect(rows.map((r) => r.value.country)).toEqual(['AU', 'AU', 'NZ']);
    expect(rows.every((r) => r.value.email.endsWith('@yourday-demo.invalid'))).toBe(true);
    expect(rows[0].line).toBe(2);
  });

  it('headers are matched loosely and in any order; quoted commas survive', () => {
    const csv = 'Email,Surname,Given name,Branch,Country,Location\n"lee@example.com",Lee,"Sam","Harcourts Example, North",New Zealand,Auckland';
    const { rows } = parseRoster(csv);
    expect(rows[0].value).toMatchObject({ email: 'lee@example.com', firstName: 'Sam', lastName: 'Lee', officeName: 'Harcourts Example, North', country: 'NZ', officeCity: 'Auckland' });
    expect(splitCsv('a,"b ""c"""\r\n\r\nd,e')).toEqual([['a', 'b "c"'], ['d', 'e']]);
  });

  it('reports problems row by row (never throws) and flags repeated emails', () => {
    const csv = [
      'First name,Last name,Email,Office,Country,Entitlement,Mobile',
      'Sam,Lee,sam@example.com,Harcourts One,AU,,',
      'Sam,Again,SAM@example.com,Harcourts One,AU,,',
      ',NoFirst,bad-email,X,US,101,12',
    ].join('\n');
    const { rows } = parseRoster(csv);
    expect(rows[0].errors).toEqual({});
    expect(rows[1].errors.email).toMatch(/earlier in the file/);
    expect(Object.keys(rows[2].errors).sort()).toEqual(['country', 'email', 'entitlement', 'firstName', 'mobile', 'officeName']);
  });

  it('missing columns, empty files and oversized files are refused with a reason', () => {
    expect(parseRoster('').fileError).toMatch(/header row/);
    expect(parseRoster('Name,Email\nSam,sam@example.com').fileError).toMatch(/First name, Last name, Email, Office, Country/);
    const big = ['First name,Last name,Email,Office,Country', ...Array.from({ length: MAX_ROSTER_ROWS + 1 }, (_, i) => `A,B,a${i}@example.com,Office,AU`)].join('\n');
    expect(parseRoster(big).fileError).toMatch(/at most 500/);
  });

  it('cleans text: no markup or control characters reach a stored name', () => {
    const { value } = validateRosterRow({ firstName: '<script>Sam</script>', lastName: 'Lee\u0007', email: ' Sam@Example.COM ', officeName: 'Harcourts {One}', country: 'aotearoa', entitlement: '2' });
    expect(value.firstName).not.toMatch(/[<>]/);
    expect(value.lastName).toBe('Lee');
    expect(value.email).toBe('sam@example.com');
    expect(value.officeName).not.toMatch(/[{}]/);
    expect(value.country).toBe('NZ');
    expect(value.entitlement).toBe(2);
    expect(rosterCountry('Australia')).toBe('AU');
    expect(rosterCountry('UK')).toBeNull();
  });

  it('no per-agent limit by default; a roster place limit (1–100) or an event limit applies only when an admin sets one', () => {
    const none = { sponsorship: { perAgentLimit: null } };
    expect(participantLimit({}, none)).toBeNull();
    expect(participantLimit(null, none)).toBeNull();
    expect(participantLimit({ entitlement: 3 }, none)).toBe(3);
    expect(participantLimit({ entitlement: 100 }, none)).toBe(100);
    expect(participantLimit({ entitlement: 101 }, none)).toBeNull(); // out of range: ignored, never more
    const config = { sponsorship: { perAgentLimit: 2 } };
    expect(participantLimit({ entitlement: 3 }, config)).toBe(3);
    expect(participantLimit({ entitlement: 0 }, config)).toBe(2);
    expect(participantLimit({}, config)).toBe(2);
    expect(participantLimit(null, config)).toBe(2);
  });

  it('invited is a participant status, and the activation invitation an event email type', () => {
    expect(PARTICIPANT_STATUSES).toContain('invited');
    expect(EVENT_EMAIL_TYPES[0]).toBe('activationInvitation');
  });
});

/* ───────────── branded auth journey ───────────── */

describe('Your Day return destinations (no open redirects)', () => {
  it.each([
    ['/dashboard/yourday', '/dashboard/yourday'],
    ['/dashboard/yourday/leadership?country=AU', '/dashboard/yourday/leadership?country=AU'],
    ['/yourday', '/yourday'],
    ['/yourday/terms', '/yourday/terms'],
  ])('allows %s', (raw, out) => expect(safeYourDayReturnTo(raw)).toBe(out));

  it.each([
    'https://evil.example/dashboard/yourday',
    '//evil.example/yourday',
    '/\\evil.example',
    '/%2F%2Fevil.example',
    '/yourday/%2e%2e/%2fdashboard',
    '/dashboard/yourday/../admin',
    '/dashboard',
    '/dashboard/admin/events',
    '/yourdayevil',
    '/yourday/sign-in',
    '/yourday/activate?t=abc',
    '/yourday/reset-password',
    'javascript:alert(1)',
    '/yourday\u0000',
    `/yourday/${'a'.repeat(600)}`,
    '',
    null,
  ])('refuses %s', (raw) => expect(safeYourDayReturnTo(raw)).toBeNull());

  it('sign-in links, landing after sign-in, and sign-out destinations', () => {
    expect(yourDaySignInUrl('/dashboard/yourday/leadership')).toBe(`${SIGN_IN_PATH}?returnTo=%2Fdashboard%2Fyourday%2Fleadership`);
    expect(yourDaySignInUrl(WORKSPACE_PATH)).toBe(SIGN_IN_PATH);
    expect(yourDaySignInUrl('https://evil.example')).toBe(SIGN_IN_PATH);
    expect(afterSignInDestination('//evil.example')).toBe(WORKSPACE_PATH);
    expect(afterSignInDestination('/dashboard/yourday/leadership')).toBe('/dashboard/yourday/leadership');
    // Sign-out from Your Day lands on the Your Day landing page; anywhere else keeps the standard behaviour.
    expect(signOutDestination('/dashboard/yourday')).toBe(LANDING_PATH);
    expect(signOutDestination('/dashboard/yourday/leadership')).toBe(LANDING_PATH);
    expect(signOutDestination('/dashboard')).toBeNull();
    expect(signOutDestination('/dashboard/settings')).toBeNull();
    expect(isYourDayPath('/yourdayx')).toBe(false);
  });

  it('masks emails and checks new passwords', () => {
    expect(maskEmail('lee.agent@harcourts.example')).toBe('l••••••@harcourts.example');
    expect(maskEmail('a@b.co')).toBe('a••@b.co');
    expect(maskEmail('nope')).toBe('');
    expect(validateNewPassword('short', 'short')).toHaveProperty('password');
    expect(validateNewPassword('long-enough-1', 'different')).toHaveProperty('confirm');
    expect(validateNewPassword('long-enough-1', 'long-enough-1')).toEqual({});
  });
});

describe('link origins never come from the request', () => {
  const STAGING = { PREMARKET_STAGING: '1', FIREBASE_PROJECT_ID: 'premarket-ows-staging-dbf1' };
  it('production always links to premarket.homes', () => {
    expect(publicOrigin({})).toBe('https://premarket.homes');
    expect(publicOrigin({ VERCEL_PROJECT_PRODUCTION_URL: 'evil.vercel.app' })).toBe('https://premarket.homes');
  });
  it('isolated staging links to its own vercel.app alias, or localhost for local runs; nothing else', () => {
    expect(publicOrigin({ ...STAGING, VERCEL_PROJECT_PRODUCTION_URL: 'premarket-yourday-staging.vercel.app' })).toBe('https://premarket-yourday-staging.vercel.app');
    expect(publicOrigin({ ...STAGING, VERCEL_PROJECT_PRODUCTION_URL: 'evil.example' })).toBe('https://premarket.homes');
    expect(publicOrigin({ ...STAGING, YOURDAY_PUBLIC_ORIGIN: 'http://localhost:3410' })).toBe('http://localhost:3410');
    expect(publicOrigin({ ...STAGING, YOURDAY_PUBLIC_ORIGIN: 'https://evil.example' })).toBe('https://premarket.homes');
    // A staging flag pointed at the live backend is not isolated staging.
    expect(publicOrigin({ PREMARKET_STAGING: '1', VERCEL_PROJECT_PRODUCTION_URL: 'x.vercel.app' })).toBe('https://premarket.homes');
  });
});

/* ───────────── account emails ───────────── */

describe('Your Day account emails (central branded layout)', () => {
  const url = 'https://premarket-yourday-staging.vercel.app/yourday/activate?t=tok123';

  it('activation invitation: prepared workspace, A$199 value, $0, the personal link, the concept notice, no unsubscribe', () => {
    const { subject, html, text } = renderActivationInvitation({ firstName: 'Ava <b>', email: 'ava@example.com', officeName: 'Harcourts Demo Brisbane', country: 'AU', url, expiresAtMs: Date.UTC(2027, 1, 15), existingAccount: false });
    expect(subject).toBe('Your Your Day workspace is ready');
    expect(html).toContain('A$199 value, $0 to pay');
    expect(html).toContain(url);
    expect(html).toContain('Set your password');
    expect(html).not.toContain('Ava <b>');
    expect(html).toContain(YOURDAY.conceptNotice);
    expect(html).toMatch(/Powered by/i);
    expect(html.toLowerCase()).not.toContain('unsubscribe');
    expect(text).toContain(url);
  });

  it('activation invitation for an existing agent: sign in with the existing password (never a reset)', () => {
    const { html } = renderActivationInvitation({ firstName: 'Sam', email: 's@example.com', officeName: 'X', country: 'NZ', url, expiresAtMs: Date.now(), existingAccount: true });
    expect(html).toContain('existing Premarket password');
    expect(html).not.toContain('Set your password');
  });

  it('password recovery: the link, one hour, no prices', () => {
    const { subject, html } = renderPasswordRecovery({ firstName: 'Sam', email: 's@example.com', url: 'https://x.vercel.app/yourday/reset-password?oobCode=abc' });
    expect(subject).toBe('Reset your Your Day password');
    expect(html).toContain('/yourday/reset-password?oobCode=abc');
    expect(html).toMatch(/expires in an hour/);
    expect(html).not.toMatch(/\$\d/);
  });

  it('every event email type renders (the console preview), including the activation invitation', () => {
    for (const type of EVENT_EMAIL_TYPES) {
      const r = renderEventEmail(type, { firstName: 'Sam', email: 's@example.com', country: 'AU', expiresAtMs: Date.now() + 3600e3, address: '1 Example St' });
      expect(r.subject.length).toBeGreaterThan(5);
      expect(r.html).toContain(YOURDAY.conceptNotice);
    }
    expect(renderEventEmail('applicationApproved', { firstName: 'Sam', email: 's@example.com' }).html).toContain('A$199 value');
    expect(() => renderEventEmail('nope', {})).toThrow(/Unknown event email type/);
  });
});
