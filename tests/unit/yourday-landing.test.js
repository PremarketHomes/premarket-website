// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { render, screen, fireEvent, waitFor, within, cleanup, act } from '@testing-library/react';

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
// Who may see the pages (decided by the event's status alone): set per test. The real check is covered in
// yourday-presentation.test.js; here the pages are tested against its answer. The mock keeps the EVENTS_ENABLED gate.
let ydAccess;
const OPEN_ACCESS = Object.freeze({ allowed: true, private: false, presentation: false, status: 'open' });
const PRESENTATION_ACCESS = Object.freeze({ allowed: true, private: true, presentation: true, status: 'preview' });
const NO_ACCESS = Object.freeze({ allowed: false, private: true, presentation: false, status: 'draft' });
vi.mock('../../src/app/yourday/_lib/access', () => {
  const on = () => process.env.EVENTS_ENABLED === '1';
  const none = { allowed: false, private: true, presentation: false, status: null };
  return {
    yourDayAccess: async () => (on() ? ydAccess : none),
    yourDayAccessNow: async () => (on() ? ydAccess : none),
    yourDayDashboardsOpen: async () => on() && !ydAccess.private,
  };
});

import { YOURDAY } from '../../src/app/utils/events/yourday';
import {
  sponsorshipView, centralMessage, placesLabel, formatEventDate, keyDatesView, TBC, normaliseMobile, splitStoredPhone,
  validateAccount, validateApplication, buildApplyBody, buildNewUserDoc, JOIN_USER_FIELDS, registrationView, statusCopy,
  ineligibleCopy, ME_URL, APPLY_URL, PUBLIC_EVENT_URL, headlineTotal, headlineText, LEADERSHIP_REPORTING_SUMMARY,
  availabilityView, floatingCtaCopy, nextWebinarView, heroOffer, HERO_HEADLINE, HERO_SUBHEAD, HOW_IT_WORKS,
  AUCTION_BENEFITS, INCLUDED_SERVICES, COACHING_TOPICS, HPH_CASE_STUDY, caseStudyView, PRICE_INDICATION_NOTE,
  AGENT_LOGIN_HREF, LEADERSHIP_LOGIN_HREF, STATUS_COPY,
} from '../../src/app/yourday/_lib/landing';
import { safeYourDayReturnTo } from '../../src/app/yourday/_lib/auth';
import { yourDayMetadata, DISABLED_METADATA, YOURDAY_ROBOTS, requestOrigin, YOURDAY_SUMMARY } from '../../src/app/yourday/_lib/meta';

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
  ydAccess = OPEN_ACCESS;
});
afterEach(cleanup);

/* ───────────── pure helpers ───────────── */

describe('Your Day figures come from the event definition', () => {
  it('A$199 standard value: 100 × A$199 = A$19,900 exactly, headlined as approximately A$20,000; $0 payable; both countries', () => {
    expect(YOURDAY.sponsorship.valueAmount).toBe(199);
    const v = sponsorshipView(YOURDAY);
    // No per-agent limit: the combined 100-place pool is the only cap.
    expect(v).toMatchObject({ cap: 100, value: 'A$199', total: 'A$19,900', payable: '$0', perAgentLimit: null });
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
    expect(placesLabel({ placesRemaining: 0 }).text).toBe('All 100 sponsored places are allocated: register to join the waitlist');
    expect(placesLabel({ placesRemaining: -1 }).live).toBe(false);
    // The combined ledger's availability wins over the older field.
    expect(placesLabel({ placesRemaining: 90, availability: { cap: 100, reserved: 50, redeemed: 12, remaining: 38, openNow: 38 } }).text).toBe('38 of 100 sponsored places remaining');
  });

  it('the hero headline and offer: the approximate figure always travels with the exact one', () => {
    expect(HERO_HEADLINE).toBe('Your Day. Your Buyers. Your Advantage.');
    expect(HERO_SUBHEAD).toBe('Activate your database. Understand your buyers. Prepare your vendors for auction day.');
    expect(heroOffer(sponsorshipView(YOURDAY))).toEqual({
      campaigns: '100 sponsored property campaigns across Australia and New Zealand',
      sponsorship: 'Approximately A$20,000 in campaign sponsorship, fully managed by Premarket',
      exact: 'Exactly 100 × A$199 = A$19,900. $0 payable by agents, offices or vendors.',
    });
  });

  it('the logins: agent and leadership both use the Your Day sign-in; the leadership return path passes the guard', () => {
    expect(AGENT_LOGIN_HREF).toBe('/yourday/sign-in');
    expect(LEADERSHIP_LOGIN_HREF).toBe('/yourday/sign-in?returnTo=/dashboard/yourday/leadership');
    const returnTo = new URL(LEADERSHIP_LOGIN_HREF, 'https://x.example').searchParams.get('returnTo');
    expect(safeYourDayReturnTo(returnTo)).toBe('/dashboard/yourday/leadership');
  });
});

