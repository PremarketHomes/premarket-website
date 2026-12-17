// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';

// Your Day 2027 agent workspace (/dashboard/yourday), fully managed model: fixture <-> contract drift (api-contract.md
// + submissions-contract.md), which screen each /me payload gets, no reserve / countdown / create-campaign UI, the
// submissions list (statuses, reply, withdraw), campaign links and copy, CRM wording, coaching times in AU and NZ time
// zones, add to calendar, support, and the page gate (404 when events are off, sign-in redirect, sign-out to /yourday).
// The Submit Property form itself: tests/unit/yourday-submit-property.test.js. Calendar files: yourday-calendar.test.js.

const mocks = vi.hoisted(() => ({ authFetch: vi.fn(), replace: vi.fn(), signOut: vi.fn(), dashboardsOpen: true }));
// The event's status gate (public vs private presentation): the real check reads Firestore; covered elsewhere.
vi.mock('../../src/app/yourday/_lib/access', () => ({ yourDayDashboardsOpen: async () => mocks.dashboardsOpen }));
let authState;
vi.mock('../../src/app/utils/authFetch', () => ({ authFetch: (...a) => mocks.authFetch(...a) }));
vi.mock('../../src/app/context/AuthContext', () => ({ useAuth: () => authState }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mocks.replace, push: vi.fn() }), notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('next/image', () => ({ default: ({ alt, src }) => React.createElement('img', { alt, src: typeof src === 'string' ? src : '' }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }) => React.createElement('a', { href, ...r }, children) }));

const { workspaceFixture, fixtureStateFor, fixtureSubmit, fixtureAction, FIXTURE_STATES, FIXTURE_SUBMIT_REASONS, FIXTURE_AGENT_NAME } = await import('../../src/app/dashboard/yourday/_workspace/fixture');
const W = await import('../../src/app/dashboard/yourday/_workspace/workspace');
const { default: WorkspaceView } = await import('../../src/app/dashboard/yourday/_workspace/WorkspaceView');
const { default: YourDayWorkspaceClient } = await import('../../src/app/dashboard/yourday/_workspace/YourDayWorkspaceClient');
const { default: YourDayWorkspacePage } = await import('../../src/app/dashboard/yourday/page');
const { YOURDAY } = await import('../../src/app/utils/events/yourday');
const { crmMessages, CRM_TIPS } = await import('../../src/app/utils/events/crmCopy');

// tests/ isn't JSX-transformed (vitest.config.mjs only transforms src/), so elements are built with createElement.
const h = React.createElement;
const NOW = Date.parse('2027-02-16T00:00:00Z'); // Tue 16 Feb 2027; the fixture's next webinar is Fri 19 Feb, 01:30 UTC
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const fx = (state, nowMs = NOW) => workspaceFixture(state, { nowMs });
const view = (data, props = {}) => render(h(WorkspaceView, {
  data, now: NOW, timeZone: 'Australia/Brisbane', agentName: 'Sam Sample', onSubmit: vi.fn(), onAct: vi.fn(), ...props,
}));
const writeText = vi.fn();

beforeEach(() => {
  mocks.authFetch.mockReset();
  mocks.replace.mockReset();
  mocks.signOut.mockReset();
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
  authState = { user: { uid: 'agent-1' }, userData: { firstName: 'Alex', lastName: 'Agent' }, loading: false, signOut: mocks.signOut };
  process.env.NEXT_PUBLIC_EVENTS_ENABLED = '1';
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete process.env.NEXT_PUBLIC_EVENTS_ENABLED;
});

/* ───────────── Contract: api-contract.md /me, extended by submissions-contract.md ───────────── */

const CONTRACT = readFileSync(path.join(process.cwd(), 'docs/yourday/api-contract.md'), 'utf8');
const SUBS = readFileSync(path.join(process.cwd(), 'docs/yourday/submissions-contract.md'), 'utf8');
const firstJsonBlock = (text) => text.match(/```json\n([\s\S]*?)```/)[1];

function meExample() {
  const publicEvent = JSON.parse(firstJsonBlock(CONTRACT.slice(CONTRACT.indexOf('## Public'), CONTRACT.indexOf('## Agent')))).event;
  let block = firstJsonBlock(CONTRACT.slice(CONTRACT.indexOf('## Agent'), CONTRACT.indexOf('## Leadership')));
  // The example is annotated, not strict JSON: "{ ...same as public... }" and "null | { … }".
  expect(block).toContain('{ ...same as public... }');
  expect(block).toContain('"participant": null | {');
  block = block.replace('{ ...same as public... }', JSON.stringify(publicEvent)).replace('"participant": null | {', '"participant": {');
  return JSON.parse(block);
}

/** The `{ … }` that follows `Name = ` in submissions-contract.md. */
function typeBlock(name) {
  const at = SUBS.indexOf(`${name} = {`);
  expect(at, `${name} is defined in submissions-contract.md`).toBeGreaterThan(-1);
  const start = SUBS.indexOf('{', at);
  let depth = 0;
  for (let i = start; i < SUBS.length; i += 1) {
    if (SUBS[i] === '{') depth += 1;
    if (SUBS[i] === '}') { depth -= 1; if (depth === 0) return SUBS.slice(start, i + 1); }
  }
  throw new Error(`unterminated ${name}`);
}

/** Top-level field names of an annotated `{ a, b: …, c (note), … }` block. */
function topLevelKeys(block) {
  const keys = [];
  let depth = 0;
  for (let i = 0; i < block.length; i += 1) {
    const ch = block[i];
    if ('{[('.includes(ch)) depth += 1;
    else if ('}])'.includes(ch)) depth -= 1;
    if ((ch === '{' && depth === 1) || (ch === ',' && depth === 1)) {
      const m = block.slice(i + 1).match(/^\s*([A-Za-z_][A-Za-z0-9_]*)/);
      if (m) keys.push(m[1]);
    }
  }
  return keys;
}

const SUBMISSION_KEYS = topLevelKeys(typeBlock('AgentSubmission'));
const WEBINAR_KEYS = topLevelKeys(typeBlock('Webinar'));

