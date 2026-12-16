// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';

/* ───────────── mocks (Firebase, auth context, Next primitives) ───────────── */

const createUser = vi.fn();
const signIn = vi.fn();
vi.mock('firebase/auth', () => ({
  createUserWithEmailAndPassword: (...a) => createUser(...a),
  signInWithEmailAndPassword: (...a) => signIn(...a),
  signOut: vi.fn(),
}));
const setDocMock = vi.fn();
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  setDoc: (...a) => setDocMock(...a),
  Timestamp: { now: () => 'TS' },
}));
vi.mock('../../src/app/firebase/clientApp', () => ({ auth: { name: 'auth' }, db: { name: 'db' } }));
let authState;
vi.mock('../../src/app/context/AuthContext', () => ({ useAuth: () => authState }));
const authFetch = vi.fn();
vi.mock('../../src/app/utils/authFetch', () => ({ authFetch: (...a) => authFetch(...a) }));
vi.mock('next/image', () => ({ default: ({ alt }) => React.createElement('img', { alt }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }) => React.createElement('a', { href, ...r }, children) }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: 'localhost:3410' }) }));

import { YOURDAY } from '../../src/app/utils/events/yourday';
import {
  sponsorshipView, centralMessage, placesLabel, formatEventDate, keyDatesView, TBC, normaliseMobile, splitStoredPhone,
  validateAccount, validateApplication, buildApplyBody, buildNewUserDoc, JOIN_USER_FIELDS, registrationView, statusCopy,
  ineligibleCopy, ME_URL, APPLY_URL, PUBLIC_EVENT_URL, headlineTotal, headlineText, LEADERSHIP_REPORTING_SUMMARY,
} from '../../src/app/yourday/_lib/landing';
import { yourDayMetadata, DISABLED_METADATA, YOURDAY_ROBOTS, requestOrigin } from '../../src/app/yourday/_lib/meta';

// Relative to the repo root (vitest runs there); import.meta.url isn't a file URL under jsdom.
const read = (p) => readFileSync(p, 'utf-8');
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  createUser.mockReset();
  signIn.mockReset();
  setDocMock.mockReset().mockResolvedValue(undefined);
  authFetch.mockReset();
  authState = { user: null, userData: null, loading: false, refreshUserData: vi.fn(async () => true) };
  global.fetch = vi.fn(async () => res(404, {}));
  delete process.env.EVENTS_ENABLED;
});
afterEach(cleanup);

/* ───────────── pure helpers ───────────── */

describe('Your Day figures come from the event definition', () => {
  it('A$199 standard value: 100 × A$199 = A$19,900 exactly, headlined as approximately A$20,000; $0 payable; both countries', () => {
    expect(YOURDAY.sponsorship.valueAmount).toBe(199);
    const v = sponsorshipView(YOURDAY);
    expect(v).toMatchObject({ cap: 100, value: 'A$199', total: 'A$19,900', payable: '$0', perAgentLimit: 1 });
    expect(v.calculation).toBe('100 × A$199 = A$19,900');
    expect(v.product).toBe('100 × A$199');
    expect(v.headline).toEqual({ amount: 'A$20,000', approximate: true });
    expect(headlineText(v)).toBe('Approximately A$20,000');
    expect(v.countries).toEqual(['Australia', 'New Zealand']);
    const m = centralMessage(v);
    expect(m.lines).toEqual(['Approximately A$20,000 in campaign sponsorship.', '100 properties.', 'Australia and New Zealand.']);
    expect(m.exact).toBe('A$19,900');
  });

  it('the headline rounds only large totals, to the nearest thousand, and says so', () => {
    expect(headlineTotal(19900)).toEqual({ amount: 20000, approximate: true });
    expect(headlineTotal(20000)).toEqual({ amount: 20000, approximate: false });
    expect(headlineTotal(9950)).toEqual({ amount: 9950, approximate: false });
    expect(headlineTotal(19400)).toEqual({ amount: 19000, approximate: true });
  });

  it('a live event overrides the figures; junk values are ignored', () => {
    const v = sponsorshipView(YOURDAY, { sponsorship: { cap: 50, valueAmount: 200 } });
    expect(v.total).toBe('A$10,000');
    expect(headlineText(v)).toBe('A$10,000');
    expect(sponsorshipView(YOURDAY, { sponsorship: { cap: 'lots', valueAmount: null } }).total).toBe('A$19,900');
  });

  it('places: a live count only when the server sent a real number', () => {
    expect(placesLabel(null)).toEqual({ live: false, text: 'Limited to 100 sponsored campaigns' });
    expect(placesLabel({ placesRemaining: undefined })).toEqual({ live: false, text: 'Limited to 100 sponsored campaigns' });
    expect(placesLabel({ placesRemaining: 63 }).text).toBe('63 of 100 sponsored places remaining');
    expect(placesLabel({ placesRemaining: 0 }).text).toBe('All 100 sponsored places are currently allocated');
    expect(placesLabel({ placesRemaining: -1 }).live).toBe(false);
  });
});

