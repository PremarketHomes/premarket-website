// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';

// Your Day 2027 agent workspace (/dashboard/yourday): fixture <-> contract drift, which screen each /me payload gets,
// the reserve flow and its error reasons, the Add Campaign link (AU vs NZ), expiry times in each country's time zone,
// and the page gate (404 when events are off, sign-in redirect).

const mocks = vi.hoisted(() => ({ authFetch: vi.fn(), replace: vi.fn(), signOut: vi.fn() }));
let authState;
vi.mock('../../src/app/utils/authFetch', () => ({ authFetch: (...a) => mocks.authFetch(...a) }));
vi.mock('../../src/app/context/AuthContext', () => ({ useAuth: () => authState }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mocks.replace, push: vi.fn() }), notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('next/image', () => ({ default: ({ alt, src }) => React.createElement('img', { alt, src: typeof src === 'string' ? src : '' }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }) => React.createElement('a', { href, ...r }, children) }));

const { workspaceFixture, fixtureAfterReserve, FIXTURE_STATES, FIXTURE_RESERVE_REASONS } = await import('../../src/app/dashboard/yourday/_workspace/fixture');
const W = await import('../../src/app/dashboard/yourday/_workspace/workspace');
const { default: WorkspaceView } = await import('../../src/app/dashboard/yourday/_workspace/WorkspaceView');
const { default: YourDayWorkspaceClient } = await import('../../src/app/dashboard/yourday/_workspace/YourDayWorkspaceClient');
const { default: YourDayWorkspacePage } = await import('../../src/app/dashboard/yourday/page');
const { YOURDAY } = await import('../../src/app/utils/events/yourday');

// tests/ isn't JSX-transformed (vitest.config.mjs only transforms src/), so elements are built with createElement.
const h = React.createElement;
const NOW = Date.parse('2027-02-16T00:00:00Z');
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const fx = (state, nowMs = NOW) => workspaceFixture(state, { nowMs });
const view = (data, props = {}) => render(h(WorkspaceView, { data, now: NOW, onReserve: vi.fn(), ...props }));

beforeEach(() => {
  mocks.authFetch.mockReset();
  mocks.replace.mockReset();
  mocks.signOut.mockReset();
  authState = { user: { uid: 'agent-1' }, userData: null, loading: false, signOut: mocks.signOut };
  process.env.NEXT_PUBLIC_EVENTS_ENABLED = '1';
});
afterEach(() => {
  cleanup();
  delete process.env.NEXT_PUBLIC_EVENTS_ENABLED;
});

/* ───────────── Contract: the /me example in docs/yourday/api-contract.md ───────────── */

const CONTRACT = readFileSync(path.join(process.cwd(), 'docs/yourday/api-contract.md'), 'utf8');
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

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/**
 * Every object in `actual` has exactly the example's keys; primitive types match; enumerated example strings
 * ("live|hidden|archived|sold") are respected. An empty example object ("NZ": { }) stands for "same keys as its sibling"
 * and is checked separately. `null` in the example (or in a nullable value) matches anything.
 */