/** The /me example with the submissions-contract additions. */
function meExampleV2() {
  const ex = meExample();
  const { limit, ...sponsorship } = ex.sponsorship;
  expect(limit).toBeDefined();
  ex.sponsorship = { perAgentLimit: null, ...sponsorship };
  ex.campaigns[0] = { ...ex.campaigns[0], links: { buyer: 'url', email: 'url', sms: 'url' }, submissionId: 's' };
  ex.submissions = []; // items are checked against AgentSubmission below
  ex.coaching = { next: null, upcoming: [], past: [], resources: [] };
  ex.support = { email: 'x', hours: 'y' };
  return ex;
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/**
 * Every object in `actual` has exactly the example's keys; primitive types match; enumerated example strings
 * ("live|hidden|archived|sold") are respected. `null` in the example (or in a nullable value) matches anything.
 */
const NULLABLE = new Set(['$.participant']);
function assertShape(example, actual, at = '$') {
  if (actual === null && NULLABLE.has(at)) return;
  if (Array.isArray(example)) {
    expect(Array.isArray(actual), `${at} is an array`).toBe(true);
    if (example.length) actual.forEach((v, i) => assertShape(example[0], v, `${at}[${i}]`));
    return;
  }
  if (isObj(example)) {
    expect(isObj(actual), `${at} is an object`).toBe(true);
    if (Object.keys(example).length === 0) return;
    expect(Object.keys(actual).sort(), `${at} keys`).toEqual(Object.keys(example).sort());
    Object.keys(example).forEach((k) => assertShape(example[k], actual[k], `${at}.${k}`));
    return;
  }
  if (example === null || actual === null) return;
  if (typeof example === 'number') expect(typeof actual, `${at} is a number`).toBe('number');
  if (typeof example === 'boolean') expect(typeof actual, `${at} is a boolean`).toBe('boolean');
  if (typeof example === 'string') {
    expect(typeof actual, `${at} is a string`).toBe('string');
    const options = example.split('|');
    const enumerated = options.length > 1 && !options.some((o) => ['ISO', 'url'].includes(o) || o.includes('…'));
    if (enumerated) expect(options, `${at} is one of ${example}`).toContain(actual);
  }
}

describe('workspace fixtures match the /me contracts', () => {
  const example = meExampleV2();

  it('the documented additions are what the fixtures (and the UI) rely on', () => {
    expect(SUBS).toContain('submissions: [AgentSubmission]');
    expect(SUBS).toContain('campaigns[].links: { buyer, email, sms }');
    expect(SUBS).toContain('campaigns[].submissionId');
    expect(SUBS).toContain('sponsorship: { perAgentLimit: number|null, used, reservedActive, valuePerCampaign, payable }');
    expect(SUBS).toContain('coaching: { next: Webinar|null, upcoming: [Webinar], past: [Webinar], resources: [{ title, url }] }');
    expect(SUBS).toContain('support: { email, hours }');
    expect(SUBS).toContain('`{ url, note?, confirmAuthorised: true }`');
    expect(SUBS).toContain("`{ action: 'reply', message }`");
    expect(SUBS).toContain("`{ action: 'withdraw' }`");
    expect(SUBMISSION_KEYS).toEqual(['id', 'url', 'host', 'submittedAt', 'status', 'agentStatus', 'address', 'infoRequest', 'reply', 'canReply', 'canWithdraw', 'campaign']);
    expect(WEBINAR_KEYS).toEqual(['id', 'title', 'description', 'startsAt', 'endsAt', 'timeZone', 'joinUrl', 'resources', 'recordingUrl', 'status']);
    expect(Object.keys(example).sort()).toEqual(['allocations', 'campaigns', 'coaching', 'eligibility', 'event', 'participant', 'sponsorship', 'submissions', 'support', 'synthetic']);
  });

  it.each(FIXTURE_STATES)('%s: same keys and types as the contract example', (state) => {
    const data = fx(state);
    assertShape(example, data);
    expect(Object.keys(data.event.dates.NZ).sort()).toEqual(Object.keys(data.event.dates.AU).sort());
  });

  it.each(FIXTURE_STATES)('%s: submissions are AgentSubmissions and webinars are Webinars', (state) => {
    const data = fx(state);
    for (const s of data.submissions) {
      expect(Object.keys(s)).toEqual(SUBMISSION_KEYS);
      expect(Object.keys(s.agentStatus).sort()).toEqual(['detail', 'key', 'label']);
      if (s.infoRequest) expect(Object.keys(s.infoRequest).sort()).toEqual(['at', 'message']);
      if (s.campaign) {
        expect(Object.keys(s.campaign).sort()).toEqual(['buyerUrl', 'links', 'propertyId']);
        expect(Object.keys(s.campaign.links).sort()).toEqual(['buyer', 'email', 'sms']);
      }
      expect(Number.isFinite(Date.parse(s.submittedAt))).toBe(true);
    }
    const c = data.coaching;
    for (const w of [c.next, ...c.upcoming, ...c.past].filter(Boolean)) {
      expect(Object.keys(w)).toEqual(WEBINAR_KEYS);
      expect(['upcoming', 'live', 'past']).toContain(w.status);
      expect(w.startsAt.endsWith('Z')).toBe(true);
    }
  });

  it('every fixture is synthetic and invented (the only email address is Premarket support)', () => {
    for (const state of FIXTURE_STATES) {
      const data = fx(state);
      expect(data.synthetic).toBe(true);
      expect(data.support).toEqual({ ...YOURDAY.support });
      const { support, ...rest } = data;
      expect(JSON.stringify(rest)).not.toMatch(/HPH|Mitch|Harrop|@/);
      // Listing links are on example.com; campaign prop numbers start with 0, which is never issued.
      for (const s of rest.submissions) expect(new URL(s.url).hostname).toMatch(/(^|\.)example\.com$/);
      for (const c of rest.campaigns) expect(c.links.buyer).toMatch(/\/prop0\d{9}$/);
      void support;
    }
  });

  it('the full demo: one submission in each status, AU + NZ campaigns, one upcoming and one past webinar', () => {
    const data = fx('approved');
    expect(data.submissions.map((s) => s.agentStatus.key)).toEqual([
      'received', 'importing', 'needs_info', 'awaiting_approval', 'reserved', 'waitlisted', 'ready', 'ready', 'duplicate',
    ]);
    expect(data.submissions.find((s) => s.status === 'needs_info').infoRequest.message).toMatch(/auction date/);
    expect(data.campaigns.map((c) => [c.country, c.currency, c.status])).toEqual([['AU', 'AUD', 'live'], ['NZ', 'NZD', 'live']]);
    expect(data.coaching.upcoming).toHaveLength(1);
    expect(data.coaching.past).toHaveLength(1);
    expect(data.coaching.past[0].recordingUrl).toMatch(/^https:/);
    expect(data.sponsorship.perAgentLimit).toBeNull();
  });

  it('?fixture=1 is the full demo; unknown values are not fixtures', () => {
    expect(fixtureStateFor('1')).toBe('approved');
    expect(fixtureStateFor('applied')).toBe('applied');
    expect(fixtureStateFor('reserved')).toBeNull();
    expect(fixtureStateFor(undefined)).toBeNull();
    expect(fx('nonsense').participant).toBeNull();
  });
});

/* ───────────── which screen ───────────── */

describe('workspaceState and the steps', () => {
  const expected = {
    none: 'none', applied: 'applied', waitlisted: 'waitlisted', declined: 'declined', withdrawn: 'withdrawn', removed: 'removed',
    approved: 'approved', 'approved-new': 'approved', 'approved-nz': 'approved',
  };
  it.each(Object.entries(expected))('fixture %s -> %s', (state, want) => {
    expect(W.workspaceState(fx(state))).toBe(want);
  });
  it('null / missing payloads and unknown statuses are safe', () => {
    expect(W.workspaceState(null)).toBe('none');
    expect(W.workspaceState({ participant: { status: 'something-new' } })).toBe('applied');
  });
  it('the step follows the agent’s progress', () => {
    expect(W.currentStep('applied')).toBe(1);
    expect(W.currentStep('approved', fx('approved-new'))).toBe(2);
    expect(W.currentStep('approved', { submissions: [{ status: 'importing' }], campaigns: [] })).toBe(3);
    expect(W.currentStep('approved', { submissions: [{ status: 'withdrawn' }], campaigns: [] })).toBe(2);
    expect(W.currentStep('approved', fx('approved'))).toBe(4);
    expect(W.currentStep('declined')).toBeNull();
  });
});

/* ───────────── links, time, figures ───────────── */

describe('links', () => {
  it('campaign report and buyer page links', () => {
    expect(W.campaignHref('p_1/x')).toBe('/dashboard/property/p_1%2Fx');
    expect(W.safeCampaignUrl('/find-property?propertyId=p_1')).toBe('/find-property?propertyId=p_1');
    expect(W.safeCampaignUrl('//evil.example')).toBeNull();
    expect(W.safeCampaignUrl('https://evil.example')).toBeNull();
  });
  it('only https (or http on localhost) absolute links are ever shown or opened', () => {
    expect(W.safeLink('https://premarket.homes/prop1234567890e')).toBe('https://premarket.homes/prop1234567890e');
    expect(W.safeLink('http://localhost:3000/prop1234567890')).toBe('http://localhost:3000/prop1234567890');
    expect(W.safeLink('http://premarket.homes/x')).toBeNull();
    expect(W.safeLink('javascript:alert(1)')).toBeNull();
    expect(W.safeLink('https://user:pw@example.com/')).toBeNull();
    expect(W.campaignLinks({ links: { buyer: 'https://a.example/x', email: 'javascript:x', sms: null } })).toEqual({ buyer: 'https://a.example/x', email: null, sms: null });
    expect(W.submissionUrl('s/1')).toBe(`/api/events/${YOURDAY.id}/submissions/s%2F1`);
  });
});

describe('dates in the agent’s country time zone', () => {
  it('Australia: Sydney time; New Zealand: Auckland time (daylight saving in February)', () => {
    expect(W.formatLocalDateTime('2027-02-19T06:00:00Z', 'AU')).toMatch(/19 Feb 2027.*5:00 pm AEDT/);
    expect(W.formatLocalDateTime('2027-02-19T06:00:00Z', 'NZ')).toMatch(/19 Feb 2027.*7:00 pm NZDT/);
  });
  it('standard time in July, and the calendar day can differ between the two countries', () => {
    expect(W.formatLocalDateTime('2027-07-19T06:00:00Z', 'AU')).toMatch(/4:00 pm AEST/);
    expect(W.formatLocalDateTime('2027-07-19T06:00:00Z', 'NZ')).toMatch(/6:00 pm NZST/);
    expect(W.formatLocalDate('2027-02-19T12:30:00Z', 'AU')).toBe('19 Feb 2027');
    expect(W.formatLocalDate('2027-02-19T12:30:00Z', 'NZ')).toBe('20 Feb 2027');
  });
  it('unknown country is Australia; bad input is null', () => {
    expect(W.formatLocalDateTime('2027-02-19T06:00:00Z', undefined)).toContain('AEDT');
    expect(W.formatLocalDateTime('not a date', 'AU')).toBeNull();
    expect(W.formatLocalDateTime(null, 'AU')).toBeNull();
  });
});

describe('dates and figures', () => {
  it('placeholder dates are never shown as dates', () => {
    expect(W.eventDatesView(fx('approved').event, 'AU')).toEqual({ confirmed: false, rows: [] });
    expect(W.eventDatesView(null, 'AU').confirmed).toBe(false);
  });
  it('confirmed dates for the agent’s own country', () => {
    const event = { ...fx('approved').event, datesPlaceholder: false, dates: { AU: { registrationOpens: '2027-02-01', yourDay: '2027-03-20' }, NZ: { yourDay: '2027-03-27' } } };
    expect(W.eventDatesView(event, 'AU').rows.map((r) => r.key)).toEqual(['registrationOpens', 'yourDay']);
    expect(W.eventDatesView(event, 'NZ').rows[0].value).toMatch(/27 March 2027/);
  });
  it('value A$199, pay $0, no per-agent limit', () => {
    expect(W.sponsorshipFigures(fx('approved'))).toMatchObject({ value: 'A$199', payable: '$0', limit: null, limitLabel: 'No limit', used: 2, reservedActive: 1 });
    expect(W.sponsorshipFigures(null)).toMatchObject({ value: 'A$199', payable: '$0', limit: null });
    // An older payload's `limit` is still read.
    expect(W.sponsorshipFigures({ sponsorship: { limit: 3, used: 1 } })).toMatchObject({ limit: 3, limitLabel: '3', used: 1 });
    expect(W.placesLine(fx('approved').event)).toBe('37 of 100 sponsored places remaining');
    expect(W.placesLine({ placesRemaining: 0, sponsorship: { cap: 100 } })).toMatch(/All 100/);
    expect(W.placesLine({})).toBeNull();
  });
  it('campaign payable in its own currency', () => {
    expect(W.campaignPayable({ currency: 'AUD', country: 'AU' })).toBe('A$0');
    expect(W.campaignPayable({ currency: 'NZD', country: 'NZ' })).toBe('NZ$0');
  });
});

/* ───────────── rendered screens ───────────── */

describe('no reserve, countdown or create-campaign UI anywhere', () => {
  it.each(FIXTURE_STATES)('%s', (state) => {
    const { container } = view(fx(state));
    expect(container.textContent).not.toMatch(/Reserve your sponsored|Reserve my sponsored|Create my sponsored campaign|Reserved until|minutes? left|hours? left|days? left/);
    expect(container.querySelector('a[href^="/dashboard/add"]')).toBeNull();
    expect(screen.queryByTestId('reservation-expiry')).toBeNull();
    expect(screen.queryByTestId('reservation-remaining')).toBeNull();
    expect(screen.queryByTestId('create-campaign')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Reserve/ })).toBeNull();
  });
});