describe('key dates: placeholders are never shown as confirmed', () => {
  it('formatEventDate', () => {
    expect(formatEventDate('2027-03-20', { placeholder: true })).toBe(TBC);
    expect(formatEventDate('2027-03-20', { placeholder: false })).toMatch(/20 March 2027/);
    expect(formatEventDate(undefined, { placeholder: false })).toBe(TBC);
    expect(formatEventDate('20/03/2027', { placeholder: false })).toBe(TBC);
    expect(formatEventDate('2027-02-30x', { placeholder: false })).toBe(TBC);
  });

  it('the definition (placeholder) shows every milestone as "To be confirmed", in one shared column', () => {
    expect(YOURDAY.dates.placeholder).toBe(true);
    const d = keyDatesView(YOURDAY);
    expect(d.placeholder).toBe(true);
    expect(d.columns.map((c) => c.label)).toEqual(['Australia and New Zealand']);
    expect(d.rows.map((r) => r.label)).toEqual(['Registration opens', 'Sponsored campaigns open', 'Your Day', 'Sponsorship window closes']);
    expect(d.rows.flatMap((r) => r.values)).toEqual([TBC, TBC, TBC, TBC]);
  });

  it('confirmed live dates show per country when they differ; a missing date stays "To be confirmed"', () => {
    const live = { datesPlaceholder: false, dates: { AU: { yourDay: '2027-03-20' }, NZ: { yourDay: '2027-03-27', closes: null } } };
    const d = keyDatesView(YOURDAY, live);
    expect(d.columns.map((c) => c.label)).toEqual(['Australia', 'New Zealand']);
    const yourDay = d.rows.find((r) => r.key === 'yourDay');
    expect(yourDay.values[0]).toMatch(/20 March 2027/);
    expect(yourDay.values[1]).toMatch(/27 March 2027/);
  });

  it('a live event still flagged as placeholder wins over any dates it carries', () => {
    const d = keyDatesView(YOURDAY, { datesPlaceholder: true, dates: { AU: { yourDay: '2027-03-20' }, NZ: {} } });
    expect(d.rows.flatMap((r) => r.values).every((v) => v === TBC)).toBe(true);
  });
});

describe('mobile numbers', () => {
  it('normalises to the shape /join stores', () => {
    expect(normaliseMobile('+61', '0412 345 678')).toEqual({ digits: '412345678', valid: true, full: '+61412345678' });
    expect(normaliseMobile('+61', '412345678').full).toBe('+61412345678');
    expect(normaliseMobile('+61', '61 412 345 678').full).toBe('+61412345678');
    expect(normaliseMobile('+64', '021 234 5678')).toMatchObject({ valid: true, full: '+64212345678' });
    expect(normaliseMobile('+61', '123').valid).toBe(false);
    expect(normaliseMobile('+61', '0298765432').valid).toBe(false); // AU landline
  });

  it('splits a stored number for prefill', () => {
    expect(splitStoredPhone('+64212345678')).toEqual({ dialCode: '+64', local: '212 345 678' });
    expect(splitStoredPhone('+61412345678')).toEqual({ dialCode: '+61', local: '412 345 678' });
    expect(splitStoredPhone('+1555000')).toEqual({ dialCode: '+61', local: '' });
    expect(splitStoredPhone(undefined)).toEqual({ dialCode: '+61', local: '' });
  });
});

