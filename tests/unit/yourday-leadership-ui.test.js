// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';

// Your Day 2027 leadership dashboard (/dashboard/yourday/leadership): fixture <-> contract drift, money formatting,
// and the rendered page (filter, suppression, consented agents, 403 screen).

const mocks = vi.hoisted(() => ({ authFetch: vi.fn(), replace: vi.fn(), signOut: vi.fn() }));
vi.mock('../../src/app/utils/authFetch', () => ({ authFetch: mocks.authFetch }));
vi.mock('../../src/app/context/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'leader-1' }, loading: false, signOut: mocks.signOut }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mocks.replace, push: vi.fn() }), notFound: () => { throw new Error('notFound'); } }));

// recharts' ResponsiveContainer needs ResizeObserver, which jsdom lacks.
globalThis.ResizeObserver = globalThis.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };

const { leadershipFixture } = await import('../../src/app/dashboard/yourday/leadership/fixture');
const { default: LeadershipIntelligenceView, countryOptions } = await import('../../src/app/dashboard/yourday/leadership/LeadershipIntelligenceView');
const { default: YourDayLeadershipClient } = await import('../../src/app/dashboard/yourday/leadership/YourDayLeadershipClient');
const { formatMoney, YOURDAY } = await import('../../src/app/utils/events/yourday');
const { fmtGap, fmtPct, wholePercents, fmtStamp } = await import('../../src/app/dashboard/yourday/leadership/format');

describe('generated-at stamp', () => {
  // Server and browser must agree (a mismatch is a React hydration error on the leadership demo): always the
  // report's own zone, never the machine's.
  it('formats in the report time zone, whatever the machine zone', () => {
    const iso = '2027-04-08T22:00:00.000Z';
    expect(fmtStamp(iso, 'Australia/Sydney')).toMatch(/^9 Apr 2027, 8:00\s?am$/);
    expect(fmtStamp(iso, 'Pacific/Auckland')).toMatch(/^9 Apr 2027, 10:00\s?am$/);
    expect(fmtStamp(iso)).toMatch(/^9 Apr 2027, 8:00\s?am$/);
    expect(fmtStamp(iso, 'Not/AZone')).toMatch(/^9 Apr 2027, 8:00\s?am$/);
    expect(fmtStamp(null)).toBe('–');
  });
});

afterEach(() => cleanup());
beforeEach(() => { mocks.authFetch.mockReset(); mocks.replace.mockReset(); });

/* ───────────── Contract: the Leadership JSON example in docs/yourday/api-contract.md ───────────── */

const CONTRACT = readFileSync(path.join(process.cwd(), 'docs/yourday/api-contract.md'), 'utf8');
function leadershipExample() {
  const section = CONTRACT.slice(CONTRACT.indexOf('## Leadership'), CONTRACT.indexOf('## Admin'));
  const json = section.match(/```json\n([\s\S]*?)```/)[1];
  return JSON.parse(json);
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Every object in `actual` has exactly the example's keys (array items: the union of the example items' keys,
 *  each item needing the keys all example items share). Primitive types must match where the example is typed. */
function assertShape(example, actual, path = '$') {
  if (Array.isArray(example)) {
    expect(Array.isArray(actual), `${path} is an array`).toBe(true);
    const items = example.filter(isObj);
    if (!items.length) return actual.forEach((v, i) => assertShape(example[0], v, `${path}[${i}]`));
    const allowed = new Set(items.flatMap(Object.keys));
    const required = [...allowed].filter((k) => items.every((it) => k in it));
    actual.forEach((item, i) => {
      const keys = Object.keys(item);
      expect(keys.filter((k) => !allowed.has(k)), `${path}[${i}] has no keys outside the contract`).toEqual([]);
      expect(required.filter((k) => !keys.includes(k)), `${path}[${i}] has every required key`).toEqual([]);
      keys.forEach((k) => assertShape(items.find((it) => k in it)[k], item[k], `${path}[${i}].${k}`));
    });
    return;
  }
  if (isObj(example)) {
    expect(isObj(actual), `${path} is an object`).toBe(true);
    expect(Object.keys(actual).sort(), `${path} keys`).toEqual(Object.keys(example).sort());
    Object.keys(example).forEach((k) => assertShape(example[k], actual[k], `${path}.${k}`));
    return;
  }
  if (example === null || actual === null) return; // nullable in the contract
  if (typeof example === 'number') expect(typeof actual, `${path} is a number`).toBe('number');
  if (typeof example === 'boolean') expect(typeof actual, `${path} is a boolean`).toBe('boolean');
  if (typeof example === 'string') expect(typeof actual, `${path} is a string`).toBe('string');
}