const NULLABLE = new Set(['$.participant']); // "participant": null | { … } in the contract
function assertShape(example, actual, at = '$') {
  if (actual === null && NULLABLE.has(at)) return;
  if (Array.isArray(example)) {
    expect(Array.isArray(actual), `${at} is an array`).toBe(true);
    const item = example[0];
    actual.forEach((v, i) => assertShape(item, v, `${at}[${i}]`));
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

describe('workspace fixtures match the /me contract', () => {
  const example = meExample();

  it('the contract example itself parses with the expected top-level keys', () => {
    expect(Object.keys(example).sort()).toEqual(['allocations', 'campaigns', 'eligibility', 'event', 'participant', 'sponsorship', 'synthetic']);
  });

  it.each(FIXTURE_STATES)('%s: same keys and types as the contract example', (state) => {
    const data = fx(state);
    assertShape(example, data);
    expect(Object.keys(data.event.dates.NZ).sort()).toEqual(Object.keys(data.event.dates.AU).sort());
  });

  it('every fixture is synthetic and invented', () => {
    for (const state of FIXTURE_STATES) {
      const data = fx(state);
      expect(data.synthetic).toBe(true);
      expect(JSON.stringify(data)).not.toMatch(/HPH|Mitch|Harrop|@/);
    }
  });

  it('unknown fixture states fall back to "no application"', () => {
    expect(fx('nonsense').participant).toBeNull();
    expect(fixtureAfterReserve('reserved')).toBeNull();
    expect(W.workspaceState(fixtureAfterReserve('approved', { nowMs: NOW }), NOW)).toBe('reserved');
  });
});

/* ───────────── which screen ───────────── */

describe('workspaceState', () => {
  const expected = {
    none: 'none', applied: 'applied', waitlisted: 'waitlisted', declined: 'declined', withdrawn: 'withdrawn', removed: 'removed',
    approved: 'approved', 'approved-expired': 'approved', reserved: 'reserved', 'reserved-nz': 'reserved', redeemed: 'redeemed', 'redeemed-nz': 'redeemed',
  };
  it.each(Object.entries(expected))('fixture %s -> %s', (state, want) => {
    expect(W.workspaceState(fx(state), NOW)).toBe(want);
  });

  it('a reservation past its expiry is no longer live: back to Reserve, with the lapsed note', () => {
    const data = fx('reserved');
    const later = Date.parse(data.allocations[0].expiresAt) + 1000;
    expect(W.workspaceState(data, later)).toBe('approved');
    expect(W.lapsedReservation(data.allocations, later)?.id).toBe(data.allocations[0].id);
  });

  it('campaigns present (or used >= limit) means redeemed even without a redeemed allocation', () => {
    const data = { ...fx('approved'), campaigns: fx('redeemed').campaigns };
    expect(W.workspaceState(data, NOW)).toBe('redeemed');
    expect(W.workspaceState({ ...fx('approved'), sponsorship: { ...fx('approved').sponsorship, used: 1 } }, NOW)).toBe('redeemed');
  });

  it('a second place is offered only when the per-agent limit allows it', () => {
    const data = fx('redeemed');
    expect(W.workspaceState({ ...data, sponsorship: { ...data.sponsorship, limit: 2 } }, NOW)).toBe('approved');
  });

  it('null / missing payloads and unknown statuses are safe', () => {
    expect(W.workspaceState(null)).toBe('none');
    expect(W.workspaceState({ participant: { status: 'something-new' } })).toBe('applied');
  });
});

/* ───────────── links, time, copy ───────────── */

describe('create campaign link', () => {
  it('Australia: event + allocation only', () => {
    expect(W.createCampaignHref('yourday-2027_abc_1', 'AU')).toBe('/dashboard/add?event=yourday-2027&allocation=yourday-2027_abc_1');
  });
  it('New Zealand: adds country=NZ', () => {
    expect(W.createCampaignHref('yourday-2027_abc_1', 'NZ')).toBe('/dashboard/add?event=yourday-2027&allocation=yourday-2027_abc_1&country=NZ');
  });
  it('encodes odd ids', () => {
    expect(W.createCampaignHref('a&b c', 'AU')).toBe('/dashboard/add?event=yourday-2027&allocation=a%26b+c');
  });
  it('campaign and buyer page links', () => {
    expect(W.campaignHref('p_1/x')).toBe('/dashboard/property/p_1%2Fx');
    expect(W.safeCampaignUrl('/find-property?propertyId=p_1')).toBe('/find-property?propertyId=p_1');
    expect(W.safeCampaignUrl('//evil.example')).toBeNull();
    expect(W.safeCampaignUrl('https://evil.example')).toBeNull();
  });
});

describe('expiry in the agent’s country time zone', () => {
  it('Australia: Sydney time (daylight saving in February)', () => {
    const s = W.formatLocalDateTime('2027-02-19T06:00:00Z', 'AU');
    expect(s).toContain('19 Feb 2027');
    expect(s).toContain('5:00 pm');
    expect(s).toContain('AEDT');
  });
  it('New Zealand: Auckland time (daylight saving in February)', () => {
    const s = W.formatLocalDateTime('2027-02-19T06:00:00Z', 'NZ');
    expect(s).toContain('19 Feb 2027');
    expect(s).toContain('7:00 pm');
    expect(s).toContain('NZDT');
  });
  it('standard time in July, and the calendar day can differ between the two countries', () => {
    expect(W.formatLocalDateTime('2027-07-19T06:00:00Z', 'AU')).toMatch(/4:00 pm AEST/);
    expect(W.formatLocalDateTime('2027-07-19T06:00:00Z', 'NZ')).toMatch(/6:00 pm NZST/);
    expect(W.formatLocalDate('2027-02-19T12:30:00Z', 'AU')).toBe('19 Feb 2027'); // 11:30 pm Sydney
    expect(W.formatLocalDate('2027-02-19T12:30:00Z', 'NZ')).toBe('20 Feb 2027'); // 1:30 am Auckland
  });
  it('unknown country is Australia; bad input is null', () => {
    expect(W.formatLocalDateTime('2027-02-19T06:00:00Z', undefined)).toContain('AEDT');
    expect(W.formatLocalDateTime('not a date', 'AU')).toBeNull();
    expect(W.formatLocalDateTime(null, 'AU')).toBeNull();
  });
  it('time remaining', () => {
    const at = (msLeft) => W.timeRemaining(new Date(NOW + msLeft).toISOString(), NOW);
    const H = 3600 * 1000;
    expect(at(2 * 24 * H + 5 * H + 20 * 60000)).toMatchObject({ text: '2 days 5 hours left', urgent: false });
    expect(at(24 * H)).toMatchObject({ text: '1 day left' });
    expect(at(5 * H + 1 * 60000)).toMatchObject({ text: '5 hours 1 minute left', urgent: true });
    expect(at(42 * 60000)).toMatchObject({ text: '42 minutes left', urgent: true });
    expect(at(20 * 1000)).toMatchObject({ text: 'Less than a minute left' });
    expect(at(-1)).toMatchObject({ text: 'Expired', expired: true });
    expect(W.timeRemaining(null, NOW)).toBeNull();
  });
});

describe('reserve outcomes', () => {
  it.each([
    ['cap-reached', 409, /All sponsored places are taken right now/],
    ['limit-reached', 409, /You already hold your sponsored place/],
    ['not-approved', 403, /isn’t approved yet/],
    ['event-closed', 409, /aren’t open right now/],
    ['busy', 503, /Lots of agents are reserving right now/],
  ])('%s', (reason, status, title) => {
    const o = W.reserveOutcome(status, { error: 'x', reason });
    expect(o.ok).toBe(false);
    expect(o.notice.title).toMatch(title);
  });
  it('503 without a reason reads as busy; no response reads as offline; success', () => {
    expect(W.reserveOutcome(503, null).notice.title).toMatch(/Lots of agents/);
    expect(W.reserveOutcome(0, null).notice.text).toMatch(/couldn’t reach Premarket/);
    expect(W.reserveOutcome(500, { error: 'x' }).notice.title).toMatch(/couldn’t reserve your place/);
    expect(W.reserveOutcome(201, { allocation: { id: 'a' } })).toMatchObject({ ok: true, notice: { tone: 'success' } });
  });
});

describe('dates and figures', () => {
  it('placeholder dates are never shown as dates', () => {
    expect(W.eventDatesView(fx('approved').event, 'AU')).toEqual({ confirmed: false, rows: [] });
    expect(W.eventDatesView(null, 'AU').confirmed).toBe(false);
  });
  it('confirmed dates for the agent’s own country', () => {
    const event = { ...fx('approved').event, datesPlaceholder: false, dates: { AU: { registrationOpens: '2027-02-01', yourDay: '2027-03-20' }, NZ: { yourDay: '2027-03-27' } } };
    const au = W.eventDatesView(event, 'AU');
    expect(au.confirmed).toBe(true);
    expect(au.rows.map((r) => r.key)).toEqual(['registrationOpens', 'yourDay']);
    expect(au.rows[1].value).toMatch(/20 March 2027/);
    expect(W.eventDatesView(event, 'NZ').rows[0].value).toMatch(/27 March 2027/);
  });
  it('value A$199, pay $0', () => {
    expect(W.sponsorshipFigures(fx('reserved'))).toMatchObject({ value: 'A$199', payable: '$0', limit: 1, used: 0 });
    expect(W.sponsorshipFigures(null)).toMatchObject({ value: 'A$199', payable: '$0' });
    expect(W.placesLine(fx('approved').event)).toBe('37 of 100 sponsored places remaining');
    expect(W.placesLine({ placesRemaining: 0, sponsorship: { cap: 100 } })).toMatch(/All 100/);
    expect(W.placesLine({})).toBeNull();
  });
});

/* ───────────── rendered screens ───────────── */

describe('each screen’s key copy', () => {
  it('no application: explains and links to registration', () => {
    view(fx('none'));
    expect(screen.getByRole('heading', { name: /haven’t registered for Your Day yet/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Register for Your Day/ }).getAttribute('href')).toBe('/yourday/register');
    expect(screen.getByTestId('state-label').textContent).toMatch(/Not registered/);
  });

  it('no application while registration is not open: says so, no register button', () => {
    view({ ...fx('none'), eligibility: { canApply: false, reason: 'event-not-open' } });
    expect(screen.getByText(/Registration isn’t open yet/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Register for Your Day/ })).toBeNull();
  });

  it('applied: application received and what happens next', () => {
    view(fx('applied'));
    expect(screen.getByRole('heading', { name: 'Application received' })).toBeTruthy();
    expect(screen.getByText('What happens next')).toBeTruthy();
    expect(screen.getByText(/Harcourts Sample Office, Brisbane$/)).toBeTruthy();
  });

  it('waitlisted: all places currently taken, offered one if a place frees up', () => {
    view(fx('waitlisted'));
    expect(screen.getByRole('heading', { name: /on the waitlist/ })).toBeTruthy();
    expect(screen.getByText(/All sponsored places are currently taken\. You’ll be offered one if a place frees up/)).toBeTruthy();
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
    expect(screen.queryByRole('button', { name: /Reserve/ })).toBeNull();
  });

  it('approved: reserve button, value and places remaining', () => {
    const onReserve = vi.fn();
    view(fx('approved'), { onReserve });
    expect(screen.getByRole('heading', { name: 'Reserve your sponsored campaign' })).toBeTruthy();
    const strip = within(screen.getByTestId('value-strip'));
    expect(strip.getByText('A$199')).toBeTruthy();
    expect(strip.getByText('$0')).toBeTruthy();
    expect(screen.getByText('37 of 100 sponsored places remaining')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Reserve my sponsored campaign/ }));
    expect(onReserve).toHaveBeenCalledTimes(1);
  });

  it('approved with a lapsed reservation: explains, and can reserve again', () => {
    view(fx('approved-expired'));
    expect(screen.getByTestId('lapsed-note').textContent).toMatch(/earlier reservation expired on .*AEDT/);
    expect(screen.getByRole('button', { name: /Reserve my sponsored campaign/ })).toBeTruthy();
  });

  it('approved while the event is paused: no button, says why', () => {
    view({ ...fx('approved'), event: { ...fx('approved').event, status: 'paused' } });
    expect(screen.queryByRole('button', { name: /Reserve my sponsored campaign/ })).toBeNull();
    expect(screen.getByText(/Reservations are paused/)).toBeTruthy();
  });

  it('reserved (AU): $0, expiry in Sydney time, time left, create link', () => {
    const data = fx('reserved');
    view(data);
    expect(screen.getByRole('heading', { name: /sponsored place is reserved/ })).toBeTruthy();
    const strip = within(screen.getByTestId('value-strip'));
    expect(strip.getByText('Sponsored value').nextSibling.textContent).toBe('A$199');
    expect(strip.getByText('You pay').nextSibling.textContent).toBe('$0');
    expect(screen.getByTestId('reservation-expiry').textContent).toBe(W.formatLocalDateTime(data.allocations[0].expiresAt, 'AU'));
    expect(screen.getByTestId('reservation-expiry').textContent).toMatch(/AEDT$/);
    expect(screen.getByTestId('reservation-remaining').textContent).toBe('2 days 5 hours left');
    expect(screen.getByRole('link', { name: /Create my sponsored campaign/ }).getAttribute('href'))
      .toBe(`/dashboard/add?event=yourday-2027&allocation=${encodeURIComponent(data.allocations[0].id)}`);
  });

  it('reserved (NZ): Auckland time and country=NZ on the create link', () => {
    const data = fx('reserved-nz');
    view(data);
    expect(screen.getByTestId('reservation-expiry').textContent).toMatch(/NZDT$/);
    expect(screen.getByRole('link', { name: /Create my sponsored campaign/ }).getAttribute('href')).toMatch(/&country=NZ$/);
  });

  it('redeemed: the campaign with its counts, status, country and links, sponsored · $0 payable', () => {
    view(fx('redeemed'));
    const card = within(screen.getByTestId('campaign-card'));
    expect(card.getByText('14 Sample Street, Example Heights QLD 4000')).toBeTruthy();
    expect(card.getByText('Live')).toBeTruthy();
    expect(card.getByText('Australia')).toBeTruthy();
    expect(card.getByText(/Sponsored · \$0 payable/)).toBeTruthy();
    expect(card.getByText(/^Created \d+ \w+ \d{4}$/)).toBeTruthy();
    const metrics = within(screen.getByTestId('campaign-metrics'));
    expect(metrics.getByText('Views').nextSibling.textContent).toBe('412');
    expect(metrics.getByText('Price opinions').nextSibling.textContent).toBe('23');
    expect(metrics.getByText('Registered buyers').nextSibling.textContent).toBe('6');
    expect(card.getByRole('link', { name: /Open campaign/ }).getAttribute('href')).toBe('/dashboard/property/p_demo_yourday_au');
    expect(card.getByRole('link', { name: /Buyer page/ }).getAttribute('href')).toBe('/find-property?propertyId=p_demo_yourday_au');
  });

  it('redeemed (NZ, sold): no buyer page link for a campaign that is not live', () => {
    view(fx('redeemed-nz'));
    const card = within(screen.getByTestId('campaign-card'));
    expect(card.getByText('Sold')).toBeTruthy();
    expect(card.getByText('New Zealand')).toBeTruthy();
    expect(card.queryByRole('link', { name: /Buyer page/ })).toBeNull();
  });

  it('shows counts only: nothing outside the three metrics is rendered, and no HPH figures', () => {
    const data = fx('redeemed');
    data.campaigns[0] = { ...data.campaigns[0], metrics: { ...data.campaigns[0].metrics, buyerEmail: 'buyer@example.com' }, buyers: [{ name: 'Jane Buyer', phone: '0400 000 000' }] };
    const { container } = view(data);
    expect(container.textContent).not.toMatch(/buyer@example\.com|Jane Buyer|0400 000 000/);
    // No HPH pricing or wording. (A$199 is the Your Day standard campaign value, so a bare "$199" is still never shown.)
    expect(container.textContent).not.toMatch(/HPH|\$349|(^|[^A])\$199/);
  });

  it('synthetic badge only for synthetic data', () => {
    view(fx('reserved'));
    expect(screen.getByTestId('synthetic-badge').textContent).toBe('Synthetic demonstration data');
    cleanup();
    view({ ...fx('reserved'), synthetic: false });
    expect(screen.queryByTestId('synthetic-badge')).toBeNull();
  });

  it('How Your Day works and dates to be confirmed', () => {
    view(fx('approved'));
    const how = within(screen.getByTestId('how-it-works'));
    expect(how.getAllByRole('listitem')).toHaveLength(3);
    expect(how.getByText('Reserve your place').closest('li').getAttribute('aria-current')).toBe('step');
    expect(within(screen.getByTestId('key-dates')).getByText('Dates to be confirmed')).toBeTruthy();
  });

  it('confirmed dates replace "Dates to be confirmed"', () => {
    const data = fx('approved');
    view({ ...data, event: { ...data.event, datesPlaceholder: false } });
    const dates = within(screen.getByTestId('key-dates'));
    expect(dates.queryByText('Dates to be confirmed')).toBeNull();
    expect(dates.getByText('Your Day')).toBeTruthy();
    expect(dates.getByText(/20 March 2027/)).toBeTruthy();
  });

  it('the concept notice is always shown', () => {
    view(fx('none'));
    expect(screen.getAllByText(YOURDAY.conceptNotice).length).toBeGreaterThan(0);
  });
});