describe('new account: exactly the users fields /join writes for an individual agent', () => {
  const joinIndividualKeys = () => {
    const src = read('src/app/join/page.js');
    const start = src.indexOf('// Create Firestore user document');
    const block = src.slice(src.indexOf('{', src.indexOf('setDoc(', start)), src.indexOf('});', start));
    const keys = [...block.matchAll(/^( +)(\w+):/gm)];
    const top = Math.min(...keys.map((m) => m[1].length));
    return keys.filter((m) => m[1].length === top).map((m) => m[2]);
  };

  it('JOIN_USER_FIELDS matches join/page.js', () => {
    expect([...JOIN_USER_FIELDS].sort()).toEqual(joinIndividualKeys().sort());
  });

  it('buildNewUserDoc writes those keys only, none of them server-only', () => {
    const d = buildNewUserDoc({ firstName: ' Sam ', lastName: 'Lee', email: 'Sam@Example.com ', dialCode: '+64', mobile: '021 234 5678' }, () => 'TS');
    expect(Object.keys(d).sort()).toEqual([...JOIN_USER_FIELDS].sort());
    expect(d).toMatchObject({ email: 'sam@example.com', firstName: 'Sam', phone: '+64212345678', companyName: '', roles: ['agent'], tags: ['new'], created: 'TS' });
    const rules = read('firestore.rules');
    const forbidden = rules.slice(rules.indexOf('allow create: if isUser(userId)')).match(/hasAny\(\[([^\]]+)\]/)[1].match(/'(\w+)'/g).map((s) => s.slice(1, -1));
    expect(forbidden).toContain('superAdmin');
    expect(Object.keys(d).filter((k) => forbidden.includes(k))).toEqual([]);
  });

  it('validates the account form', () => {
    expect(Object.keys(validateAccount({ dialCode: '+61' })).sort()).toEqual(['email', 'firstName', 'lastName', 'mobile', 'password']);
    expect(validateAccount({ firstName: 'A', lastName: 'B', email: 'a@b.co', dialCode: '+61', mobile: '0412345678', password: '12345678' })).toEqual({});
  });
});

describe('application', () => {
  const good = { country: 'NZ', officeName: ' Harcourts Example ', officeCity: 'Christchurch', dialCode: '+64', mobile: '021 234 5678', acceptTerms: true };

  it('requires terms; there is no separate leaderboard opt-in (it is part of the disclosed terms)', () => {
    expect(validateApplication(good)).toEqual({});
    expect(validateApplication({ ...good, acceptTerms: false })).toHaveProperty('acceptTerms');
    expect(validateApplication({ ...good, country: 'US' })).toHaveProperty('country');
    expect(buildApplyBody({ ...good, leadershipNameConsent: true })).not.toHaveProperty('leadershipNameConsent');
    expect(YOURDAY.termsVersion).toBe('yourday-2027-draft-2');
    expect(YOURDAY.namedReportingTermsVersions).toContain(YOURDAY.termsVersion);
    expect(LEADERSHIP_REPORTING_SUMMARY).toMatch(/Leading Your Day Agents/);
    expect(LEADERSHIP_REPORTING_SUMMARY).toMatch(/never shown/);
  });

  it('the POST /apply body has exactly the contract keys', () => {
    expect(buildApplyBody(good)).toEqual({
      country: 'NZ', officeName: 'Harcourts Example', officeCity: 'Christchurch', mobile: '+64212345678',
      acceptTerms: true, termsVersion: YOURDAY.termsVersion,
    });
  });

  it('status views', () => {
    expect(registrationView({ participant: { status: 'approved' } })).toEqual({ kind: 'status', status: 'approved' });
    expect(registrationView({ participant: null, eligibility: { canApply: false, reason: 'event-closed' } })).toEqual({ kind: 'ineligible', reason: 'event-closed' });
    expect(registrationView({ participant: null, eligibility: { canApply: true } })).toEqual({ kind: 'apply' });
    expect(statusCopy('approved').cta.href).toBe('/dashboard/yourday');
    expect(statusCopy('something-new').title).toBeTruthy();
    expect(ineligibleCopy('nope')).toMatch(/contact the Premarket team/);
  });
});