describe('leadership fixture matches the API contract', () => {
  const example = leadershipExample();
  const variants = {
    'all countries': leadershipFixture(),
    'Australia selected': leadershipFixture({ country: 'AU' }),
    'New Zealand only grant': leadershipFixture({ country: 'ALL', grant: 'NZ' }),
  };

  it.each(Object.entries(variants))('%s: same keys and types as the contract example', (_, data) => {
    assertShape(example, data);
  });

  it('is synthetic, and is internally consistent', () => {
    const d = leadershipFixture();
    expect(d.synthetic).toBe(true);
    const o = d.overview;
    const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0);
    for (const k of ['views', 'priceOpinions', 'registrations']) {
      expect(sum(d.countries, k)).toBe(o[k]);
      expect(sum(d.regions, k)).toBe(o[k]);
      expect(sum(d.weekly, k)).toBe(o[k]);
    }
    expect(sum(d.countries, 'campaigns')).toBe(o.campaignsCreated);
    expect(sum(d.weekly, 'campaigns')).toBe(o.campaignsCreated);
    expect(d.activation.at(-1).cumulative).toBe(o.campaignsCreated);
    expect(o.sponsorship.valueUtilised).toEqual({ amount: o.sponsorship.redeemed * 199, currency: 'AUD' });
    expect(o.sponsorship.redeemed + o.sponsorship.reserved + o.sponsorship.remaining).toBe(o.sponsorship.cap);
    // Regions: at least one suppressed group, and no named region under minGroup.
    expect(d.regions.some((r) => r.suppressedGroup)).toBe(true);
    expect(d.regions.filter((r) => !r.suppressedGroup).every((r) => r.campaigns >= d.thresholds.minGroup)).toBe(true);
  });

  it('keeps AUD and NZD pricing as separate groups, each tied to its own country', () => {
    expect(leadershipFixture().pricing.byCurrency.map((g) => g.currency)).toEqual(['AUD', 'NZD']);
    expect(leadershipFixture({ country: 'AU' }).pricing.byCurrency.map((g) => g.currency)).toEqual(['AUD']);
    expect(leadershipFixture({ country: 'NZ' }).pricing.byCurrency.map((g) => g.currency)).toEqual(['NZD']);
    leadershipFixture().pricing.byCurrency.forEach((g) => {
      expect(g.distribution.reduce((a, b) => a + b.share, 0)).toBeCloseTo(1, 6);
      expect(g.campaignsUsed).toBeGreaterThanOrEqual(leadershipFixture().thresholds.minPriceCampaigns);
    });
  });

  it('clamps the country to the grant, like the server', () => {
    expect(leadershipFixture({ country: 'ALL', grant: 'AU' }).scope).toEqual({ allowed: ['AU'], selected: 'AU', canCombine: false });
    expect(leadershipFixture({ country: 'NZ', grant: 'AU' }).scope.selected).toBe('AU');
    expect(leadershipFixture({ country: 'NZ' }).countries.map((c) => c.country)).toEqual(['NZ']);
  });

  it('contains nothing the contract forbids (no addresses, buyers, amounts or vendor fields)', () => {
    const text = JSON.stringify(leadershipFixture());
    for (const k of ['address', 'buyer', 'email', 'phone', 'vendor', 'amountOpinion', 'opinionAmount', 'lastSignIn', 'propertyId']) {
      expect(text.toLowerCase()).not.toContain(`"${k.toLowerCase()}`);
    }
  });
});

/* ───────────── Money and number formatting ───────────── */

describe('money is always shown in its own currency', () => {
  it('formatMoney labels AUD and NZD distinctly', () => {
    expect(formatMoney(17600, 'AUD')).toBe('A$17,600');
    // ICU builds differ: browsers print "NZ$200", some Node builds "NZD 200". Either way it is never a bare or A$ figure.
    expect(formatMoney(200, 'NZD')).toMatch(/^NZ(\$|D\s?)200$/);
    expect(formatMoney(0, 'AUD')).toBe('A$0');
  });

  it('every dollar figure on the page carries its currency, and pricing sentiment shows no money at all', () => {
    const { container } = render(createElement(LeadershipIntelligenceView, { data: leadershipFixture() }));
    const text = container.textContent;
    const dollars = [...text.matchAll(/(.{0,2})\$\d/g)].map((m) => m[1]);
    expect(dollars.length).toBeGreaterThan(0);
    dollars.forEach((prefix) => expect(prefix.endsWith('A') || prefix.endsWith('NZ')).toBe(true));
    expect(text).toContain('A$17,512'); // 88 × A$199
    expect(screen.getByTestId('leadership-value-note').textContent).toContain('100 × A$199 = A$19,900 in total');
    const pricing = container.querySelector('#pricing');
    expect(pricing.textContent).not.toMatch(/\$\d/);
  });

  it('formats gaps with a true minus sign and rates as percentages', () => {
    expect(fmtGap(-3.4)).toBe('−3.4%');
    expect(fmtGap(2)).toBe('+2.0%');
    expect(fmtPct(0.0891)).toBe('8.9%');
  });

  it('shows a price-gap distribution as whole percentages that add up to exactly 100', () => {
    // 1/3, 1/3, 1/3 would round to 33+33+33 = 99; 0.125 ×4 + 0.5 to 13×4 + 50 = 102.
    expect(wholePercents([1 / 3, 1 / 3, 1 / 3, 0, 0])).toEqual([34, 33, 33, 0, 0]);
    expect(wholePercents([0.125, 0.125, 0.125, 0.125, 0.5]).reduce((a, b) => a + b, 0)).toBe(100);
    const realistic = wholePercents([0.115, 0.269, 0.385, 0.154, 0.077]);
    expect(realistic.reduce((a, b) => a + b, 0)).toBe(100);
    expect(wholePercents([0, 0, 0, 0, 0])).toEqual([0, 0, 0, 0, 0]);
  });
});