describe('each screen’s key copy', () => {
  it('no application: explains and links to registration', () => {
    view(fx('none'));
    expect(screen.getByRole('heading', { name: /haven’t registered for Your Day yet/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Register for Your Day/ }).getAttribute('href')).toBe('/yourday/register');
    expect(screen.getByTestId('state-label').textContent).toMatch(/Not registered/);
    expect(screen.getByText(/submit your property links here/)).toBeTruthy();
  });

  it('no application while registration is not open: says so, no register button', () => {
    view({ ...fx('none'), eligibility: { canApply: false, reason: 'event-not-open' } });
    expect(screen.getByText(/Registration isn’t open yet/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Register for Your Day/ })).toBeNull();
  });

  it('applied: application received and what happens next (submit links once approved)', () => {
    view(fx('applied'));
    expect(screen.getByRole('heading', { name: 'Application received' })).toBeTruthy();
    expect(screen.getByText('What happens next')).toBeTruthy();
    expect(screen.getByText(/submit your property links here/)).toBeTruthy();
    expect(screen.getByText(/Harcourts Sample Office, Brisbane$/)).toBeTruthy();
    expect(screen.queryByTestId('coaching')).toBeNull();
  });

  it('waitlisted', () => {
    view(fx('waitlisted'));
    expect(screen.getByRole('heading', { name: /on the waitlist/ })).toBeTruthy();
    expect(screen.getByText(/All sponsored places are currently allocated/)).toBeTruthy();
  });

  it.each([
    ['declined', /can’t offer you a place this time/],
    ['withdrawn', /application was withdrawn/],
    ['removed', /place in Your Day 2027 has ended/],
  ])('%s: kind wording and a way to get help', (state, heading) => {
    view(fx(state));
    expect(screen.getByRole('heading', { name: heading })).toBeTruthy();
    expect(screen.getByText(/Premarket account (and campaigns )?(aren’t|isn’t) affected/)).toBeTruthy();
    expect(within(screen.getByTestId(`panel-${state}`)).getByRole('link', { name: 'Contact Premarket' }).getAttribute('href')).toBe('/contact');
  });

  it('approved: the hero says to submit a property link; the submit panel comes first', () => {
    view(fx('approved-new'));
    expect(screen.getByTestId('state-label').textContent).toMatch(/Participating/);
    expect(screen.getByTestId('hero-next-step').textContent).toMatch(/Submit the link to your property listing/);
    expect(screen.getByTestId('hero-submit').getAttribute('href')).toBe('#submit-property');
    expect(screen.getByRole('heading', { name: 'Submit your property' })).toBeTruthy();
    expect(screen.queryByTestId('submission-list')).toBeNull();
    expect(screen.queryByTestId('campaign-list')).toBeNull();
  });

  it('sponsorship card: A$199 value, $0, no per-agent limit, places remaining', () => {
    view(fx('approved'));
    const card = within(screen.getByTestId('sponsorship-card'));
    expect(card.getByText('Standard campaign value').nextSibling.textContent).toBe('A$199');
    expect(card.getByText('You pay').nextSibling.textContent).toBe('$0');
    expect(card.getByText('Properties per agent').nextSibling.textContent).toBe('No limit');
    expect(card.getByText('Sponsored campaigns created').nextSibling.textContent).toBe('2');
    expect(card.getByText('37 of 100 sponsored places remaining')).toBeTruthy();
  });

  it('How Your Day works: four managed steps, the current one marked', () => {
    view(fx('approved-new'));
    const how = within(screen.getByTestId('how-it-works'));
    expect(how.getAllByRole('listitem')).toHaveLength(4);
    expect(how.getByText('Submit your property link').closest('li').getAttribute('aria-current')).toBe('step');
    cleanup();
    view(fx('approved'));
    expect(within(screen.getByTestId('how-it-works')).getByText('Share and follow').closest('li').getAttribute('aria-current')).toBe('step');
  });

  it('dates to be confirmed, then confirmed dates', () => {
    const data = fx('approved');
    view(data);
    expect(within(screen.getByTestId('key-dates')).getByText('Dates to be confirmed')).toBeTruthy();
    cleanup();
    view({ ...data, event: { ...data.event, datesPlaceholder: false } });
    expect(within(screen.getByTestId('key-dates')).getByText(/20 March 2027/)).toBeTruthy();
  });

  it('support contact from /me (else the event definition)', () => {
    view(fx('approved'));
    const support = within(screen.getByTestId('support-card'));
    expect(support.getByTestId('support-email').getAttribute('href')).toBe(`mailto:${YOURDAY.support.email}?subject=Your%20Day%202027`);
    expect(support.getByTestId('support-hours').textContent).toBe(YOURDAY.support.hours);
    expect(W.supportView({ support: { email: 'help@example.com', hours: 'Weekdays' } })).toEqual({ email: 'help@example.com', hours: 'Weekdays' });
    expect(W.supportView({ support: { email: 'javascript:x' } }).email).toBe(YOURDAY.support.email);
  });

  it('synthetic badge only for synthetic data; the concept notice is always shown', () => {
    view(fx('approved'));
    expect(screen.getByTestId('synthetic-badge').textContent).toBe('Synthetic demonstration data');
    expect(screen.getAllByText(YOURDAY.conceptNotice).length).toBeGreaterThan(0);
    cleanup();
    view({ ...fx('approved'), synthetic: false });
    expect(screen.queryByTestId('synthetic-badge')).toBeNull();
  });
});