describe('metadata and the EVENTS_ENABLED gate', () => {
  it('noindex everywhere; nothing about the event when disabled', () => {
    const m = yourDayMetadata({ origin: 'https://staging.example' });
    expect(m.robots).toBe(YOURDAY_ROBOTS);
    expect(m.robots).toMatchObject({ index: false, follow: false });
    expect(m.alternates).toBeUndefined();
    expect(m.openGraph.images[0].url).toBe('https://staging.example/yourday/og-image');
    expect(m.title.absolute).toContain('Approximately A$20,000 in campaign sponsorship');
    expect(m.title.absolute).toContain('100 × A$199 = A$19,900');
    expect(DISABLED_METADATA).toEqual({ robots: YOURDAY_ROBOTS });
  });

  it('requestOrigin', () => {
    expect(requestOrigin(new Headers({ host: 'localhost:3410' }))).toBe('http://localhost:3410');
    expect(requestOrigin(new Headers({ 'x-forwarded-host': 'stage.example', 'x-forwarded-proto': 'https', host: 'x' }))).toBe('https://stage.example');
    expect(requestOrigin(new Headers({ host: 'evil.example/<script>' }))).toBeNull();
  });

  it.each([
    ['/yourday', () => import('../../src/app/yourday/page.js')],
    ['/yourday/register', () => import('../../src/app/yourday/register/page.js')],
    ['/yourday/terms', () => import('../../src/app/yourday/terms/page.js')],
  ])('%s is a 404 with neutral metadata unless EVENTS_ENABLED=1', async (_path, load) => {
    const mod = await load();
    expect(mod.dynamic).toBe('force-dynamic');
    expect(() => mod.default()).toThrow('NEXT_NOT_FOUND');
    expect(await mod.generateMetadata()).toEqual(DISABLED_METADATA);
    process.env.EVENTS_ENABLED = '1';
    expect(() => mod.default()).not.toThrow();
    expect((await mod.generateMetadata()).robots).toBe(YOURDAY_ROBOTS);
  });

  it('the layout and the preview image are gated too', async () => {
    const layout = await import('../../src/app/yourday/layout.js');
    expect(() => layout.default({ children: null })).toThrow('NEXT_NOT_FOUND');
    const og = await import('../../src/app/yourday/og-image/route.js');
    const r = await og.GET();
    expect(r.status).toBe(404);
    expect(r.headers.get('x-robots-tag')).toMatch(/noindex/);
  });
});

/* ───────────── landing render ───────────── */

