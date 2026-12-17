// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';

// Your Day 2027 event console (/dashboard/admin/events/[eventId]): the fixture and every request body checked against
// the Admin section of docs/yourday/api-contract.md, money formatting, and the write flows (confirm, pending, toasts).

const mocks = vi.hoisted(() => ({ authFetch: vi.fn() }));
vi.mock('../../src/app/utils/authFetch', () => ({ authFetch: mocks.authFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/dashboard/admin/events', useSearchParams: () => new URLSearchParams(), notFound: () => { throw new Error('notFound'); } }));

const { adminFixture } = await import('../../src/app/dashboard/admin/events/fixture');
const { eventApi, fixtureApi, errorMessage } = await import('../../src/app/dashboard/admin/events/api');
const { ToastProvider } = await import('../../src/app/dashboard/admin/components/ToastProvider');
const { default: EventConsole } = await import('../../src/app/dashboard/admin/events/[eventId]/EventConsole');
const { default: OverviewTab } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/OverviewTab');
const { default: ApplicationsTab, ACTIONS_FOR } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/ApplicationsTab');
const { default: AllocationsTab } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/AllocationsTab');
const { default: CampaignsTab, billingLabel } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/CampaignsTab');
const { default: LeadershipAccessTab } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/LeadershipAccessTab');
const { default: SettingsTab, settingsPatch, validateSettings, parseDomains } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/SettingsTab');
const { TABS } = await import('../../src/app/dashboard/admin/events/[eventId]/EventConsole');
const { formatMoney } = await import('../../src/app/utils/events/yourday');

afterEach(() => cleanup());
beforeEach(() => mocks.authFetch.mockReset());

/* ───────────── Contract shapes, parsed from the Admin section of the contract document ───────────── */

const CONTRACT = readFileSync(path.join(process.cwd(), 'docs/yourday/api-contract.md'), 'utf8');
const ADMIN = CONTRACT.slice(CONTRACT.indexOf('## Admin'));

function blockAfter(marker) {
  const at = ADMIN.indexOf(marker);
  if (at < 0) throw new Error(`contract marker not found: ${marker}`);
  const start = ADMIN.indexOf('```', at) + 3;
  return ADMIN.slice(ADMIN.indexOf('\n', start) + 1, ADMIN.indexOf('```', start)).trim();
}
function inlineAfter(marker) {
  const at = ADMIN.indexOf(marker);
  if (at < 0) throw new Error(`contract marker not found: ${marker}`);
  const start = ADMIN.indexOf('`', at + marker.length) + 1;
  return ADMIN.slice(start, ADMIN.indexOf('`', start)).trim();
}
function splitTop(s) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if ('{[('.includes(ch)) depth += 1;
    if ('}])'.includes(ch)) depth -= 1;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}
/** "{ a, b: { c }, d: [ { e } ], f? }" -> { a: null, b: { c: null }, d: [{ e: null }], f: null } (leaves are null). */
function parseShape(s) {
  const body = s.trim().replace(/^\{/, '').replace(/\}$/, '');
  const out = {};
  for (const part of splitTop(body)) {
    const m = part.match(/^([A-Za-z_]+)\??/);
    if (!m) continue; // dynamic keys such as [type]
    const colon = part.indexOf(':');
    const value = colon >= 0 && !/^[A-Za-z_]+\??\s*\(/.test(part) ? part.slice(colon + 1).trim() : '';
    if (value.startsWith('{')) out[m[1]] = parseShape(value);
    else if (value.startsWith('[')) {
      const inner = value.slice(1, -1).trim();
      out[m[1]] = inner.startsWith('{') ? [parseShape(inner)] : null;
    } else out[m[1]] = null;
  }
  return out;
}
function assertKeys(shape, actual, where) {
  if (shape === null) return;
  if (Array.isArray(shape)) {
    expect(Array.isArray(actual), `${where} is an array`).toBe(true);
    expect(actual.length, `${where} has rows`).toBeGreaterThan(0);
    actual.forEach((row, i) => assertKeys(shape[0], row, `${where}[${i}]`));
    return;
  }
  expect(Object.keys(actual).sort(), `${where} keys`).toEqual(Object.keys(shape).sort());
  Object.keys(shape).forEach((k) => assertKeys(shape[k], actual[k], `${where}.${k}`));
}

const SHAPES = {
  summary: parseShape(blockAfter('`GET /api/admin/events/yourday-2027` returns')),
  participants: parseShape(blockAfter('/participants?status=` returns')),
  allocations: parseShape(blockAfter('`GET /api/admin/events/yourday-2027/allocations` returns')),
  campaigns: parseShape(blockAfter('`GET /api/admin/events/yourday-2027/campaigns` returns')),
  audit: parseShape(blockAfter('/audit?limit=` returns')),
  outbox: parseShape(blockAfter('/outbox` returns')),
  leadership: parseShape(inlineAfter('GET returns')),
  patch: parseShape(inlineAfter('`PATCH /api/admin/events/yourday-2027` takes')),
};

describe('admin fixture matches the API contract', () => {
  const fx = adminFixture();

  it('the contract parser found the documented shapes', () => {
    expect(Object.keys(SHAPES.summary)).toEqual(['event', 'counters', 'applications', 'distribution', 'value', 'synthetic']);
    expect(Object.keys(SHAPES.participants.participants[0])).toContain('verification');
    expect(Object.keys(SHAPES.patch)).toEqual(['status', 'sponsorship', 'eligibility', 'notifications']);
    expect(SHAPES.summary.counters).toEqual({ reserved: null, redeemed: null, remaining: null, cap: null, availableNow: null });
    expect(SHAPES.campaigns.campaigns[0].billing).toEqual({ status: null, sponsored: null, value: { amount: null, currency: null }, payable: { amount: null, currency: null } });
    expect(Object.keys(SHAPES.leadership.grants[0])).toEqual(['uid', 'name', 'email', 'countries', 'namedAgentReporting', 'grantedAt', 'status']);
    expect(Object.keys(SHAPES.patch.sponsorship)).not.toContain('perOfficeLimit');
  });

  // Keys the managed-submissions server work added (server notes, 17 Dec 2026) that the Admin section of
  // api-contract.md may not list yet: stripped only while the document doesn't have them, so the check stays exact.
  function documentedOnly(name, value) {
    const v = JSON.parse(JSON.stringify(value));
    if (name === 'summary') ['availability', 'submissions'].forEach((k) => { if (!(k in SHAPES.summary)) delete v[k]; });
    if (name === 'allocations') {
      const doc = SHAPES.allocations.allocations[0];
      v.allocations.forEach((a) => ['submissionId', 'country'].forEach((k) => { if (!(k in doc)) delete a[k]; }));
    }
    return v;
  }

  it.each(['summary', 'participants', 'allocations', 'campaigns', 'audit', 'outbox'])('%s has exactly the contract keys', (name) => {
    assertKeys(SHAPES[name], documentedOnly(name, fx[name]), name);
  });

  it('the managed-model additions are present: availability (AU + NZ combined) and the submission behind each place', () => {
    const { summary, allocations, submissions } = fx;
    const c = summary.counters;
    expect(summary.availability).toEqual({ cap: c.cap, reserved: c.reserved, redeemed: c.redeemed, remaining: c.remaining, openNow: Math.max(0, c.availableNow - c.reserved - c.redeemed) });
    const ids = new Set(submissions.submissions.map((s) => s.id));
    allocations.allocations.forEach((a) => {
      expect(ids.has(a.submissionId)).toBe(true);
      expect(['AU', 'NZ']).toContain(a.country);
    });
    expect(summary.event.sponsorship.perAgentLimit).toBeNull();
    expect(summary.event.notifications).toHaveProperty('infoRequested', false);
    // Submission counts as the server's summary gives them.
    expect(summary.submissions.total).toBe(submissions.submissions.length);
    expect(summary.submissions.byStatus).toEqual(submissions.counts);
  });

  it('leadership grants have exactly the contract keys', () => {
    assertKeys({ grants: SHAPES.leadership.grants }, { grants: fx.leadership.grants }, 'leadership');
    expect(Object.keys(fx.leadership).sort()).toEqual(Object.keys(SHAPES.leadership).sort());
  });

  it('is synthetic and internally consistent', () => {
    const { summary, participants, allocations, campaigns } = fx;
    expect(summary.synthetic).toBe(true);
    const c = summary.counters;
    expect(c.redeemed).toBe(allocations.allocations.filter((a) => a.status === 'redeemed').length);
    expect(c.reserved).toBe(allocations.allocations.filter((a) => a.status === 'reserved').length);
    expect(c.redeemed + c.reserved + c.remaining).toBe(c.cap);
    expect(campaigns.campaigns).toHaveLength(c.redeemed);
    for (const s of ['invited', 'applied', 'approved', 'waitlisted', 'declined']) {
      expect(summary.applications[s]).toBe(participants.participants.filter((p) => p.status === s).length);
    }
    expect(summary.event.sponsorship.valueAmount).toBe(199);
    expect(summary.value.utilised).toEqual({ amount: c.redeemed * 199, currency: 'AUD' });
    expect(summary.value.payable).toEqual({ amount: 0, currency: 'AUD' });
    expect(Object.values(summary.event.notifications).every((on) => on === false)).toBe(true);
    // Invented contact details only.
    participants.participants.forEach((p) => expect(p.email.endsWith('.example')).toBe(true));
  });
});

/* ───────────── Request bodies ───────────── */

function line(re) {
  const m = ADMIN.match(re);
  if (!m) throw new Error(`contract line not found: ${re}`);
  return m[0];
}
const quoted = (s) => [...s.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]);

describe('request bodies match the contract', () => {
  const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

  it('participant decisions use only the documented actions', () => {
    const allowed = quoted(line(/POST \/api\/admin\/events\/yourday-2027\/participants\/\{uid\}` takes `[^`]+`/));
    expect(allowed).toEqual(['approve', 'decline', 'waitlist', 'remove']);
    Object.values(ACTIONS_FOR).flat().forEach((a) => expect(allowed).toContain(a));
    // Agents are no longer waitlisted (properties are): the console never offers it.
    expect(Object.values(ACTIONS_FOR).flat()).not.toContain('waitlist');
  });

  it('settings PATCH sends only documented sponsorship and eligibility keys; "No limit" sends perAgentLimit null', () => {
    const body = settingsPatch({ availableNow: '40', perAgentLimited: false, perAgentLimit: '', reservationTtlHours: '72', requiresApproval: true, emailDomains: 'a.example, @B.example', autoApproveVerified: false });
    expect(Object.keys(body).every((k) => k in SHAPES.patch)).toBe(true);
    Object.keys(body.sponsorship).forEach((k) => expect(Object.keys(SHAPES.patch.sponsorship)).toContain(k));
    Object.keys(body.eligibility).forEach((k) => expect(Object.keys(SHAPES.patch.eligibility)).toContain(k));
    expect(body.eligibility.emailDomains).toEqual(['a.example', 'b.example']);
    expect(body.sponsorship).toEqual({ availableNow: 40, perAgentLimit: null, reservationTtlHours: 72, requiresApproval: true });
    expect(settingsPatch({ availableNow: '40', perAgentLimited: true, perAgentLimit: '5', reservationTtlHours: '72', emailDomains: '' }).sponsorship.perAgentLimit).toBe(5);
  });

  it('validates settings before sending (a per-agent limit, when set, is 1 to 100)', () => {
    expect(validateSettings({ availableNow: '101', perAgentLimited: true, perAgentLimit: '0', reservationTtlHours: '1.5', emailDomains: 'ok.example, not a domain' }, 100))
      .toEqual({ availableNow: 'Must be at most 100.', perAgentLimit: 'Must be at least 1.', reservationTtlHours: 'Enter a whole number.', emailDomains: 'Not a valid domain: not, a, domain' });
    expect(validateSettings({ availableNow: '40', perAgentLimited: true, perAgentLimit: '101', reservationTtlHours: '72', emailDomains: '' }, 100)).toEqual({ perAgentLimit: 'Must be at most 100.' });
    expect(validateSettings({ availableNow: '40', perAgentLimited: false, perAgentLimit: '', reservationTtlHours: '72', emailDomains: '' }, 100)).toEqual({});
    expect(validateSettings({ availableNow: '40', perAgentLimited: true, perAgentLimit: '1', reservationTtlHours: '72', emailDomains: '' }, 100)).toEqual({});
    expect(parseDomains(' A.example;b.example\n@a.example ')).toEqual(['a.example', 'b.example']);
  });

  it('the Settings tab shows "No limit" by default and sends null', async () => {
    const fx = adminFixture();
    const api = { patch: vi.fn(async () => ({})) };
    render(withToasts(createElement(SettingsTab, { api, summary: fx.summary, onChanged: vi.fn() })));
    const noLimit = screen.getByLabelText('No limit');
    expect(noLimit.checked).toBe(true);
    fireEvent.click(screen.getByLabelText('Limit to'));
    fireEvent.change(screen.getByLabelText('Campaigns per agent (1 to 100)'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /Save settings/ }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch.mock.calls[0][0].sponsorship.perAgentLimit).toBe(3);
  });

  it('the API client calls the documented routes, and surfaces the server error message', async () => {
    mocks.authFetch.mockResolvedValue(json(200, { ok: true }));
    const api = eventApi('yourday-2027');
    await api.decide('u_1', 'approve', 'Checked');
    await api.allocate({ action: 'extend', allocationId: 'a1', hours: 24 });
    await api.patch({ status: 'paused' });
    await api.participants('applied');
    await api.audit(50);
    const calls = mocks.authFetch.mock.calls.map(([url, opts]) => [url, opts.method, opts.body ? JSON.parse(opts.body) : undefined]);
    expect(calls).toEqual([
      ['/api/admin/events/yourday-2027/participants/u_1', 'POST', { action: 'approve', note: 'Checked' }],
      ['/api/admin/events/yourday-2027/allocations', 'POST', { action: 'extend', allocationId: 'a1', hours: 24 }],
      ['/api/admin/events/yourday-2027', 'PATCH', { status: 'paused' }],
      ['/api/admin/events/yourday-2027/participants?status=applied', 'GET', undefined],
      ['/api/admin/events/yourday-2027/audit?limit=50', 'GET', undefined],
    ]);
    mocks.authFetch.mockResolvedValue(json(409, { error: 'Could not reserve', reason: 'cap-reached' }));
    await expect(api.allocate({ action: 'reserve', uid: 'u_1' })).rejects.toThrow('Could not reserve (The sponsorship cap has been reached.)');
    expect(errorMessage({}, 500)).toBe('Request failed (500)');
  });
});

/* ───────────── Money ───────────── */

describe('money never mixes currencies', () => {
  it('billing reads "Sponsored · A$199 value · A$0 payable"', () => {
    expect(billingLabel(adminFixture().campaigns.campaigns[0].billing)).toBe('Sponsored · A$199 value · A$0 payable');
    expect(billingLabel({ sponsored: true, value: { amount: 199, currency: 'AUD' }, payable: { amount: 0, currency: 'AUD' }, status: 'excluded' })).not.toMatch(/(^|[^AZ])\$/);
  });

  it('every dollar figure in the console carries its currency, even on NZ campaigns', async () => {
    const fx = adminFixture();
    expect(fx.campaigns.campaigns.some((c) => c.currency === 'NZD')).toBe(true);
    const { container } = render(createElement(ToastProvider, null, createElement(EventConsole, { eventId: 'yourday-2027', fixture: fx, initialTab: 'overview' })));
    await waitFor(() => expect(container.textContent).toContain('A$1,791')); // 9 × A$199
    expect(container.textContent).toContain('100 × A$199 = A$19,900');
    const check = () => [...container.textContent.matchAll(/(.{0,2})\$\d/g)].forEach((m) => expect(m[1].endsWith('A') || m[1].endsWith('NZ')).toBe(true));
    check();
    expect(container.textContent).toContain(formatMoney(0, 'AUD'));
    fireEvent.click(screen.getByRole('tab', { name: /Campaigns/ }));
    await waitFor(() => expect(container.textContent).toContain('Sponsored · A$199 value · A$0 payable'));
    check();
  });
});

/* ───────────── Write flows ───────────── */

const withToasts = (el) => createElement(ToastProvider, null, el);

describe('event console writes', () => {
  it('Pause asks for confirmation, sends { status: "paused" } and refreshes', async () => {
    const fx = adminFixture();
    const api = { patch: vi.fn(async () => ({})) };
    const onChanged = vi.fn();
    render(withToasts(createElement(OverviewTab, { api, summary: fx.summary, onChanged, goTo: vi.fn() })));
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull(); // already open
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByText('Pause the event?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pause event' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith({ status: 'paused' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('Event paused.')).toBeTruthy());
  });

  it('Approve sends the optional note, and a server error is shown as a toast', async () => {
    const fx = adminFixture();
    const api = {
      participants: vi.fn(async () => fx.participants),
      decide: vi.fn(async () => { throw new Error('Not allowed: this agent is no longer eligible'); }),
    };
    render(withToasts(createElement(ApplicationsTab, { api, onChanged: vi.fn() })));
    const firstRow = await waitFor(() => screen.getAllByRole('row')[1]);
    expect(firstRow.textContent).toContain('Applied'); // awaiting decision sorts first
    fireEvent.click(within(firstRow).getByRole('button', { name: 'Approve' }));
    fireEvent.change(screen.getByPlaceholderText('Recorded in the audit log'), { target: { value: '  Checked with the office  ' } });
    const dialogApprove = screen.getAllByRole('button', { name: 'Approve' }).at(-1);
    fireEvent.click(dialogApprove);
    await waitFor(() => expect(api.decide).toHaveBeenCalledWith('u_sample_19', 'approve', 'Checked with the office'));
    await waitFor(() => expect(screen.getByText('Not allowed: this agent is no longer eligible')).toBeTruthy());
  });

  it('the status filter asks the server for that status', async () => {
    const fx = adminFixture();
    const api = { participants: vi.fn(async (s) => ({ participants: fx.participants.participants.filter((p) => !s || p.status === s) })), decide: vi.fn() };
    render(withToasts(createElement(ApplicationsTab, { api, onChanged: vi.fn() })));
    await waitFor(() => expect(api.participants).toHaveBeenCalledWith(''));
    // Agents are no longer waitlisted: there is no such filter.
    expect(screen.queryByRole('button', { name: 'Waitlisted' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Declined' }));
    await waitFor(() => expect(api.participants).toHaveBeenLastCalledWith('declined'));
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(2));
    expect(screen.getByText(/does not reserve a place/)).toBeTruthy();
  });

  it('approving an agent says it does not reserve a place', async () => {
    const fx = adminFixture();
    const api = { participants: vi.fn(async () => fx.participants), decide: vi.fn(async () => ({})) };
    render(withToasts(createElement(ApplicationsTab, { api, onChanged: vi.fn() })));
    const firstRow = await waitFor(() => screen.getAllByRole('row')[1]);
    expect(within(firstRow).queryByRole('button', { name: 'Waitlist' })).toBeNull();
    fireEvent.click(within(firstRow).getByRole('button', { name: 'Approve' }));
    expect(screen.getByText(/Approval does not reserve a sponsored place/)).toBeTruthy();
  });

  it('places belong to properties: Release and Extend send the documented bodies, and there is no Reserve or Reassign', async () => {
    const fx = adminFixture();
    const ALLOCATIONS = ADMIN.slice(ADMIN.indexOf('/allocations` takes'), ADMIN.indexOf('/campaigns` returns'));
    const docBodies = Object.fromEntries([...ALLOCATIONS.matchAll(/`\{ action: '([a-z]+)', ([^}]+) \}`/g)].map((m) => [m[1], ['action', ...m[2].split(',').map((s) => s.trim())]]));
    expect(docBodies).toHaveProperty('release');
    expect(docBodies).toHaveProperty('extend');
    const api = { allocations: vi.fn(async () => fx.allocations), submissions: vi.fn(async () => fx.submissions), allocate: vi.fn(async () => ({})) };
    const goTo = vi.fn();
    render(withToasts(createElement(AllocationsTab, { api, onChanged: vi.fn(), goTo })));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Release' }).length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: /Reserve for agent/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reassign' })).toBeNull();

    // Each place shows the property it is held for, and opens its submission.
    const reserved = fx.allocations.allocations.filter((a) => a.status === 'reserved').sort((x, y) => x.expiresAt.localeCompare(y.expiresAt))[0];
    const sub = fx.submissions.submissions.find((s) => s.id === reserved.submissionId);
    await waitFor(() => expect(screen.getAllByText(sub.address).length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: `Open submission ${sub.id}` }));
    expect(goTo).toHaveBeenCalledWith('submissions', sub.id);

    fireEvent.click(screen.getAllByRole('button', { name: 'Release' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Release place' }));
    await waitFor(() => expect(api.allocate).toHaveBeenCalledTimes(1));
    const release = api.allocate.mock.calls[0][0];
    expect(Object.keys(release)).toEqual(docBodies.release);
    expect(release).toEqual({ action: 'release', allocationId: reserved.id });

    fireEvent.click(screen.getAllByRole('button', { name: 'Extend' })[0]);
    fireEvent.click(screen.getByRole('button', { name: '48 hours' }));
    fireEvent.click(screen.getByRole('button', { name: 'Extend by 48 hours' }));
    await waitFor(() => expect(api.allocate).toHaveBeenCalledTimes(2));
    expect(Object.keys(api.allocate.mock.calls[1][0])).toEqual(docBodies.extend);
    expect(api.allocate.mock.calls[1][0].hours).toBe(48);
  });

  it('Property submissions is the second tab, after Overview', () => {
    expect(TABS.slice(0, 2).map((t) => [t.key, t.label])).toEqual([['overview', 'Overview'], ['submissions', 'Property submissions']]);
    expect(TABS.map((t) => t.key)).toEqual(expect.arrayContaining(['coaching', 'offices']));
  });

  it('the Overview shows submissions by status and the combined places, with no "one per agent" wording', async () => {
    const fx = adminFixture();
    const api = { patch: vi.fn(), submissions: vi.fn(async () => fx.submissions) };
    // Counts come from the summary when it has them; otherwise from the queue route.
    const { summary } = fx;
    const { submissions: _omit, ...withoutCounts } = summary;
    const first = render(withToasts(createElement(OverviewTab, { api, summary, onChanged: vi.fn(), goTo: vi.fn() })));
    await waitFor(() => expect(within(first.getByTestId('submission-tiles')).getByText('Campaign ready').nextSibling.textContent).toBe('9'));
    expect(api.submissions).not.toHaveBeenCalled();
    first.unmount();
    const { container } = render(withToasts(createElement(OverviewTab, { api, summary: withoutCounts, onChanged: vi.fn(), goTo: vi.fn() })));
    await waitFor(() => expect(api.submissions).toHaveBeenCalled());
    const tiles = await waitFor(() => screen.getByTestId('submission-tiles'));
    await waitFor(() => expect(within(tiles).getByText('Campaign ready').nextSibling.textContent).toBe('9'));
    expect(within(tiles).getByText('Place reserved').nextSibling.textContent).toBe('4');
    expect(within(tiles).getByText('Closed').nextSibling.textContent).toBe('4'); // rejected, duplicate, withdrawn, archived
    expect(container.textContent).toContain('Australia and New Zealand combined');
    expect(container.textContent).not.toMatch(/one (campaign |place )?per agent/i);
    expect(screen.queryByText('Waitlisted (legacy)')).toBeNull();
  });

  it('a leadership invite sends email and the chosen countries only', async () => {
    const fx = adminFixture();
    const allowed = Object.keys(parseShape(line(/POST takes `\{[^`]+\}`/).match(/`(\{[^`]+\})`/)[1]));
    expect(allowed).toEqual(['action', 'email', 'uid', 'countries', 'namedAgentReporting']);
    const api = { leadership: vi.fn(async () => fx.leadership), leadershipAction: vi.fn(async () => ({})) };
    render(withToasts(createElement(LeadershipAccessTab, { api, eventId: 'yourday-2027' })));
    await waitFor(() => expect(screen.getByText('Sample National Leader')).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: ' New.Leader@Sample-Office.example ' } });
    fireEvent.click(screen.getByLabelText('New Zealand'));
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    await waitFor(() => expect(api.leadershipAction).toHaveBeenCalledWith({ action: 'invite', email: 'new.leader@sample-office.example', countries: ['AU', 'NZ'] }));
    Object.keys(api.leadershipAction.mock.calls[0][0]).forEach((k) => expect(allowed).toContain(k));
  });

  it('fixture mode reads the fixture and saves nothing', async () => {
    const api = fixtureApi(adminFixture());
    expect(api.fixture).toBe(true);
    expect((await api.participants('applied')).participants.every((p) => p.status === 'applied')).toBe(true);
    await expect(api.patch({ status: 'closed' })).resolves.toEqual({ fixture: true });
    expect((await api.summary()).event.status).toBe('open');
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });
});

/* ───────────── presentation phase: status control, presentation links, founder alerts ───────────── */

const { transitions, PUBLIC_LAUNCH_PHRASE } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/OverviewTab');
const { default: PresentationTab } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/PresentationTab');
const { default: FounderAlertsPanel } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/FounderAlertsPanel');

describe('presentation phase controls', () => {
  const withStatus = (status) => { const fx = adminFixture(); return { ...fx.summary, event: { ...fx.summary.event, status } }; };

  it('status transitions: draft → presentation → (typed) public launch; public never returns to the presentation', () => {
    expect(transitions('draft')).toEqual(['preview']);
    expect(transitions('preview')).toEqual(['launch', 'draft']);
    expect(transitions('open')).toEqual(['paused', 'closed']);
    expect(transitions('paused')).toEqual(['open', 'closed']);
    expect(transitions('closed')).toEqual(['open']);
    expect(PUBLIC_LAUNCH_PHRASE).toBe('OPEN YOUR DAY');
  });

  it('opening to the public needs the typed phrase, and sends confirmPublicLaunch', async () => {
    const api = { patch: vi.fn(async () => ({})), submissions: vi.fn(async () => ({ counts: {} })) };
    render(withToasts(createElement(OverviewTab, { api, summary: withStatus('preview'), onChanged: vi.fn(), goTo: vi.fn() })));
    expect(screen.getByTestId('status-private-note').textContent).toMatch(/Private presentation/);
    fireEvent.click(screen.getByTestId('status-launch'));
    // The dialog's button (the last one with this name; the first is the status control that opened it).
    const confirm = (await screen.findAllByRole('button', { name: 'Open to the public' })).at(-1);
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('launch-phrase'), { target: { value: 'open your day' } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('launch-phrase'), { target: { value: 'OPEN YOUR DAY' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith({ status: 'open', confirmPublicLaunch: true }));
  });

  it('starting the presentation and hiding send plain status changes (no launch confirmation)', async () => {
    const api = { patch: vi.fn(async () => ({})), submissions: vi.fn(async () => ({ counts: {} })) };
    render(withToasts(createElement(OverviewTab, { api, summary: withStatus('draft'), onChanged: vi.fn(), goTo: vi.fn() })));
    fireEvent.click(screen.getByTestId('status-preview'));
    fireEvent.click((await screen.findAllByRole('button', { name: 'Start private presentation' })).at(-1));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith({ status: 'preview' }));
  });

  it('a presentation link is shown once after creating it; revoking asks first', async () => {
    const link = { linkId: 'a1b2c3d4e5f60718', label: 'Harcourts leadership', organisation: 'Harcourts', status: 'active', expiresAt: '2027-01-16T00:00:00Z', lastOpenedAt: null, openCount: 0 };
    const api = {
      presentation: vi.fn(async () => ({ links: [link] })),
      presentationAction: vi.fn(async (b) => (b.action === 'create' ? { url: 'https://premarket.homes/yourday/access/TOKEN_SHOWN_ONCE', link } : { revoked: true })),
    };
    render(withToasts(createElement(PresentationTab, { api, eventId: 'yourday-2027', summary: withStatus('preview') })));
    await screen.findByText('Harcourts leadership');
    fireEvent.change(screen.getByTestId('presentation-label'), { target: { value: 'Harcourts leadership' } });
    fireEvent.click(screen.getByTestId('presentation-create'));
    await waitFor(() => expect(api.presentationAction).toHaveBeenCalledWith({ action: 'create', label: 'Harcourts leadership', organisation: '', days: 30 }));
    expect((await screen.findByTestId('presentation-created')).textContent).toContain('TOKEN_SHOWN_ONCE');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(/TOKEN_SHOWN_ONCE/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke link' }));
    await waitFor(() => expect(api.presentationAction).toHaveBeenCalledWith({ action: 'revoke', linkId: link.linkId }));
  });

  it('no link can be created while the event is hidden (draft)', async () => {
    const api = { presentation: vi.fn(async () => ({ links: [] })), presentationAction: vi.fn() };
    render(withToasts(createElement(PresentationTab, { api, eventId: 'yourday-2027', summary: withStatus('draft') })));
    fireEvent.change(screen.getByTestId('presentation-label'), { target: { value: 'Someone' } });
    expect(screen.getByTestId('presentation-create').disabled).toBe(true);
  });

  it('founder alerts: off by default, say nothing is sent while private, save super admin recipients', async () => {
    const api = {
      notifySettings: vi.fn(async () => ({ enabled: false, recipientUids: [], superAdmins: [{ uid: 'luke', name: 'Luke', email: 'l•••@example.com' }, { uid: 'phil', name: 'Phil', email: 'p•••@example.com' }], thresholds: [50, 75, 90, 100], eventStatus: 'preview', sending: false })),
      notifyAction: vi.fn(async () => ({})),
    };
    render(withToasts(createElement(FounderAlertsPanel, { api })));
    expect((await screen.findByTestId('founder-alerts-private')).textContent).toMatch(/no alert is sent until it opens/);
    expect(screen.getByTestId('founder-alerts-state').textContent).toBe('Off');
    fireEvent.click(screen.getByLabelText(/Luke/));
    fireEvent.click(screen.getByLabelText(/Phil/));
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByTestId('founder-alerts-save'));
    await waitFor(() => expect(api.notifyAction).toHaveBeenCalledWith({ action: 'save', enabled: true, recipientUids: ['luke', 'phil'] }));
  });
});