/* ───────────── My properties ───────────── */

describe('My properties', () => {
  const LABELS = ['Received', 'Importing', 'Additional information required', 'Awaiting sponsorship approval', 'Sponsorship reserved', 'Waitlisted', 'Campaign ready', 'Campaign ready', 'Already submitted'];

  it('every status with its label, detail, link, address and date', () => {
    view(fx('approved'));
    const items = screen.getAllByTestId('submission-item');
    expect(items.map((i) => within(i).getByTestId('submission-status').textContent)).toEqual(LABELS);
    expect(screen.getByText('9 properties submitted')).toBeTruthy();
    const received = within(items[0]);
    expect(received.getByText('Address to be confirmed')).toBeTruthy();
    expect(received.getByTestId('submission-detail').textContent).toMatch(/We have your property link/);
    const link = received.getByTestId('submission-link');
    expect(link.getAttribute('href')).toBe('https://office.example.com/listing/21-placeholder-place');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(received.getByText('Submitted 16 Feb 2027')).toBeTruthy(); // 23:35 UTC on the 15th = 16 Feb in Sydney
    expect(within(items[3]).getByText('48 Mock Terrace, Sample Hill QLD 4002')).toBeTruthy();
  });

  it('readiness steps for properties still being prepared; none for closed ones', () => {
    view(fx('approved'));
    const steps = screen.getAllByTestId('submission-item').map((i) => i.querySelector('[data-testid="submission-readiness"]')?.getAttribute('data-step') || null);
    expect(steps).toEqual(['1', '1', '2', '3', '3', '3', '4', '4', null]);
  });

  it('needs_info: the team’s message and a reply box', () => {
    view(fx('approved'));
    const item = within(screen.getAllByTestId('submission-item')[2]);
    expect(item.getByTestId('info-request').textContent).toMatch(/Message from the Premarket team.*Could you confirm the auction date/);
    expect(item.getByLabelText('Your reply').tagName).toBe('TEXTAREA');
    expect(screen.getAllByTestId('reply-form')).toHaveLength(1);
  });

  it('withdraw only while the property may still become a campaign; ready ones link to the report', () => {
    view(fx('approved'));
    const items = screen.getAllByTestId('submission-item');
    const canWithdraw = items.map((i) => !!within(i).queryByRole('button', { name: /^Withdraw/ }));
    expect(canWithdraw).toEqual([true, true, true, true, true, true, false, false, false]);
    const ready = within(items[6]);
    expect(ready.getByRole('link', { name: /Campaign report/ }).getAttribute('href')).toBe('/dashboard/property/p_demo_yourday_au');
    expect(ready.getByRole('link', { name: /Buyer page/ }).getAttribute('href')).toBe('https://premarket.homes/prop0000000101');
    expect(ready.getByRole('link', { name: 'Links and CRM wording' }).getAttribute('href')).toBe('#campaign-p_demo_yourday_au');
  });

  it('unsafe listing links are shown as text, never as links', () => {
    const data = fx('approved');
    data.submissions = [{ ...data.submissions[0], url: 'javascript:alert(1)', host: 'evil' }];
    view(data);
    expect(screen.queryByTestId('submission-link')).toBeNull();
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
  });

  it('reply: checked before sending, then onAct(id, "reply", { message }) and a confirmation', async () => {
    const onAct = vi.fn().mockResolvedValue(W.actionOutcome('reply', 200, {}));
    view(fx('approved'), { onAct });
    const item = within(screen.getAllByTestId('submission-item')[2]);
    fireEvent.click(item.getByRole('button', { name: /Send reply/ }));
    expect(onAct).not.toHaveBeenCalled();
    expect(item.getByText('Write your reply first.')).toBeTruthy();
    expect(document.activeElement).toBe(item.getByLabelText('Your reply'));
    fireEvent.change(item.getByLabelText('Your reply'), { target: { value: '  Auction is 20 March at 10 am.  ' } });
    fireEvent.click(item.getByRole('button', { name: /Send reply/ }));
    await waitFor(() => expect(item.getByTestId('submission-notice').textContent).toMatch(/Reply sent/));
    expect(onAct).toHaveBeenCalledWith('s_demo_needs_info', 'reply', { message: 'Auction is 20 March at 10 am.' });
    expect(item.getByLabelText('Your reply').value).toBe('');
  });

  it('withdraw: asks first (focus on "Keep it"), can be cancelled, then onAct(id, "withdraw")', async () => {
    const onAct = vi.fn().mockResolvedValue(W.actionOutcome('withdraw', 200, {}));
    view(fx('approved'), { onAct });
    const item = within(screen.getAllByTestId('submission-item')[0]);
    fireEvent.click(item.getByRole('button', { name: /^Withdraw/ }));
    expect(item.getByTestId('withdraw-confirm').textContent).toMatch(/Withdraw this property\?/);
    expect(document.activeElement).toBe(item.getByRole('button', { name: 'Keep it' }));
    fireEvent.click(item.getByRole('button', { name: 'Keep it' }));
    expect(item.queryByTestId('withdraw-confirm')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(item.getByRole('button', { name: /^Withdraw/ })));
    expect(onAct).not.toHaveBeenCalled();
    fireEvent.click(item.getByRole('button', { name: /^Withdraw/ }));
    fireEvent.click(item.getByRole('button', { name: 'Yes, withdraw' }));
    await waitFor(() => expect(item.getByTestId('submission-notice').textContent).toMatch(/Property withdrawn/));
    expect(onAct).toHaveBeenCalledWith('s_demo_received', 'withdraw', {});
  });

  it('action outcomes', () => {
    expect(W.actionOutcome('withdraw', 409, {}).notice.title).toMatch(/can’t be withdrawn now/);
    expect(W.actionOutcome('reply', 409, {}).notice.title).toMatch(/no longer needs a reply/);
    expect(W.actionOutcome('reply', 0, null).notice.title).toMatch(/couldn’t reach Premarket/);
    expect(W.actionOutcome('withdraw', 500, {}).notice.title).toMatch(/couldn’t withdraw/);
    expect(W.buildReplyBody('  hi  ')).toEqual({ action: 'reply', message: 'hi' });
    expect(W.WITHDRAW_BODY).toEqual({ action: 'withdraw' });
    expect(W.validateReply('x'.repeat(W.MAX_REPLY + 1))).toMatch(/under/);
  });

  it('fixture simulation: reply moves to review, withdraw closes, nothing else is possible', () => {
    const data = fx('approved');
    const r = fixtureAction(data, 's_demo_needs_info', { action: 'reply', message: 'Done' }, { nowMs: NOW });
    expect(r.status).toBe(200);
    const after = r.data.submissions.find((s) => s.id === 's_demo_needs_info');
    expect(after).toMatchObject({ status: 'review', canReply: false, reply: { message: 'Done' } });
    expect(fixtureAction(data, CAMPAIGN_AU_SUB, { action: 'withdraw' }).status).toBe(409);
    expect(fixtureAction(data, 'nope', { action: 'withdraw' }).status).toBe(404);
    const w = fixtureAction(data, 's_demo_reserved', { action: 'withdraw' });
    expect(w.data.submissions.find((s) => s.id === 's_demo_reserved')).toMatchObject({ status: 'withdrawn', canWithdraw: false });
    expect(fixtureSubmit(data, { url: data.submissions[0].url }).body.existing).toBe(true);
  });
});
const CAMPAIGN_AU_SUB = 's_demo_ready_au';