describe('landing page', () => {
  const mountLanding = async () => {
    const { default: YourDayLanding } = await import('../../src/app/yourday/_components/YourDayLanding');
    return render(React.createElement(YourDayLanding));
  };

  it('central message, concept notice, CTAs, and graceful fallback when the public route is missing', async () => {
    await mountLanding();
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.textContent.replace(/\s+/g, ' ').trim()).toBe('Approximately A$20,000 in campaign sponsorship. 100 properties. Australia and New Zealand.');
    // The exact value is on the same page: 100 × A$199 = A$19,900, $0 payable.
    expect(screen.getByTestId('yd-exact-total').textContent).toMatch(/A\$19,900/);
    expect(screen.getByTestId('yd-exact-total').textContent).toMatch(/100 × A\$199 = A\$19,900/);
    expect(screen.getByTestId('yd-exact-total').textContent).toMatch(/\$0 payable/);
    expect(screen.getByText('Better informed vendors. More confident agents. Better prepared for auction day.')).toBeTruthy();
    expect(screen.getAllByText(YOURDAY.conceptNotice).length).toBeGreaterThan(0);
    expect(screen.getByRole('note', { name: 'Concept notice' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /Register for Your Day/ })[0].getAttribute('href')).toBe('/yourday/register');
    // The Your Day branded sign-in, never the generic Premarket login page.
    expect(screen.getAllByRole('link', { name: 'Already on Premarket? Sign in' })[0].getAttribute('href')).toBe('/yourday/sign-in');
    expect(screen.getByTestId('yd-header-sign-in').getAttribute('href')).toBe('/yourday/sign-in');
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(PUBLIC_EVENT_URL, expect.anything()));
    expect(screen.getAllByText('Limited to 100 sponsored campaigns').length).toBeGreaterThan(0);
    // Placeholder dates are never shown.
    expect(screen.getAllByText(TBC)).toHaveLength(4);
    expect(document.body.textContent).not.toMatch(/February 2027|2027-02-01|20 March/);
    // No logo image is invented for Harcourts; the only images are decorative photos and the Premarket mark.
    expect([...document.querySelectorAll('img')].map((i) => i.getAttribute('alt')).filter(Boolean)).toEqual(['Premarket']);
  });

  it('shows live places when the public route answers', async () => {
    global.fetch = vi.fn(async () => res(200, { event: { status: 'open', placesRemaining: 63, sponsorship: { cap: 100 } } }));
    await mountLanding();
    expect((await screen.findAllByText('63 of 100 sponsored places remaining')).length).toBeGreaterThan(0);
    expect(screen.getByText('Registration open')).toBeTruthy();
  });

  it('FAQ is an accessible accordion', async () => {
    await mountLanding();
    const q = screen.getByRole('button', { name: 'Is it really $0?' });
    expect(q.getAttribute('aria-expanded')).toBe('false');
    const panel = document.getElementById(q.getAttribute('aria-controls'));
    expect(panel.hasAttribute('inert')).toBe(true);
    fireEvent.click(q);
    expect(q.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hasAttribute('inert')).toBe(false);
    expect(panel.textContent).toMatch(/Premarket covers all of it/);
  });
});

/* ───────────── registration flow ───────────── */