/* ───────────── Rendering ───────────── */

describe('leadership dashboard rendering', () => {
  it('shows the concept notice, the synthetic badge, the Harcourts wordmark and every section', () => {
    render(createElement(LeadershipIntelligenceView, { data: leadershipFixture() }));
    expect(screen.getByText(YOURDAY.conceptNotice)).toBeTruthy();
    expect(screen.getAllByTestId('synthetic-badge').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Harcourts').length).toBeGreaterThan(0);
    for (const h of ['Participation and utilisation', 'Buyer engagement', 'Activation and weekly performance', 'Australia and New Zealand', 'Regional breakdown', 'Buyer pricing sentiment', 'Leading Your Day Agents', 'Notes and definitions']) {
      expect(screen.getByRole('heading', { name: h })).toBeTruthy();
    }
    expect(screen.getByText('Buyer sentiment is not a valuation.')).toBeTruthy();
    expect(document.querySelector('img[src*="hph" i]')).toBeNull();
  });

  it('has no synthetic badge on real data', () => {
    render(createElement(LeadershipIntelligenceView, { data: { ...leadershipFixture(), synthetic: false } }));
    expect(screen.queryByTestId('synthetic-badge')).toBeNull();
  });

  it('offers All only when the grant can combine, and only the allowed countries', () => {
    expect(countryOptions({ allowed: ['AU', 'NZ'], canCombine: true }).map((o) => o.id)).toEqual(['ALL', 'AU', 'NZ']);
    expect(countryOptions({ allowed: ['AU', 'NZ'], canCombine: false }).map((o) => o.id)).toEqual(['AU', 'NZ']);
    expect(countryOptions({ allowed: ['NZ'], canCombine: false }).map((o) => o.id)).toEqual(['NZ']);

    const onCountryChange = vi.fn();
    render(createElement(LeadershipIntelligenceView, { data: leadershipFixture(), onCountryChange }));
    const group = screen.getByRole('group', { name: 'Country' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['All countries', 'Australia', 'New Zealand']);
    fireEvent.click(within(group).getByRole('button', { name: 'New Zealand' }));
    expect(onCountryChange).toHaveBeenCalledWith('NZ');
    cleanup();

    render(createElement(LeadershipIntelligenceView, { data: leadershipFixture({ grant: 'AU' }) }));
    expect(screen.queryByRole('group', { name: 'Country' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'All countries' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Australia and New Zealand' })).toBeNull();
  });

  it('shows the suppressed region group muted with its explanation', () => {
    const { container } = render(createElement(LeadershipIntelligenceView, { data: leadershipFixture() }));
    const regions = container.querySelector('#regions');
    expect(regions.textContent).toContain('Other regions (fewer than 3 campaigns each)');
    expect(regions.textContent).toContain('Regions with fewer than 3 campaigns are combined');
    const row = [...regions.querySelectorAll('tbody tr')].find((tr) => tr.textContent.includes('Other regions'));
    expect(row.className).toContain('text-slate-500');
  });

  it('a suppressed currency shows its reason instead of any figures', () => {
    const data = leadershipFixture();
    data.pricing.byCurrency[1] = { ...data.pricing.byCurrency[1], suppressed: true, suppressedReason: 'Fewer than 5 campaigns qualify in New Zealand dollars.', medianGapPct: null, withinFivePctShare: null, distribution: [] };
    const { container } = render(createElement(LeadershipIntelligenceView, { data }));
    const cards = [...container.querySelectorAll('#pricing h3')].map((h) => h.closest('div.bg-white'));
    const nzd = cards.find((c) => c.textContent.includes('New Zealand dollars'));
    expect(nzd.textContent).toContain('Fewer than 5 campaigns qualify in New Zealand dollars.');
    expect(nzd.textContent).not.toContain('Median gap');
    expect(nzd.textContent).not.toMatch(/\d+%/);
    const aud = cards.find((c) => c.textContent.includes('Australian dollars'));
    expect(aud.textContent).toContain('Median gap');
  });

  it('hides the leaderboard when there is nobody to show', () => {
    render(createElement(LeadershipIntelligenceView, { data: { ...leadershipFixture(), topAgents: [] } }));
    expect(screen.queryByText('Leading Your Day Agents')).toBeNull();
  });

  it('Leading Your Day Agents: photo (or initials), name, office, country, campaigns, opinions, views, registered buyers', () => {
    const data = leadershipFixture();
    data.topAgents[0] = { ...data.topAgents[0], avatarUrl: 'https://cdn.example/agent-a.jpg' };
    data.topAgents[1] = { ...data.topAgents[1], avatarUrl: 'javascript:alert(1)' };
    const { container } = render(createElement(LeadershipIntelligenceView, { data }));
    const board = screen.getByTestId('leading-agents');
    const table = board.querySelector('table');
    expect([...table.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['Rank', 'Agent', 'Office', 'Country', 'Campaigns activated', 'Price opinions', 'Views', 'Registered buyers']);
    const first = table.querySelector('tbody tr');
    expect(first.textContent).toContain(data.topAgents[0].name);
    expect(first.textContent).toContain(data.topAgents[0].office);
    expect(first.querySelector('img').getAttribute('src')).toBe('https://cdn.example/agent-a.jpg');
    // An unsafe URL never becomes an image: initials instead.
    const second = table.querySelectorAll('tbody tr')[1];
    expect(second.querySelector('img')).toBeNull();
    expect(second.textContent).toMatch(/SA/);
    for (const k of ['campaigns', 'priceOpinions', 'views', 'registrations']) expect(first.textContent).toContain(String(data.topAgents[0][k]));
    // Never a buyer, an opinion amount or a vendor: no money at all in the leaderboard.
    expect(board.textContent).not.toMatch(/\$\d/);
    expect(container.querySelector('#agents').textContent).toMatch(/never a buyer, an individual opinion or a vendor/);
  });

  it('a single-country leader sees only that country’s agents', () => {
    for (const grant of ['AU', 'NZ']) {
      const d = leadershipFixture({ grant });
      expect(d.topAgents.length).toBeGreaterThan(0);
      expect(d.topAgents.every((a) => a.country === grant)).toBe(true);
      cleanup();
      render(createElement(LeadershipIntelligenceView, { data: d }));
      const rows = [...screen.getByTestId('leading-agents').querySelectorAll('tbody tr')];
      expect(rows.every((r) => r.textContent.includes(grant === 'AU' ? 'Australia' : 'New Zealand'))).toBe(true);
    }
    const all = leadershipFixture({ grant: 'ALL' });
    expect(new Set(all.topAgents.map((a) => a.country))).toEqual(new Set(['AU', 'NZ']));
    expect(all.topAgents.length).toBeLessThanOrEqual(10);
  });
});

describe('data loading', () => {
  const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

  it('a 403 shows the friendly no-access screen', async () => {
    mocks.authFetch.mockResolvedValue(json(403, { error: 'Forbidden' }));
    render(createElement(YourDayLeadershipClient));
    await waitFor(() => expect(screen.getByText("You don't have access to Your Day leadership reporting")).toBeTruthy());
    expect(mocks.authFetch).toHaveBeenCalledWith('/api/events/yourday-2027/leadership?country=ALL');
  });

  it('asks the server for the chosen country and renders what it returns', async () => {
    mocks.authFetch.mockImplementation(async (url) => json(200, leadershipFixture({ country: new URL(url, 'http://x').searchParams.get('country') })));
    render(createElement(YourDayLeadershipClient));
    await waitFor(() => expect(screen.getByRole('group', { name: 'Country' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Australia' }));
    await waitFor(() => expect(mocks.authFetch).toHaveBeenLastCalledWith('/api/events/yourday-2027/leadership?country=AU'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Australia' }).getAttribute('aria-pressed')).toBe('true'));
  });

  it('fixture mode makes no network calls', () => {
    const fixtures = { ALL: leadershipFixture(), AU: leadershipFixture({ country: 'AU' }), NZ: leadershipFixture({ country: 'NZ' }) };
    render(createElement(YourDayLeadershipClient, { fixtures }));
    fireEvent.click(screen.getByRole('button', { name: 'New Zealand' }));
    expect(mocks.authFetch).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'New Zealand' }).getAttribute('aria-pressed')).toBe('true');
  });
});