/* ───────────── campaigns ───────────── */

describe('active campaigns', () => {
  const cards = () => screen.getAllByTestId('campaign-card');

  it('counts, status, country, payable in the campaign’s own currency, report link', () => {
    view(fx('approved'));
    const [au, nz] = cards().map((c) => within(c));
    expect(au.getByText('14 Sample Street, Example Heights QLD 4000')).toBeTruthy();
    expect(au.getByText('Live')).toBeTruthy();
    expect(au.getByText('Australia')).toBeTruthy();
    expect(au.getByTestId('campaign-payable').textContent).toMatch(/Sponsored · A\$0 payable/);
    expect(nz.getByText('New Zealand')).toBeTruthy();
    expect(nz.getByTestId('campaign-payable').textContent).toMatch(/Sponsored · NZ\$0 payable/);
    const metrics = within(au.getByTestId('campaign-metrics'));
    expect(metrics.getByText('Views').nextSibling.textContent).toBe('412');
    expect(metrics.getByText('Genuine price opinions').nextSibling.textContent).toBe('23');
    expect(metrics.getByText('Registered buyers').nextSibling.textContent).toBe('6');
    expect(au.getByRole('link', { name: /Campaign report/ }).getAttribute('href')).toBe('/dashboard/property/p_demo_yourday_au');
    expect(au.getByRole('link', { name: /Open buyer page/ }).getAttribute('href')).toBe('https://premarket.homes/prop0000000101');
    expect(cards()[0].id).toBe('campaign-p_demo_yourday_au');
  });

  it('Buyer page, Email and SMS links, each with a copy button that announces the result', async () => {
    view(fx('approved'));
    const au = within(cards()[0]);
    expect(au.getByTestId('campaign-link-buyer').textContent).toMatch(/premarket\.homes\/prop0000000101(?!e|s)/);
    expect(au.getByTestId('campaign-link-email').textContent).toMatch(/premarket\.homes\/prop0000000101e/);
    expect(au.getByTestId('campaign-link-sms').textContent).toMatch(/premarket\.homes\/prop0000000101s/);
    fireEvent.click(au.getByRole('button', { name: 'Copy Email link' }));
    await waitFor(() => expect(au.getByTestId('copy-status').textContent).toBe('Email link copied. Use it in your CRM email.'));
    expect(writeText).toHaveBeenCalledWith('https://premarket.homes/prop0000000101e');
    expect(au.getByTestId('copy-status').getAttribute('aria-live')).toBe('polite');
    fireEvent.click(au.getByRole('button', { name: 'Copy SMS link' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('https://premarket.homes/prop0000000101s'));
    fireEvent.click(au.getByRole('button', { name: 'Copy Buyer page' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('https://premarket.homes/prop0000000101'));
  });

  it('copying blocked by the browser says so', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    view(fx('approved'));
    const au = within(cards()[0]);
    fireEvent.click(au.getByRole('button', { name: 'Copy SMS link' }));
    await waitFor(() => expect(au.getByTestId('copy-status').textContent).toMatch(/blocked copying/));
  });

  it('QR code: the event share panel with the campaign’s own link (no lookup)', () => {
    view(fx('approved'));
    const au = within(cards()[0]);
    const toggle = au.getByTestId('share-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(au.getByTestId('event-share-link').textContent).toBe('premarket.homes/prop0000000101');
    expect(au.getByTestId('event-qr-card')).toBeTruthy();
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });

  it('CRM wording: SMS and email to copy, the tips, and the consent note', async () => {
    view(fx('approved'));
    const au = within(cards()[0]);
    fireEvent.click(au.getByTestId('crm-toggle'));
    const crm = within(au.getByTestId('crm-guidance'));
    const expected = crmMessages({
      address: '14 Sample Street, Example Heights QLD 4000',
      links: { email: 'https://premarket.homes/prop0000000101e', sms: 'https://premarket.homes/prop0000000101s' },
      agentName: 'Sam Sample',
    });
    expect(crm.getByLabelText('SMS').value).toBe(expected.sms);
    expect(crm.getByLabelText('SMS').value).toMatch(/Sam Sample.*prop0000000101s.*Reply STOP to opt out\./);
    expect(crm.getByLabelText('Email subject').value).toBe(expected.emailSubject);
    expect(crm.getByLabelText('Email').value).toBe(expected.emailBody);
    expect(crm.getByLabelText('Email').value).toContain('https://premarket.homes/prop0000000101e');
    expect(crm.getAllByRole('listitem').map((li) => li.textContent.trim())).toEqual([...CRM_TIPS]);
    expect(crm.getByTestId('crm-consent-note').textContent).toMatch(/Premarket never contacts your database.*your own CRM.*your own marketing consent obligations/);
    fireEvent.click(crm.getByRole('button', { name: 'Copy SMS wording' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expected.sms));
    fireEvent.click(crm.getByRole('button', { name: 'Copy email wording' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(expected.emailBody));
    expect(au.getByTestId('copy-status').textContent).toBe('Email wording copied.');
  });

  it('a campaign that isn’t live: no sharing links, QR or CRM wording', () => {
    const data = fx('approved');
    data.campaigns = [{ ...data.campaigns[1], status: 'sold' }];
    view(data);
    const nz = within(cards()[0]);
    expect(nz.getByText('Sold')).toBeTruthy();
    expect(nz.queryByTestId('campaign-links')).toBeNull();
    expect(nz.queryByTestId('share-toggle')).toBeNull();
    expect(nz.queryByTestId('crm-toggle')).toBeNull();
    expect(nz.getByRole('link', { name: /Campaign report/ })).toBeTruthy();
  });

  it('shows counts only: nothing outside the three metrics is rendered, and no HPH figures', () => {
    const data = fx('approved');
    data.campaigns[0] = { ...data.campaigns[0], metrics: { ...data.campaigns[0].metrics, buyerEmail: 'buyer@example.com' }, buyers: [{ name: 'Jane Buyer', phone: '0400 000 000' }] };
    const { container } = view(data);
    fireEvent.click(within(cards()[0]).getByTestId('crm-toggle'));
    expect(container.textContent).not.toMatch(/buyer@example\.com|Jane Buyer|0400 000 000/);
    // No HPH pricing or wording. (A$199 is the Your Day standard campaign value, so a bare "$199" is still never shown.)
    expect(container.textContent).not.toMatch(/HPH|\$349|(^|[^A])\$199/);
    for (const t of container.querySelectorAll('textarea')) expect(t.value).not.toMatch(/HPH|\$349|\$199|\$/);
  });
});

/* ───────────── coaching ───────────── */

describe('coaching times', () => {
  const FEB = { startsAt: '2027-02-19T01:30:00Z', endsAt: '2027-02-19T02:15:00Z' };
  const JULY = { startsAt: '2027-07-20T02:30:00Z' };
  const t = (w, viewerTimeZone) => W.webinarTimes(w, { viewerTimeZone });

  it('a Brisbane viewer: local time with its abbreviation, plus Sydney (daylight saving) and Auckland', () => {
    const r = t(FEB, 'Australia/Brisbane');
    expect(r.local.text).toBe('Fri, 19 Feb 2027, 11:30 am AEST');
    expect(r.local.end).toBe('12:15 pm AEST');
    expect(r.others).toEqual([{ label: 'Sydney', text: '12:30 pm AEDT' }, { label: 'Auckland', text: '2:30 pm NZDT' }]);
  });
  it('a Sydney viewer and an Auckland viewer', () => {
    expect(t(FEB, 'Australia/Sydney').local.text).toBe('Fri, 19 Feb 2027, 12:30 pm AEDT');
    expect(t(FEB, 'Australia/Sydney').others).toEqual([{ label: 'Brisbane', text: '11:30 am AEST' }, { label: 'Auckland', text: '2:30 pm NZDT' }]);
    expect(t(FEB, 'Pacific/Auckland').local.text).toBe('Fri, 19 Feb 2027, 2:30 pm NZDT');
    expect(t(FEB, 'Pacific/Auckland').others).toEqual([{ label: 'Brisbane', text: '11:30 am AEST' }, { label: 'Sydney', text: '12:30 pm AEDT' }]);
  });
  it('in winter Brisbane and Sydney agree and are shown once; NZ is on standard time', () => {
    expect(t(JULY, 'Pacific/Auckland').others).toEqual([{ label: 'Brisbane/Sydney', text: '12:30 pm AEST' }]);
    expect(t(JULY, 'Pacific/Auckland').local.text).toMatch(/2:30 pm NZST$/);
    expect(t(JULY, 'Australia/Sydney').others).toEqual([{ label: 'Auckland', text: '2:30 pm NZST' }]);
  });
  it('a viewer elsewhere sees all three, with the day when it differs', () => {
    expect(t(FEB, 'Australia/Perth').local.text).toBe('Fri, 19 Feb 2027, 9:30 am AWST');
    expect(t(FEB, 'Australia/Perth').others.map((o) => o.label)).toEqual(['Brisbane', 'Sydney', 'Auckland']);
    const london = t({ startsAt: '2027-02-18T22:00:00Z' }, 'Europe/London');
    expect(london.local.text).toBe('Thu, 18 Feb 2027, 10:00 pm GMT');
    expect(london.others[0]).toEqual({ label: 'Brisbane', text: 'Fri, 19 Feb, 8:00 am AEST' });
  });
  it('an invalid viewer time zone falls back to Brisbane; no start means no time', () => {
    expect(t(FEB, 'Not/AZone').local.timeZone).toBe('Australia/Brisbane');
    expect(t({ startsAt: null }, 'Australia/Brisbane')).toBeNull();
  });
  it('coachingView: next, the rest of the upcoming list, past newest first, https links only', () => {
    const c = W.coachingView({
      next: null,
      upcoming: [{ id: 'b', title: 'B', startsAt: '2027-03-02T01:30:00Z' }, { id: 'a', title: 'A', startsAt: '2027-02-23T01:30:00Z', joinUrl: 'javascript:x' }],
      past: [{ id: 'p1', title: 'P1', startsAt: '2027-01-01T01:30:00Z' }, { id: 'p2', title: 'P2', startsAt: '2027-02-01T01:30:00Z', recordingUrl: 'https://example.com/r' }],
      resources: [{ title: 'Guide', url: 'https://example.com/g' }, { title: 'Bad', url: 'data:x' }],
    }, NOW);
    expect(c.next.id).toBe('a');
    expect(c.next.joinUrl).toBeNull();
    expect(c.upcoming.map((w) => w.id)).toEqual(['b']);
    expect(c.past.map((w) => w.id)).toEqual(['p2', 'p1']);
    expect(c.resources).toEqual([{ title: 'Guide', url: 'https://example.com/g' }]);
    expect(W.coachingView(null).empty).toBe(true);
    // Live while it's on.
    expect(W.coachingView({ next: { id: 'x', title: 'X', startsAt: '2027-02-16T00:00:00Z', endsAt: '2027-02-16T01:00:00Z' } }, NOW + 60000).next.live).toBe(true);
  });
});

describe('coaching & support panel', () => {
  it('the next webinar, prominently: title, description, Brisbane viewer time, other zones, join link', () => {
    view(fx('approved'));
    const next = within(screen.getByTestId('next-webinar'));
    expect(next.getByText('Next webinar')).toBeTruthy();
    expect(next.getByRole('heading', { name: /Your Day kick-off/ })).toBeTruthy();
    expect(next.getByText(/45-minute live session/)).toBeTruthy();
    expect(next.getByTestId('webinar-local-time').textContent).toBe('Fri, 19 Feb 2027, 11:30 am AEST · 45 min');
    expect(next.getByTestId('webinar-other-times').textContent).toBe('Sydney 12:30 pm AEDTAuckland 2:30 pm NZDT');
    const join = next.getByTestId('webinar-join');
    expect(join.getAttribute('href')).toBe('https://example.com/yourday-coaching/join');
    expect(join.getAttribute('target')).toBe('_blank');
    expect(next.getByText('Session slides (sample)').closest('a').getAttribute('href')).toBe('https://example.com/yourday-coaching/slides');
  });

  it('an Auckland viewer sees NZDT first, then Brisbane and Sydney', () => {
    view(fx('approved-nz'), { timeZone: 'Pacific/Auckland' });
    const next = within(screen.getByTestId('next-webinar'));
    expect(next.getByTestId('webinar-local-time').textContent).toMatch(/^Fri, 19 Feb 2027, 2:30 pm NZDT/);
    expect(next.getByTestId('webinar-other-times').textContent).toBe('Brisbane 11:30 am AESTSydney 12:30 pm AEDT');
  });

  it('no join link when the webinar has none', () => {
    const data = fx('approved');
    data.coaching = { ...data.coaching, next: { ...data.coaching.next, joinUrl: null } };
    view(data);
    expect(screen.queryByTestId('webinar-join')).toBeNull();
  });

  it('Add to calendar: a .ics download made in the browser, and a Google Calendar link', async () => {
    const blobs = [];
    const clicked = [];
    URL.createObjectURL = vi.fn((b) => { blobs.push(b); return 'blob:yourday-test'; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { clicked.push({ href: this.getAttribute('href'), download: this.download }); });
    view(fx('approved'));
    const next = within(screen.getByTestId('next-webinar'));
    fireEvent.click(next.getByTestId('webinar-ics'));
    expect(clicked).toEqual([{ href: 'blob:yourday-test', download: 'your-day-coaching-2027-02-19.ics' }]);
    expect(blobs[0].type).toBe('text/calendar;charset=utf-8');
    const ics = await blobs[0].text();
    expect(ics).toContain('DTSTART:20270219T013000Z\r\n');
    expect(ics).toContain('DTEND:20270219T021500Z\r\n');
    expect(screen.getByTestId('calendar-status').textContent).toMatch(/Calendar file downloaded/);
    const google = new URL(next.getByTestId('webinar-google').getAttribute('href'));
    expect(google.hostname).toBe('calendar.google.com');
    expect(google.searchParams.get('dates')).toBe('20270219T013000Z/20270219T021500Z');
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });

  it('past sessions with recordings, and resources', () => {
    view(fx('approved'));
    const past = within(screen.getByTestId('past-webinars'));
    expect(past.getByText('Introducing Your Day 2027')).toBeTruthy();
    expect(past.getByText('Tue, 9 Feb 2027')).toBeTruthy();
    expect(past.getByTestId('webinar-recording').getAttribute('href')).toBe('https://example.com/yourday-coaching/recording-intro');
    const resources = within(screen.getByTestId('coaching-resources'));
    expect(resources.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      'https://example.com/yourday/agent-guide', 'https://example.com/yourday/vendor-conversations',
    ]);
  });

  it('nothing scheduled yet: says so', () => {
    view({ ...fx('approved'), coaching: { next: null, upcoming: [], past: [], resources: [] } });
    expect(screen.getByTestId('no-webinars').textContent).toMatch(/next coaching session will appear here/);
  });
});

/* ───────────── container: auth, /me, actions ───────────── */

const ME = `/api/events/${YOURDAY.id}/me`;
const action = (id) => `/api/events/${YOURDAY.id}/submissions/${id}`;

function serve({ me, act }) {
  mocks.authFetch.mockImplementation(async (url, opts = {}) => {
    if (url === ME) return res(200, me);
    if (url.startsWith(`/api/events/${YOURDAY.id}/submissions/`) && opts.method === 'POST') {
      if (act === 'offline') throw new TypeError('Failed to fetch');
      return res(act.status, act.body);
    }
    return res(404, {});
  });
}

describe('YourDayWorkspaceClient', () => {
  it('signed out: sends to the Your Day sign-in (which returns to the workspace by default), no API call', async () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(h(YourDayWorkspaceClient));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/yourday/sign-in'));
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });

  it('signing out of the workspace returns to the Your Day landing page, not a login page', async () => {
    mocks.authFetch.mockResolvedValue(res(200, fx('approved', Date.now())));
    const { rerender } = render(h(YourDayWorkspaceClient));
    await screen.findByRole('heading', { name: 'Submit your property' });
    fireEvent.click(screen.getByRole('button', { name: /Sign out/ }));
    expect(mocks.signOut).toHaveBeenCalledWith({ redirectTo: '/yourday' });
    // The session ends: the sign-in guard must not fire on the way out.
    authState = { user: null, loading: false, signOut: mocks.signOut };
    rerender(h(YourDayWorkspaceClient));
    await new Promise((r) => setTimeout(r, 20));
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('a roster-prepared agent who has not activated goes to activation', async () => {
    mocks.authFetch.mockResolvedValue(res(200, { ...fx('approved', Date.now()), participant: { ...fx('approved', Date.now()).participant, status: 'invited' } }));
    render(h(YourDayWorkspaceClient));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/yourday/activate'));
  });

  it('waits for auth before doing anything', () => {
    authState = { user: null, loading: true, signOut: mocks.signOut };
    render(h(YourDayWorkspaceClient));
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toMatch(/Loading/);
  });

  it('signed in: reads /me with the token-carrying fetch and renders it; CRM wording is signed with the agent’s name', async () => {
    serve({ me: { ...fx('approved', Date.now()), synthetic: false } });
    render(h(YourDayWorkspaceClient, { timeZone: 'Australia/Brisbane' }));
    expect(await screen.findByRole('heading', { name: 'Submit your property' })).toBeTruthy();
    expect(mocks.authFetch).toHaveBeenCalledWith(ME, { cache: 'no-store' });
    expect(screen.queryByTestId('synthetic-badge')).toBeNull();
    fireEvent.click(within(screen.getAllByTestId('campaign-card')[0]).getByTestId('crm-toggle'));
    expect(screen.getByLabelText('SMS').value).toMatch(/^Hi, it's Alex Agent\./);
  });

  it('a /me failure offers a retry', async () => {
    mocks.authFetch.mockResolvedValueOnce(res(500, {})).mockResolvedValueOnce(res(200, fx('applied', Date.now())));
    render(h(YourDayWorkspaceClient));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Application received' })).toBeTruthy();
  });

  it('/me 404 (events off on the server): not available', async () => {
    mocks.authFetch.mockResolvedValue(res(404, { error: 'Not found' }));
    render(h(YourDayWorkspaceClient));
    expect(await screen.findByRole('heading', { name: /isn’t available here/ })).toBeTruthy();
  });

  it('reply: POST { action: "reply", message } to the submission, then /me is read again', async () => {
    serve({ me: fx('approved', Date.now()), act: { status: 200, body: { submission: {} } } });
    render(h(YourDayWorkspaceClient));
    await screen.findByRole('heading', { name: 'Submit your property' });
    fireEvent.change(screen.getByLabelText('Your reply'), { target: { value: 'Auction 20 March, 10 am' } });
    fireEvent.click(screen.getByRole('button', { name: /Send reply/ }));
    await waitFor(() => expect(screen.getByTestId('submission-notice').textContent).toMatch(/Reply sent/));
    const call = mocks.authFetch.mock.calls.find(([u]) => u === action('s_demo_needs_info'));
    expect(call[1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(call[1].body)).toEqual({ action: 'reply', message: 'Auction 20 March, 10 am' });
    await waitFor(() => expect(mocks.authFetch.mock.calls.filter(([u]) => u === ME)).toHaveLength(2));
  });

  it('withdraw: POST { action: "withdraw" }; a refusal is explained kindly', async () => {
    serve({ me: fx('approved', Date.now()), act: { status: 409, body: { error: 'server text', reason: 'invalid-state' } } });
    render(h(YourDayWorkspaceClient));
    await screen.findByRole('heading', { name: 'Submit your property' });
    const item = within(screen.getAllByTestId('submission-item')[4]);
    fireEvent.click(item.getByRole('button', { name: /^Withdraw/ }));
    fireEvent.click(item.getByRole('button', { name: 'Yes, withdraw' }));
    await waitFor(() => expect(item.getByTestId('submission-notice').textContent).toMatch(/can’t be withdrawn now/));
    expect(item.getByTestId('submission-notice').textContent).not.toMatch(/server text/);
    const call = mocks.authFetch.mock.calls.find(([u]) => u === action('s_demo_reserved'));
    expect(JSON.parse(call[1].body)).toEqual({ action: 'withdraw' });
  });

  it('fixture mode: reply and withdraw are simulated with no network', async () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(h(YourDayWorkspaceClient, { fixture: fx('approved'), initialNowMs: NOW, timeZone: 'Australia/Brisbane' }));
    fireEvent.change(screen.getByLabelText('Your reply'), { target: { value: 'Auction 20 March' } });
    fireEvent.click(screen.getByRole('button', { name: /Send reply/ }));
    await waitFor(() => expect(screen.getAllByTestId('submission-item')[2].getAttribute('data-status')).toBe('under_review'));
    expect(within(screen.getAllByTestId('submission-item')[2]).getByTestId('sent-reply').textContent).toMatch(/Auction 20 March/);
    const first = within(screen.getAllByTestId('submission-item')[0]);
    fireEvent.click(first.getByRole('button', { name: /^Withdraw/ }));
    fireEvent.click(first.getByRole('button', { name: 'Yes, withdraw' }));
    await waitFor(() => expect(screen.getAllByTestId('submission-item')[0].getAttribute('data-status')).toBe('withdrawn'));
    expect(screen.queryAllByLabelText('SMS')).toHaveLength(0); // CRM wording stays collapsed until asked for
    expect(mocks.authFetch).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('fixture mode signs the CRM wording with the invented agent name', () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(h(YourDayWorkspaceClient, { fixture: fx('approved'), initialNowMs: NOW }));
    fireEvent.click(within(screen.getAllByTestId('campaign-card')[0]).getByTestId('crm-toggle'));
    expect(screen.getByLabelText('SMS').value).toMatch(new RegExp(`^Hi, it's ${FIXTURE_AGENT_NAME}\\.`));
  });
});

/* ───────────── page gate ───────────── */

describe('/dashboard/yourday page', () => {
  // Fixtures exist only on isolated staging (PREMARKET_STAGING=1 with its own Firebase project).
  const saved = {};
  beforeEach(() => {
    for (const k of ['PREMARKET_STAGING', 'FIREBASE_PROJECT_ID', 'FIREBASE_SERVICE_ACCOUNT']) saved[k] = process.env[k];
    process.env.PREMARKET_STAGING = '1';
    process.env.FIREBASE_PROJECT_ID = 'premarket-staging-test';
    delete process.env.FIREBASE_SERVICE_ACCOUNT;
    mocks.dashboardsOpen = true;
  });
  afterEach(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

  it('is a 404 unless NEXT_PUBLIC_EVENTS_ENABLED=1', async () => {
    delete process.env.NEXT_PUBLIC_EVENTS_ENABLED;
    await expect(YourDayWorkspacePage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_NOT_FOUND');
    process.env.NEXT_PUBLIC_EVENTS_ENABLED = 'true';
    await expect(YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: '1' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('in production ?fixture= is ignored, and the page is a 404 while the event is a private presentation', async () => {
    delete process.env.PREMARKET_STAGING;
    delete process.env.FIREBASE_PROJECT_ID; // the live project
    mocks.dashboardsOpen = false;
    await expect(YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: '1' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(YourDayWorkspacePage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_NOT_FOUND');
    // A staging flag on a deployment pointed at live data does not unlock fixtures either.
    process.env.PREMARKET_STAGING = '1';
    await expect(YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: '1' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('?fixture=1 renders the full synthetic workspace without sign-in', async () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(await YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: '1' }) }));
    expect(screen.getByRole('heading', { name: 'Submit your property' })).toBeTruthy();
    expect(screen.getAllByTestId('submission-item')).toHaveLength(9);
    expect(screen.getAllByTestId('campaign-card')).toHaveLength(2);
    expect(screen.getByTestId('next-webinar')).toBeTruthy();
    expect(screen.getByTestId('synthetic-badge')).toBeTruthy();
    expect(screen.queryByTestId('yd-sign-out')).toBeNull();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });

  it('?fixture=<state> renders that state', async () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(await YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: 'applied' }) }));
    expect(screen.getByRole('heading', { name: 'Application received' })).toBeTruthy();
  });

  it('?fixture=1&submit=<reason> previews a submit answer', async () => {
    expect(FIXTURE_SUBMIT_REASONS).toEqual(['existing', 'duplicate', 'invalid-url', 'unsupported-url', 'confirm-required', 'not-approved', 'not-activated', 'too-many']);
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(await YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: '1', submit: 'too-many' }) }));
    fireEvent.change(screen.getByLabelText('Listing link'), { target: { value: 'https://office.example.com/listing/1' } });
    fireEvent.click(screen.getByLabelText(/I’m authorised/));
    fireEvent.click(screen.getByRole('button', { name: /Submit property/ }));
    await waitFor(() => expect(screen.getByTestId('submit-outcome').textContent).toMatch(/daily limit/));
  });

  it('an unknown or retired fixture value is ignored (the real, signed-in page)', async () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(await YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: 'reserved' }) }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/yourday/sign-in'));
  });
});