describe('registration', () => {
  const mount = async () => {
    const { default: RegisterFlow } = await import('../../src/app/yourday/_components/RegisterFlow');
    return render(React.createElement(RegisterFlow));
  };

  it('signed out: creating an account writes only the /join fields, then refreshes the profile', async () => {
    createUser.mockResolvedValue({ user: { uid: 'u_new' } });
    await mount();
    const panel = screen.getByRole('tabpanel', { name: 'Create an account' });
    fireEvent.change(within(panel).getByLabelText('First name'), { target: { value: 'Sam' } });
    fireEvent.change(within(panel).getByLabelText('Last name'), { target: { value: 'Lee' } });
    fireEvent.change(within(panel).getByLabelText('Work email'), { target: { value: 'sam@example.com' } });
    fireEvent.change(within(panel).getByLabelText('Mobile'), { target: { value: '0412 345 678' } });
    fireEvent.change(within(panel).getByLabelText('Password'), { target: { value: 'a-long-password' } });
    fireEvent.click(within(panel).getByRole('button', { name: /Create account and continue/ }));
    await waitFor(() => expect(authState.refreshUserData).toHaveBeenCalled());
    expect(createUser).toHaveBeenCalledWith({ name: 'auth' }, 'sam@example.com', 'a-long-password');
    const [ref, data] = setDocMock.mock.calls[0];
    expect(ref).toEqual({ path: 'users/u_new' });
    expect(Object.keys(data).sort()).toEqual([...JOIN_USER_FIELDS].sort());
    expect(data.phone).toBe('+61412345678');
  });

  it('signed out: an existing email offers sign-in instead, with the email carried over', async () => {
    createUser.mockRejectedValue({ code: 'auth/email-already-in-use' });
    await mount();
    const panel = screen.getByRole('tabpanel', { name: 'Create an account' });
    fireEvent.change(within(panel).getByLabelText('First name'), { target: { value: 'Sam' } });
    fireEvent.change(within(panel).getByLabelText('Last name'), { target: { value: 'Lee' } });
    fireEvent.change(within(panel).getByLabelText('Work email'), { target: { value: 'sam@example.com' } });
    fireEvent.change(within(panel).getByLabelText('Mobile'), { target: { value: '412345678' } });
    fireEvent.change(within(panel).getByLabelText('Password'), { target: { value: 'a-long-password' } });
    fireEvent.click(within(panel).getByRole('button', { name: /Create account and continue/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in instead' }));
    const signInPanel = screen.getByRole('tabpanel', { name: 'I already use Premarket' });
    expect(within(signInPanel).getByLabelText('Email').value).toBe('sam@example.com');
    expect(setDocMock).not.toHaveBeenCalled();
  });

  it('signed in, no participant: prefilled application posts the contract body and shows the applied state', async () => {
    authState = { ...authState, user: { uid: 'u1', email: 'sam@example.com' }, userData: { firstName: 'Sam', phone: '+64212345678', companyName: 'Harcourts Example' } };
    let posted = null;
    authFetch.mockImplementation(async (url, init) => {
      if (url === ME_URL) return res(200, { event: { placesRemaining: 63 }, eligibility: { canApply: true, reason: null }, participant: null });
      if (url === APPLY_URL) {
        posted = JSON.parse(init.body);
        return res(200, { participant: { status: 'applied', country: 'NZ', declaredOffice: { name: posted.officeName, city: posted.officeCity }, appliedAt: '2027-02-02T00:00:00Z', leadershipReporting: true, termsVersion: YOURDAY.termsVersion } });
      }
      return res(404, {});
    });
    await mount();
    expect(await screen.findByRole('heading', { name: 'Welcome, Sam. Tell us about your office.' })).toBeTruthy();
    expect(screen.getByLabelText('New Zealand').checked).toBe(true);
    expect(screen.getByLabelText('Harcourts office name').value).toBe('Harcourts Example');
    // No opt-out toggle: the leaderboard is disclosed next to the terms instead.
    expect(screen.queryByRole('checkbox', { name: /leaderboard/i })).toBeNull();
    expect(screen.getByTestId('yd-leadership-disclosure').textContent).toBe(LEADERSHIP_REPORTING_SUMMARY);
    fireEvent.change(screen.getByLabelText('Office town or city'), { target: { value: 'Christchurch' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit registration/ }));
    expect(await screen.findByText('Please accept the Your Day participation terms to continue.')).toBeTruthy();
    expect(posted).toBeNull();
    fireEvent.click(screen.getByLabelText(/I accept the/));
    fireEvent.click(screen.getByRole('button', { name: /Submit registration/ }));
    expect(await screen.findByRole('heading', { name: 'Registration received' })).toBeTruthy();
    expect(posted).toEqual({
      country: 'NZ', officeName: 'Harcourts Example', officeCity: 'Christchurch', mobile: '+64212345678',
      acceptTerms: true, termsVersion: YOURDAY.termsVersion,
    });
  });

  it('approved: links to the Your Day dashboard', async () => {
    authState = { ...authState, user: { uid: 'u1', email: 'sam@example.com' } };
    authFetch.mockResolvedValue(res(200, { participant: { status: 'approved', country: 'AU' } }));
    await mount();
    expect(await screen.findByRole('heading', { name: 'You’re approved for Your Day' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Go to my Your Day dashboard/ }).getAttribute('href')).toBe('/dashboard/yourday');
  });

  it.each([
    [404, 'Registration isn’t open yet'],
    [500, 'Registration isn’t available right now'],
  ])('/me %i is handled gracefully', async (status, heading) => {
    authState = { ...authState, user: { uid: 'u1', email: 'sam@example.com' } };
    authFetch.mockResolvedValue(res(status, { error: 'x' }));
    await mount();
    expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
  });
});