describe('availability counter (floating registration button)', () => {
  it('reads availability.remaining, else placesRemaining; no number unless the server sent one', () => {
    expect(availabilityView(null)).toEqual({ known: false, cap: 100, remaining: null, full: false });
    expect(availabilityView({ availability: null, placesRemaining: null }).known).toBe(false);
    expect(availabilityView({ availability: { remaining: '38' } }).known).toBe(false);
    expect(availabilityView({ availability: { remaining: 2.5 } }).known).toBe(false);
    expect(availabilityView({ availability: { cap: 100, remaining: 38 }, placesRemaining: 90 })).toEqual({ known: true, cap: 100, remaining: 38, full: false });
    expect(availabilityView({ placesRemaining: 12 })).toMatchObject({ known: true, remaining: 12 });
    expect(availabilityView({ availability: { cap: 100, remaining: 0 } })).toMatchObject({ known: true, full: true });
    expect(availabilityView({ availability: { cap: 100, remaining: 400 } }).remaining).toBe(100); // never above the cap
  });

  it('copy: a plain count, waitlist wording at 0, nothing while unknown', () => {
    expect(floatingCtaCopy(availabilityView(null))).toEqual({ label: 'Register for Your Day', detail: null, waitlist: false });
    expect(floatingCtaCopy(availabilityView({ availability: { cap: 100, remaining: 38 } }))).toEqual({ label: 'Register for Your Day', detail: '38 sponsored campaigns remaining', waitlist: false });
    expect(floatingCtaCopy(availabilityView({ availability: { cap: 100, remaining: 1 } })).detail).toBe('1 sponsored campaign remaining');
    expect(floatingCtaCopy(availabilityView({ availability: { cap: 100, remaining: 0 } }))).toEqual({
      label: 'Join the waitlist', detail: 'All 100 sponsored places are allocated: register to join the waitlist', waitlist: true,
    });
    // No scarcity language, no countdowns.
    const all = [0, 1, 38].map((n) => JSON.stringify(floatingCtaCopy(availabilityView({ availability: { cap: 100, remaining: n } }))));
    for (const s of all) expect(s).not.toMatch(/only|hurry|left!|ends in|last chance|don’t miss|limited time/i);
  });
});