/* ───────────── container: auth, /me, reserve ───────────── */

const ME = `/api/events/${YOURDAY.id}/me`;
const RESERVE = `/api/events/${YOURDAY.id}/reserve`;

function serve({ me, reserve }) {
  const meQueue = Array.isArray(me) ? [...me] : null;
  mocks.authFetch.mockImplementation(async (url, opts = {}) => {
    if (url === ME) return res(200, meQueue ? (meQueue.length > 1 ? meQueue.shift() : meQueue[0]) : me);
    if (url === RESERVE && opts.method === 'POST') {
      if (reserve === 'offline') throw new TypeError('Failed to fetch');
      return res(reserve.status, reserve.body);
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
    await screen.findByRole('heading', { name: 'Reserve your sponsored campaign' });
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

  it('signed in: reads /me with the token-carrying fetch and renders it', async () => {
    serve({ me: { ...fx('applied', Date.now()), synthetic: false } });
    render(h(YourDayWorkspaceClient));
    expect(await screen.findByRole('heading', { name: 'Application received' })).toBeTruthy();
    expect(mocks.authFetch).toHaveBeenCalledWith(ME, { cache: 'no-store' });
    expect(screen.queryByTestId('synthetic-badge')).toBeNull();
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

  it('reserve success: POSTs, re-reads /me, shows the create link', async () => {
    const now = Date.now();
    const reserved = fx('reserved', now);
    serve({ me: [fx('approved', now), reserved], reserve: { status: 201, body: { allocation: { id: reserved.allocations[0].id, status: 'reserved' } } } });
    render(h(YourDayWorkspaceClient));
    fireEvent.click(await screen.findByRole('button', { name: /Reserve my sponsored campaign/ }));
    expect(await screen.findByText('Your sponsored place is reserved', { selector: 'p' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Create my sponsored campaign/ }).getAttribute('href')).toContain(`allocation=${encodeURIComponent(reserved.allocations[0].id)}`);
    expect(mocks.authFetch).toHaveBeenCalledWith(RESERVE, { method: 'POST' });
    expect(mocks.authFetch.mock.calls.filter(([u]) => u === ME)).toHaveLength(2);
  });

  it.each([
    ['cap-reached', 409, /All sponsored places are taken right now/],
    ['limit-reached', 409, /You already hold your sponsored place/],
    ['not-approved', 403, /isn’t approved yet/],
    ['event-closed', 409, /aren’t open right now/],
    ['busy', 503, /Lots of agents are reserving right now/],
  ])('reserve %s: friendly notice, then /me is read again', async (reason, status, copy) => {
    serve({ me: fx('approved', Date.now()), reserve: { status, body: { error: 'server text', reason } } });
    render(h(YourDayWorkspaceClient));
    fireEvent.click(await screen.findByRole('button', { name: /Reserve my sponsored campaign/ }));
    const notice = await screen.findByTestId('workspace-notice');
    expect(notice.textContent).toMatch(copy);
    expect(notice.textContent).not.toMatch(/server text/);
    await waitFor(() => expect(mocks.authFetch.mock.calls.filter(([u]) => u === ME)).toHaveLength(2));
    expect(screen.getByRole('button', { name: /Reserve my sponsored campaign/ }).disabled).toBe(false);
  });

  it('reserve while offline: says so', async () => {
    serve({ me: fx('approved', Date.now()), reserve: 'offline' });
    render(h(YourDayWorkspaceClient));
    fireEvent.click(await screen.findByRole('button', { name: /Reserve my sponsored campaign/ }));
    expect((await screen.findByTestId('workspace-notice')).textContent).toMatch(/couldn’t reach Premarket/);
  });

  it('fixture mode: no sign-in, no network; reserving shows the reserved fixture or the chosen reason', async () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    const now = Date.now();
    const { unmount } = render(h(YourDayWorkspaceClient, { fixture: fx('approved', now), fixtureAfterReserve: fixtureAfterReserve('approved', { nowMs: now }), initialNowMs: now }));
    fireEvent.click(screen.getByRole('button', { name: /Reserve my sponsored campaign/ }));
    expect(await screen.findByRole('link', { name: /Create my sponsored campaign/ })).toBeTruthy();
    unmount();
    render(h(YourDayWorkspaceClient, { fixture: fx('approved', now), fixtureReserveReason: 'cap-reached', initialNowMs: now }));
    fireEvent.click(screen.getByRole('button', { name: /Reserve my sponsored campaign/ }));
    expect((await screen.findByTestId('workspace-notice')).textContent).toMatch(/All sponsored places are taken/);
    expect(mocks.authFetch).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});

/* ───────────── page gate ───────────── */

describe('/dashboard/yourday page', () => {
  it('is a 404 unless NEXT_PUBLIC_EVENTS_ENABLED=1', async () => {
    delete process.env.NEXT_PUBLIC_EVENTS_ENABLED;
    await expect(YourDayWorkspacePage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_NOT_FOUND');
    process.env.NEXT_PUBLIC_EVENTS_ENABLED = 'true';
    await expect(YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: 'reserved' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('?fixture=<state> renders that synthetic state without sign-in', async () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(await YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: 'reserved-nz' }) }));
    // Built from the real clock: daylight saving or standard time depending on when the test runs.
    expect(screen.getByTestId('reservation-expiry').textContent).toMatch(/NZ[DS]T$/);
    expect(screen.getByTestId('synthetic-badge')).toBeTruthy();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('?fixture=approved&reserve=<reason> previews a reserve error', async () => {
    expect(FIXTURE_RESERVE_REASONS).toEqual(['cap-reached', 'limit-reached', 'not-approved', 'event-closed', 'busy']);
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(await YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: 'approved', reserve: 'busy' }) }));
    fireEvent.click(screen.getByRole('button', { name: /Reserve my sponsored campaign/ }));
    expect((await screen.findByTestId('workspace-notice')).textContent).toMatch(/Lots of agents/);
  });

  it('an unknown fixture value is ignored (the real, signed-in page)', async () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(await YourDayWorkspacePage({ searchParams: Promise.resolve({ fixture: '1' }) }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/yourday/sign-in'));
  });
});