describe('page content', () => {
  it('How Your Day works: exactly six steps, in order, and agents never build campaigns', () => {
    expect(HOW_IT_WORKS.map((s) => s.title)).toEqual([
      'Activate your account',
      'Send us your property link',
      'We build your campaign',
      'Receive your campaign links and QR code',
      'Activate your buyer database',
      'Prepare for auction day',
    ]);
    expect(HOW_IT_WORKS[1].body).toMatch(/no manual campaign creation/);
    expect(HOW_IT_WORKS[2].body).toMatch(/imports the listing.*Your Day branding/);
    expect(HOW_IT_WORKS[4].body).toMatch(/CRM by SMS and email.*weekly live coaching webinars/);
  });

  it('seven auction benefits, no promised outcomes; opinions are not valuations or price guides', () => {
    expect(AUCTION_BENEFITS.map((b) => b.title)).toEqual([
      'Activate your existing database',
      'Understand buyer price expectations',
      'Identify interested buyers',
      'Improve vendor alignment',
      'Set informed auction reserves',
      'Improve auction preparation',
      'Support successful sales outcomes',
    ]);
    const text = JSON.stringify(AUCTION_BENEFITS);
    expect(text).not.toMatch(/guarantee|faster|clearance rate|sell for more|higher price|%/i);
    expect(AUCTION_BENEFITS.find((b) => b.key === 'reserves').body).toMatch(/alongside comparable sales and your own expertise/);
    expect(PRICE_INDICATION_NOTE).toMatch(/not valuations, appraisals or price guides/);
    expect(PRICE_INDICATION_NOTE).toMatch(/state or territory, and in New Zealand/);
  });

  it('included services and the ten coaching topics', () => {
    expect(INCLUDED_SERVICES).toHaveLength(11);
    expect(INCLUDED_SERVICES).toEqual(expect.arrayContaining(['Fully managed campaign creation', 'Automated listing imports', 'Auction reserve preparation support', 'Onboarding and technical support']));
    expect(COACHING_TOPICS).toHaveLength(10);
    expect(COACHING_TOPICS[0]).toMatch(/activate your database/);
    expect(COACHING_TOPICS[4]).toMatch(/both channels/);
    expect(COACHING_TOPICS[9]).toMatch(/maximise engagement through Your Day/);
  });

  it('the HPH case study: verified aggregates only, derived figures computed', () => {
    expect(HPH_CASE_STUDY.label).toBe('Harcourts Property Hub launch, 22 Oct – 9 Dec 2026');
    expect(HPH_CASE_STUDY).toMatchObject({ campaigns: 29, agents: 22, views: 2238, priceOpinions: 147, seriousBuyers: 7, repeatAgents: 7, firstHourOpinions: 17 });
    // Only numbers and the two fixed texts: nothing per-agent or per-property can be carried.
    expect(Object.keys(HPH_CASE_STUDY).sort()).toEqual(['agents', 'campaigns', 'firstHourOpinions', 'label', 'method', 'priceOpinions', 'repeatAgents', 'seriousBuyers', 'views']);
    const v = caseStudyView();
    expect(v.stats.map((s) => [s.value, s.label])).toEqual([
      ['29', 'campaigns'], ['22', 'agents'], ['2,238', 'property views'], ['147', 'buyer price opinions'], ['7', 'serious (registered) buyers'],
    ]);
    expect(v.highlights.map((h) => `${h.value} ${h.label}`)).toEqual([
      '7 of 22 agents ran more than one campaign',
      '1 in 15 views became a price opinion',
      '17 opinions in the first hour of buyer traffic on one campaign',
    ]);
    expect(v.method).toMatch(/verified Premarket production data, HPH weekly report method/i);
    expect(v.method).toMatch(/suspected link-scanner views/);
    expect(v.method).toMatch(/not a valuation/);
    expect(v.method).toMatch(/No sales outcomes are implied/);
  });

  it('the next webinar shows in the viewer’s own time zone, labelled, and never carries a link', () => {
    const w = { title: 'Activating your database', startsAt: '2027-02-23T23:00:00.000Z', timeZone: 'Australia/Brisbane', joinUrl: 'https://meet.example/abc' };
    const syd = nextWebinarView(w, { timeZone: 'Australia/Sydney' });
    expect(syd.title).toBe('Activating your database');
    expect(syd.when).toMatch(/Wednesday,? 24 February 2027/);
    expect(syd.when).toMatch(/10:00/);
    expect(syd.zoneLabel).toBe('Shown in your local time (Australia/Sydney)');
    const akl = nextWebinarView(w, { timeZone: 'Pacific/Auckland' });
    expect(akl.when).toMatch(/12:00/);
    expect(JSON.stringify(syd)).not.toMatch(/meet\.example|https?:/);
    expect(nextWebinarView(null)).toBeNull();
    expect(nextWebinarView({ title: 'x', startsAt: 'not a date' })).toBeNull();
    expect(nextWebinarView({ startsAt: '2027-02-23T23:00:00Z' }, { timeZone: 'UTC' }).title).toBe('Your Day coaching webinar');
  });

  it('status copy never says a place is reserved at approval or activation', () => {
    const all = JSON.stringify(STATUS_COPY);
    expect(all).not.toMatch(/reserve your sponsored place|entitlement/i);
    expect(STATUS_COPY.approved.body).toMatch(/send us your property links/);
    expect(STATUS_COPY.invited.body).toMatch(/send us your property links/);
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
    expect(YOURDAY.termsVersion).toBe('yourday-2027-draft-3');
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
    expect(m.title.absolute).toBe('Harcourts Your Day 2027 | Your Day. Your Buyers. Your Advantage.');
    // The approximate figure is never without the exact one, in the description and the preview image's alt text.
    expect(YOURDAY_SUMMARY).toBe('100 sponsored property campaigns across Australia and New Zealand. Approximately A$20,000 in campaign sponsorship, fully managed by Premarket. Exactly 100 × A$199 = A$19,900. $0 payable by agents, offices or vendors.');
    for (const s of [m.description, m.openGraph.description, m.twitter.description, m.openGraph.images[0].alt]) {
      expect(s).toContain('Approximately A$20,000 in campaign sponsorship');
      expect(s).toContain('100 × A$199 = A$19,900');
    }
    expect(m.description).toContain(YOURDAY.conceptNotice);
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
  ])('%s is a 404 with neutral metadata unless EVENTS_ENABLED=1 and the event is showing; during the presentation anyone sees it', async (_path, load) => {
    const mod = await load();
    expect(mod.dynamic).toBe('force-dynamic');
    await expect(mod.default()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(await mod.generateMetadata()).toEqual(DISABLED_METADATA);
    process.env.EVENTS_ENABLED = '1';
    await expect(mod.default()).resolves.toBeTruthy();
    expect((await mod.generateMetadata()).robots).toBe(YOURDAY_ROBOTS);
    // Hidden ('draft'): 404 and neutral metadata (metadata is computed apart from the page and is sent in
    // client-navigation payloads); the presentation ('preview'): the page, for anyone.
    ydAccess = NO_ACCESS;
    await expect(mod.default()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(await mod.generateMetadata()).toEqual(DISABLED_METADATA);
    ydAccess = PRESENTATION_ACCESS;
    await expect(mod.default()).resolves.toBeTruthy();
    expect((await mod.generateMetadata()).robots).toBe(YOURDAY_ROBOTS);
  });

  it('every /yourday page (and the leadership demo) gives neutral metadata without access', async () => {
    process.env.EVENTS_ENABLED = '1';
    ydAccess = NO_ACCESS;
    const pages = {
      page: () => import('../../src/app/yourday/page.js'),
      register: () => import('../../src/app/yourday/register/page.js'),
      signIn: () => import('../../src/app/yourday/sign-in/page.js'),
      terms: () => import('../../src/app/yourday/terms/page.js'),
      activate: () => import('../../src/app/yourday/activate/page.js'),
      forgot: () => import('../../src/app/yourday/forgot-password/page.js'),
      reset: () => import('../../src/app/yourday/reset-password/page.js'),
      demo: () => import('../../src/app/yourday/demo/leadership/page.js'),
    };
    for (const [p, load] of Object.entries(pages)) {
      const mod = await load();
      expect(mod.metadata, p).toBeUndefined();
      const m = await mod.generateMetadata();
      expect(m, p).toEqual(DISABLED_METADATA);
      expect(JSON.stringify(m), p).not.toMatch(/Your Day|Harcourts|19,900/);
    }
    // The demo is for the presentation only: once the event is public, real leaders sign in instead.
    ydAccess = OPEN_ACCESS;
    expect(await (await import('../../src/app/yourday/demo/leadership/page.js')).generateMetadata()).toEqual(DISABLED_METADATA);
    ydAccess = PRESENTATION_ACCESS;
    expect((await (await import('../../src/app/yourday/demo/leadership/page.js')).generateMetadata()).title.absolute).toMatch(/Leadership dashboard demonstration/);
  });

  it('the layout and the preview image are gated too (events off, and hidden)', async () => {
    const layout = await import('../../src/app/yourday/layout.js');
    await expect(layout.default({ children: null })).rejects.toThrow('NEXT_NOT_FOUND');
    const og = await import('../../src/app/yourday/og-image/route.js');
    const r = await og.GET();
    expect(r.status).toBe(404);
    expect(r.headers.get('x-robots-tag')).toMatch(/noindex/);
    process.env.EVENTS_ENABLED = '1';
    ydAccess = NO_ACCESS;
    await expect(layout.default({ children: null })).rejects.toThrow('NEXT_NOT_FOUND');
    expect((await og.GET()).status).toBe(404);
    ydAccess = PRESENTATION_ACCESS;
    await expect(layout.default({ children: null })).resolves.toBeTruthy();
    const shown = await og.GET();
    expect(shown.status).toBe(200);
    expect(shown.headers.get('x-robots-tag')).toMatch(/noindex/);
  });

  it('during the presentation, register and activate show the notice (no form), and the landing links the demo', async () => {
    process.env.EVENTS_ENABLED = '1';
    ydAccess = PRESENTATION_ACCESS;
    const { default: RegisterPage } = await import('../../src/app/yourday/register/page.js');
    render(await RegisterPage());
    expect(document.body.textContent).toContain('Registration opens once the partnership is approved');
    expect(document.querySelector('form')).toBeNull();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
    cleanup();
    const { default: ActivatePage } = await import('../../src/app/yourday/activate/page.js');
    render(await ActivatePage({ searchParams: Promise.resolve({ t: 'x'.repeat(43) }) }));
    expect(document.body.textContent).toContain('Workspace activation opens once the partnership is approved');
    expect(document.querySelector('form')).toBeNull();
    cleanup();
    const { default: LandingPage } = await import('../../src/app/yourday/page.js');
    render(await LandingPage());
    expect(screen.getByTestId('yd-presentation-band').textContent).toMatch(/Proposed partnership, pending Harcourts approval/);
    expect(document.body.textContent).not.toMatch(/Private presentation|presented privately/);
    expect(screen.getByTestId('yd-header-leadership').getAttribute('href')).toBe('/yourday/demo/leadership');
    expect(screen.queryByRole('link', { name: /Leadership Login/ })).toBeNull();
  });

  it('the draft-3 participation terms: managed service, places on confirmation, content rights, review, no auto-conversion', async () => {
    process.env.EVENTS_ENABLED = '1';
    const { default: TermsPage } = await import('../../src/app/yourday/terms/page.js');
    render(await TermsPage());
    const text = document.body.textContent;
    expect(text).toContain('Draft version: yourday-2027-draft-3');
    expect(text).toMatch(/An approved agent may submit several properties/);
    expect(text).toMatch(/Each eligible property uses one place when Premarket confirms it/);
    expect(text).toMatch(/Registering for Your Day and activating a Your Day workspace do not use a place/);
    expect(text).toMatch(/authorised to provide the listing content and photography for reuse/);
    expect(text).toMatch(/the vendor has agreed/);
    expect(text).toMatch(/Premarket reviews every campaign before anything is published/);
    expect(text).toMatch(/requires the agent’s explicit acceptance of its price/);
    expect(text).toMatch(/Leading Your Day Agents/);
    expect(text).toMatch(/Buyer identities are never shown alongside the prices they suggest/);
    expect(text).toMatch(/Draft for legal review/);
    expect(text).toMatch(/A\$19,900 \(100 × A\$199 = A\$19,900\)/);
    // The old model is gone: no per-agent limit, no place reserved by registering or activating.
    expect(text).not.toMatch(/one sponsored campaign initially|reserved place is held/i);
  });
});

/* ───────────── landing render ───────────── */

describe('landing page', () => {
  const mountLanding = async () => {
    const { default: YourDayLanding } = await import('../../src/app/yourday/_components/YourDayLanding');
    return render(React.createElement(YourDayLanding));
  };

  it('headline, exact figures, concept notice, CTAs, and graceful fallback when the public route is missing', async () => {
    await mountLanding();
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.textContent.replace(/\s+/g, ' ').trim()).toBe('Your Day. Your Buyers. Your Advantage.');
    expect(screen.getByTestId('yd-hero-subhead').textContent).toBe('Activate your database. Understand your buyers. Prepare your vendors for auction day.');
    const offer = screen.getByTestId('yd-hero-offer').textContent.replace(/\s+/g, ' ');
    expect(offer).toContain('100 sponsored property campaigns across Australia and New Zealand');
    expect(offer).toContain('Approximately A$20,000 in campaign sponsorship, fully managed by Premarket');
    // The exact value sits right beneath the approximate one: 100 × A$199 = A$19,900, $0 payable.
    expect(screen.getByTestId('yd-headline-approx').textContent.trim()).toBe('Approximately');
    expect(screen.getByTestId('yd-headline-amount').textContent).toBe('A$20,000');
    expect(screen.getByTestId('yd-exact-total').textContent).toBe('Exactly 100 × A$199 = A$19,900. $0 payable by agents, offices or vendors.');
    expect(screen.getByTestId('yd-no-build').textContent).toMatch(/You don’t build your own campaigns/);
    expect(screen.getAllByText(YOURDAY.conceptNotice).length).toBeGreaterThan(0);
    expect(screen.getByRole('note', { name: 'Concept notice' })).toBeTruthy();

    // CTAs: register, and the two logins through the Your Day branded sign-in (never the generic login page).
    const hrefs = (name) => [...new Set(screen.getAllByRole('link', { name }).map((a) => a.getAttribute('href')))];
    expect(hrefs(/^Register for Your Day/)).toEqual(['/yourday/register']);
    expect(hrefs('Agent Login')).toEqual(['/yourday/sign-in']);
    expect(hrefs('Leadership Login')).toEqual(['/yourday/sign-in?returnTo=/dashboard/yourday/leadership']);
    expect(screen.getByTestId('yd-header-sign-in').getAttribute('href')).toBe('/yourday/sign-in');
    expect(screen.getByTestId('yd-header-leadership').getAttribute('href')).toBe(LEADERSHIP_LOGIN_HREF);

    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(PUBLIC_EVENT_URL, expect.anything()));
    expect(screen.getAllByText('Limited to 100 sponsored campaigns').length).toBeGreaterThan(0);
    // Placeholder dates are never shown.
    expect(screen.getAllByText(TBC)).toHaveLength(4);
    expect(document.body.textContent).not.toMatch(/February 2027|2027-02-01|20 March/);
    // No logo image is invented or borrowed for Harcourts or Your Day: the only named images are the Premarket mark
    // ("Powered by Premarket"); everything else is a decorative photo.
    const alts = [...document.querySelectorAll('img')].map((i) => i.getAttribute('alt')).filter(Boolean);
    expect(alts.length).toBeGreaterThan(0);
    expect(new Set(alts)).toEqual(new Set(['Premarket']));
    expect(document.body.textContent).toMatch(/Powered by/);
  });

  it('sections: six steps, seven benefits, included services with $0, ten coaching topics, the closing promise', async () => {
    await mountLanding();
    const steps = within(screen.getByTestId('yd-how-steps')).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(steps).toEqual(HOW_IT_WORKS.map((s) => s.title));
    expect(screen.getByTestId('yd-how-promise').textContent).toBe('You focus on selling. We take care of the campaign.');
    expect(within(screen.getByTestId('yd-benefits')).getAllByRole('listitem')).toHaveLength(7);
    expect(screen.getByTestId('yd-price-note').textContent).toContain(PRICE_INDICATION_NOTE);
    expect(within(screen.getByTestId('yd-included')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([...INCLUDED_SERVICES]);
    expect(screen.getByTestId('yd-payable').textContent).toBe('$0payable by agents, offices or vendors');
    expect(within(screen.getByTestId('yd-coaching-topics')).getAllByRole('listitem').map((li) => li.textContent.replace(/^\d{2}/, ''))).toEqual([...COACHING_TOPICS]);
    expect(screen.getByTestId('yd-closing-promise').textContent).toBe('You focus on selling. We take care of the technology, campaign creation, coaching and buyer intelligence.');
    // Nothing promises an outcome (the disclaimer "doesn’t promise a faster sale" is the only mention).
    expect(document.body.textContent).not.toMatch(/guarantee|sells? faster|faster sales\b|higher clearance|clearance rates? (?:of|up)|sell(?:s)? for more/i);
    expect(document.body.textContent).toContain('Your Day doesn’t promise a faster sale, a particular price or any auction result.');
  });

  it('the case study: aggregates only, labelled, with its method; the summary expands in the page; no PDF, no names', async () => {
    await mountLanding();
    const section = document.getElementById('case-study');
    expect(screen.getByTestId('yd-case-label').textContent).toBe('Harcourts Property Hub launch, 22 Oct – 9 Dec 2026');
    const stats = screen.getByTestId('yd-case-stats').textContent;
    for (const s of ['29', 'campaigns', '22', 'agents', '2,238', 'property views', 'suspected link scanners excluded', '147', 'buyer price opinions', '7', 'serious (registered) buyers']) expect(stats).toContain(s);
    const highlights = screen.getByTestId('yd-case-highlights').textContent;
    expect(highlights).toContain('7 of 22agents ran more than one campaign');
    expect(highlights).toContain('1 in 15views became a price opinion');
    expect(highlights).toContain('17opinions in the first hour of buyer traffic on one campaign');
    expect(screen.getByTestId('yd-case-method').textContent).toMatch(/verified Premarket production data, HPH weekly report method/i);

    const toggle = within(section).getByRole('button', { name: 'View case study' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const panel = document.getElementById(toggle.getAttribute('aria-controls'));
    expect(panel.hasAttribute('inert')).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hasAttribute('inert')).toBe(false);
    expect(screen.getByTestId('yd-case-summary').textContent).toMatch(/not sales results/);

    // No document is linked from the section, and nothing beyond the aggregates appears: every capitalised word in
    // the section is from this short list (so no agent, vendor, suburb or property name can slip in).
    expect(section.querySelectorAll('a')).toHaveLength(0);
    expect(section.textContent).not.toMatch(/\.pdf|below asking|under asking|days since launch|Top 10|clearance|sold/i);
    const allowed = new Set([
      'Case', 'Real', 'Harcourts', 'Property', 'Hub', 'Premarket', 'October', 'December', 'Oct', 'Dec', 'These', 'View',
      'Hide', 'Summary', 'Between', 'Those', 'They', 'Source', 'Verified', 'HPH', 'Excludes', 'Price', 'No',
    ]);
    const words = new Set(section.textContent.match(/\b[A-Z][A-Za-z]+\b/g));
    expect([...words].filter((w) => !allowed.has(w))).toEqual([]);
    expect(section.querySelectorAll('img')).toHaveLength(0); // no HPH logo
  });

  it('shows live places when the public route answers', async () => {
    global.fetch = vi.fn(async () => res(200, { event: { status: 'open', placesRemaining: 63, sponsorship: { cap: 100 } } }));
    await mountLanding();
    expect((await screen.findAllByText('63 of 100 sponsored places remaining')).length).toBeGreaterThan(0);
    expect(screen.getByText('Registration open')).toBeTruthy();
  });

  it('the next coaching webinar, when the event names one: date and time labelled in the viewer’s zone, no joining link', async () => {
    global.fetch = vi.fn(async () => res(200, { event: { status: 'open', nextWebinar: { title: 'Activating your database', startsAt: '2027-02-23T23:00:00.000Z', timeZone: 'Australia/Brisbane', joinUrl: 'https://meet.example/x' } } }));
    await mountLanding();
    const card = await screen.findByText('Activating your database');
    const box = screen.getByTestId('yd-next-webinar');
    expect(box.contains(card)).toBe(true);
    expect(box.querySelector('time').getAttribute('dateTime')).toBe('2027-02-23T23:00:00.000Z');
    expect(box.textContent).toMatch(/24 February 2027|23 February 2027/);
    expect(box.textContent).toMatch(/Shown in your local time \(/);
    expect(box.querySelectorAll('a')).toHaveLength(0);
    expect(document.body.innerHTML).not.toMatch(/meet\.example/);
  });

  it('FAQ is an accessible accordion, with the managed-service and leaderboard answers', async () => {
    await mountLanding();
    const q = screen.getByRole('button', { name: 'Is it really $0?' });
    expect(q.getAttribute('aria-expanded')).toBe('false');
    const panel = document.getElementById(q.getAttribute('aria-controls'));
    expect(panel.hasAttribute('inert')).toBe(true);
    fireEvent.click(q);
    expect(q.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hasAttribute('inert')).toBe(false);
    expect(panel.textContent).toMatch(/Premarket covers all of it/);
    const answer = (name) => document.getElementById(screen.getByRole('button', { name }).getAttribute('aria-controls')).textContent;
    expect(answer('Do I build the campaign myself?')).toMatch(/^No\. Send us the property link/);
    expect(answer('Can I submit more than one property?')).toMatch(/Registering and activating your account don’t use a place/);
    expect(answer('Will Harcourts leadership see my name?')).toContain(LEADERSHIP_REPORTING_SUMMARY);
    // The superseded model is gone from the page.
    expect(document.body.textContent).not.toMatch(/one per agent|optional box|reserve your sponsored place|held for 72 hours/i);
  });
});

describe('floating registration button', () => {
  let observers;
  beforeEach(() => {
    observers = [];
    global.IntersectionObserver = class {
      constructor(cb) { this.cb = cb; this.els = []; observers.push(this); }
      observe(el) { this.els.push(el); }
      disconnect() {}
    };
  });
  afterEach(() => { delete global.IntersectionObserver; });

  const mountLanding = async () => {
    const { default: YourDayLanding } = await import('../../src/app/yourday/_components/YourDayLanding');
    return render(React.createElement(YourDayLanding));
  };
  const zone = (name) => document.querySelector(`[data-yd-floating-hide="${name}"]`);
  const fire = (entries) => act(() => { observers.at(-1).cb(entries.map(([el, isIntersecting, bottom = 100]) => ({ target: el, isIntersecting, boundingClientRect: { bottom }, rootBounds: { top: 0 } }))); });
  const bar = () => screen.getByTestId('yd-floating-cta');

  it('live count from availability; hidden while the hero buttons, the closing call to action or the footer are on screen', async () => {
    global.fetch = vi.fn(async () => res(200, { event: { status: 'open', placesRemaining: 90, availability: { cap: 100, reserved: 50, redeemed: 12, remaining: 38, openNow: 38 } } }));
    await mountLanding();
    await waitFor(() => expect(screen.getByTestId('yd-floating-detail').textContent).toBe('38 sponsored campaigns remaining'));
    expect(observers.at(-1).els.map((el) => el.dataset.ydFloatingHide).sort()).toEqual(['cta', 'footer', 'hero']);
    // At the top of the page: the hero buttons are visible, so the floating button is hidden, inert and unfocusable.
    expect(bar().dataset.visible).toBe('false');
    expect(bar().getAttribute('aria-hidden')).toBe('true');
    expect(bar().hasAttribute('inert')).toBe(true);
    fire([[zone('hero'), true], [zone('cta'), false], [zone('footer'), false]]);
    expect(bar().dataset.visible).toBe('false');
    // Scrolled past the hero buttons: it appears, as a real link to registration.
    fire([[zone('hero'), false, -40]]);
    expect(bar().dataset.visible).toBe('true');
    expect(bar().hasAttribute('inert')).toBe(false);
    const link = within(bar()).getByRole('link', { name: /Register for Your Day/ });
    expect(link.getAttribute('href')).toBe('/yourday/register');
    expect(document.getElementById(link.getAttribute('aria-describedby')).textContent).toBe('38 sponsored campaigns remaining');
    // The closing call to action (then the footer) comes into view: it steps aside.
    fire([[zone('cta'), true]]);
    expect(bar().dataset.visible).toBe('false');
    fire([[zone('cta'), false], [zone('footer'), true]]);
    expect(bar().dataset.visible).toBe('false');
    // Reduced motion: no transition.
    expect(bar().className).toMatch(/motion-reduce:transition-none/);
    expect(bar().innerHTML).toMatch(/safe-area-inset-bottom/);
  });

  it('0 remaining: waitlist wording, never a scarcity countdown', async () => {
    global.fetch = vi.fn(async () => res(200, { event: { status: 'open', availability: { cap: 100, reserved: 60, redeemed: 40, remaining: 0, openNow: 0 } } }));
    await mountLanding();
    await waitFor(() => expect(screen.getByTestId('yd-floating-detail').textContent).toBe('All 100 sponsored places are allocated: register to join the waitlist'));
    expect(within(bar()).getByText(/Join the waitlist/)).toBeTruthy();
    expect(screen.getAllByText('All 100 sponsored places are allocated: register to join the waitlist').length).toBeGreaterThan(1);
  });

  it.each([
    ['still loading', () => new Promise(() => {})],
    ['an error', async () => { throw new Error('offline'); }],
    ['a 500', async () => res(500, {})],
    ['no availability yet', async () => res(200, { event: { status: 'preview', availability: null, placesRemaining: null } })],
  ])('%s: no number at all', async (_label, impl) => {
    global.fetch = vi.fn(impl);
    await mountLanding();
    await act(async () => {});
    expect(screen.getByTestId('yd-floating-detail').textContent).not.toMatch(/\d/);
    expect(within(bar()).getByText(/Register for Your Day/, { ignore: false })).toBeTruthy();
  });

  it('without IntersectionObserver it stays hidden rather than risk covering content', async () => {
    delete global.IntersectionObserver;
    await mountLanding();
    expect(bar().dataset.visible).toBe('false');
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
    // Registering never uses a place: properties are submitted after approval.
    expect(screen.getByText(/Registering doesn’t use a sponsored place/).textContent).toMatch(/A place is used only when Premarket confirms an eligible property/);
    expect(document.body.textContent).not.toMatch(/One sponsored campaign per approved agent|reserve your sponsored/);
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
