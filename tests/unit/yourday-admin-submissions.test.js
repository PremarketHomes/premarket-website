// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';

// Your Day managed property submissions in the event console: the queue, the review screen (blockers, range, photos,
// approve), coaching webinars and the event-as-an-office table, in fixture mode, checked against
// docs/yourday/submissions-contract.md.

const mocks = vi.hoisted(() => ({ authFetch: vi.fn() }));
vi.mock('../../src/app/utils/authFetch', () => ({ authFetch: mocks.authFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/dashboard/admin/events', useSearchParams: () => new URLSearchParams(), notFound: () => { throw new Error('notFound'); } }));

const { adminFixture, fixtureEmailPreview } = await import('../../src/app/dashboard/admin/events/fixture');
const { eventApi, fixtureApi, submissionRow } = await import('../../src/app/dashboard/admin/events/api');
const { ToastProvider } = await import('../../src/app/dashboard/admin/components/ToastProvider');
const { default: EventConsole } = await import('../../src/app/dashboard/admin/events/[eventId]/EventConsole');
const { default: SubmissionsTab } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/SubmissionsTab');
const { default: SubmissionReview, ACTION_COPY } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/submission/SubmissionReview');
const { default: CoachingTab, ZonePreview } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/CoachingTab');
const { default: OfficesTab } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/OfficesTab');
const review = await import('../../src/app/dashboard/admin/events/submissionReview');
const coaching = await import('../../src/app/dashboard/admin/events/coaching');
const { zonedTimeToUtc, formatInZone } = await import('../../src/app/dashboard/admin/events/timeZones');
const { SUBMISSION_STATUSES } = await import('../../src/app/utils/events/submissions');
const { computePriceOpinionRange } = await import('../../src/app/utils/priceOpinionRange');

afterEach(() => cleanup());
beforeEach(() => mocks.authFetch.mockReset());

const withToasts = (el) => createElement(ToastProvider, null, el);

/* ───────────── The contract document ───────────── */

const DOC = readFileSync(path.join(process.cwd(), 'docs/yourday/submissions-contract.md'), 'utf8');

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
/** The text inside the braces that open at `from` (balanced). */
function braced(text, from) {
  const open = text.indexOf('{', from);
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') { depth -= 1; if (depth === 0) return text.slice(open + 1, i); }
  }
  throw new Error('unbalanced');
}
/** Top-level key names of a "{ a, b: {...}, c? }" body (comments removed). */
const topKeys = (body) => splitTop(body.replace(/\/\/[^\n]*/g, '')).map((p) => p.match(/^([A-Za-z_]+)/)?.[1]).filter(Boolean);
const keysAfter = (marker, within = DOC) => {
  const at = within.indexOf(marker);
  if (at < 0) throw new Error(`contract marker not found: ${marker}`);
  return topKeys(braced(within, at + marker.length - 1));
};

const ADMIN_BLOCK = braced(DOC, DOC.indexOf('AdminSubmission = AgentSubmission +'));
const C = {
  agent: keysAfter('AgentSubmission = {'),
  admin: topKeys(ADMIN_BLOCK),
  review: keysAfter('review: {', ADMIN_BLOCK),
  import: keysAfter('import: {', ADMIN_BLOCK),
  checklist: keysAfter('checklist: {', ADMIN_BLOCK),
  listing: topKeys(braced(DOC, DOC.indexOf('## Normalised listing'))),
  webinar: keysAfter('Webinar = {'),
  office: keysAfter('offices: [{'),
};
const sorted = (a) => [...a].sort();

describe('the contract parser', () => {
  it('found the documented shapes', () => {
    expect(C.agent).toEqual(['id', 'url', 'host', 'submittedAt', 'status', 'agentStatus', 'address', 'infoRequest', 'reply', 'canReply', 'canWithdraw', 'campaign']);
    expect(C.admin).toContain('review');
    expect(C.admin).toContain('canApprove');
    expect(C.review).toContain('priceBasis');
    expect(C.review).toContain('contentRightsConfirmed');
    expect(C.checklist).toEqual(['agentEligible', 'address', 'country', 'photos', 'priceBasis', 'auction', 'contentRights']);
    expect(C.listing).toContain('photos');
    expect(C.webinar).toContain('joinUrl');
    expect(C.office).toEqual(['officeKey', 'name', 'city', 'country', 'agents', 'activatedAgents', 'submissions', 'campaigns', 'views', 'priceOpinions', 'registrations']);
  });
});

/* ───────────── Fixture ───────────── */

describe('submission fixture matches the contract', () => {
  const fx = adminFixture();
  const subs = fx.submissions.submissions;

  it('has a submission in every status, newest first', () => {
    SUBMISSION_STATUSES.forEach((s) => expect(subs.some((x) => x.status === s), s).toBe(true));
    const times = subs.map((s) => s.submittedAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('every submission has exactly the AdminSubmission keys (and its review, import and checklist too)', () => {
    // The server's admin view also returns reviewDurationMs (eventSubmissions.js adminSubmissionView).
    const extras = ['reviewDurationMs'].filter((k) => !C.admin.includes(k));
    subs.forEach((s) => {
      expect(sorted(Object.keys(s)), s.id).toEqual(sorted([...C.agent, ...C.admin, ...extras]));
      expect(sorted(Object.keys(s.import)), `${s.id}.import`).toEqual(sorted(C.import));
      expect(sorted(Object.keys(s.checklist)), `${s.id}.checklist`).toEqual(sorted(C.checklist));
      if (s.review) expect(sorted(Object.keys(s.review)), `${s.id}.review`).toEqual(sorted(C.review));
      if (s.extracted) expect(sorted(Object.keys(s.extracted)), `${s.id}.extracted`).toEqual(sorted(C.listing));
    });
    // The UI's checklist shows every documented item.
    expect(review.CHECKLIST_ITEMS.map(([k]) => k)).toEqual(C.checklist);
  });

  it('is synthetic: invented contacts, example links and Premarket’s own prototype photos', () => {
    subs.forEach((s) => {
      expect(s.agent.email.endsWith('.example')).toBe(true);
      expect(new URL(s.url).hostname.endsWith('.example')).toBe(true);
      (s.extracted?.photos || []).forEach((p) => expect(p.url).toMatch(/^\/prototype-homepage\/[a-z-]+\.jpg$/));
      Object.values(s.campaign?.links || {}).forEach((l) => expect(new URL(l).hostname.endsWith('.example')).toBe(true));
    });
  });

  it('agrees with the counters, allocations and campaigns', () => {
    const { counters } = fx.summary;
    const ready = subs.filter((s) => s.status === 'ready');
    expect(ready).toHaveLength(counters.redeemed);
    expect(subs.filter((s) => s.allocation?.status === 'reserved')).toHaveLength(counters.reserved);
    expect(sorted(ready.map((s) => s.propertyId))).toEqual(sorted(fx.campaigns.campaigns.map((c) => c.propertyId)));
    fx.allocations.allocations.forEach((a) => {
      const s = subs.find((x) => x.id === a.submissionId);
      expect(s.uid).toBe(a.uid);
      expect(s.allocation.id).toBe(a.id);
    });
    // One agent has two live campaigns: there is no per-agent limit.
    const perAgent = {};
    ready.forEach((s) => { perAgent[s.uid] = (perAgent[s.uid] || 0) + 1; });
    expect(Math.max(...Object.values(perAgent))).toBeGreaterThan(1);
    // The server's checklist agrees with the review it was computed from.
    subs.filter((s) => s.status !== 'ready').forEach((s) => {
      const local = review.checklistFromReview(s.review, { agentCountry: s.agent.country, agentEligible: s.checklist.agentEligible });
      expect(local.checklist, s.id).toEqual(s.checklist);
      expect(s.canApprove, s.id).toBe(review.APPROVABLE.includes(s.status) && local.complete);
    });
  });

  it('coaching webinars and offices have the documented keys', () => {
    fx.coaching.webinars.forEach((w) => expect(sorted(Object.keys(w))).toEqual(sorted(C.webinar)));
    fx.offices.offices.forEach((o) => expect(sorted(Object.keys(o))).toEqual(sorted(C.office)));
    const sum = (k) => fx.offices.offices.reduce((t, o) => t + o[k], 0);
    expect(fx.offices.totals.campaigns).toBe(sum('campaigns'));
    expect(fx.offices.totals.campaigns).toBe(fx.campaigns.campaigns.length);
    expect(fx.offices.totals.submissions).toBe(subs.length);
  });

  it('the queue rows have exactly the server’s row keys, and no imported text, review or price basis', () => {
    // The list route's row is adminRow in the server's submissions service: keep the fixture in step with it.
    const SRC = readFileSync(path.join(process.cwd(), 'src/app/api/services/events/eventSubmissions.js'), 'utf8');
    const at = SRC.indexOf('const adminRow =');
    expect(at).toBeGreaterThan(0);
    const body = braced(SRC, SRC.indexOf('=> ({', at) + 4);
    const SERVER_ROW = topKeys(body);
    const SERVER_AGENT = keysAfter('agent: {', body);
    subs.forEach((s) => {
      const row = submissionRow(s);
      expect(Object.keys(row), s.id).toEqual(SERVER_ROW);
      expect(Object.keys(row.agent), s.id).toEqual(SERVER_AGENT);
    });
    const row = submissionRow(subs.find((s) => s.status === 'reserved'));
    ['extracted', 'review', 'note', 'history'].forEach((k) => expect(row).not.toHaveProperty(k));
    expect(JSON.stringify(row)).not.toMatch(/priceBasis|amount/);
    expect(row.reservedUntil).toBeTruthy();
  });
});

/* ───────────── Requests ───────────── */

describe('the API client calls the documented admin routes', () => {
  const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
  const POST_SID = DOC.slice(DOC.indexOf('POST /api/admin/events/{id}/submissions/{sid}'), DOC.indexOf('GET|POST /api/admin/events/{id}/coaching'));
  const DOC_ACTIONS = [...POST_SID.matchAll(/`([a-z-]+)(?: \{[^}`]*\})?`/g)].map((m) => m[1]).filter((a) => a !== 'action');

  it('every action the review screen sends is documented', () => {
    expect(DOC_ACTIONS).toEqual(['import', 'save', 'request-info', 'reserve', 'release', 'assign', 'reject', 'mark-duplicate', 'archive', 'reopen', 'approve']);
    [...Object.keys(ACTION_COPY), 'import', 'save', 'approve'].forEach((a) => expect(DOC_ACTIONS).toContain(a));
    // Each action's extra field, as documented.
    expect(POST_SID).toContain('`request-info { message }`');
    expect(POST_SID).toContain('`assign { uid }`');
    expect(POST_SID).toContain('`reject { reason }`');
    expect(POST_SID).toContain('`mark-duplicate { of }`');
    expect(POST_SID).toContain('`save { review }`');
  });

  it('sends each request to its route with its body', async () => {
    mocks.authFetch.mockResolvedValue(json(200, { ok: true }));
    const api = eventApi('yourday-2027');
    await api.submissions({ status: 'review', country: 'NZ' });
    await api.submissions();
    await api.createSubmission({ uid: 'u_1', url: 'https://listings.example/1', note: 'Emailed' });
    await api.submission('sub_1');
    await api.submissionAction('sub_1', { action: 'approve', reviewStartedAt: 1700000000000 });
    await api.submissionEmailPreview('sub_1');
    await api.coaching();
    await api.coachingAction({ action: 'delete', id: 'w1' });
    await api.offices();
    const calls = mocks.authFetch.mock.calls.map(([url, opts]) => [url, opts.method, opts.body ? JSON.parse(opts.body) : undefined]);
    const base = '/api/admin/events/yourday-2027';
    expect(calls).toEqual([
      [`${base}/submissions?status=review&country=NZ`, 'GET', undefined],
      [`${base}/submissions`, 'GET', undefined],
      [`${base}/submissions`, 'POST', { uid: 'u_1', url: 'https://listings.example/1', note: 'Emailed' }],
      [`${base}/submissions/sub_1`, 'GET', undefined],
      [`${base}/submissions/sub_1`, 'POST', { action: 'approve', reviewStartedAt: 1700000000000 }],
      [`${base}/submissions/sub_1/email-preview`, 'GET', undefined],
      [`${base}/coaching`, 'GET', undefined],
      [`${base}/coaching`, 'POST', { action: 'delete', id: 'w1' }],
      [`${base}/offices`, 'GET', undefined],
    ]);
    // Every route used is in the document.
    ['/submissions?status=&country=', '/submissions/{sid}/email-preview', '/coaching', '/offices'].forEach((r) => expect(DOC).toContain(r));
  });

  it('fixture mode reads the fixture and saves nothing', async () => {
    const api = fixtureApi(adminFixture());
    const { submissions, counts } = await api.submissions({ status: 'reserved', country: 'AU' });
    expect(submissions.every((s) => s.status === 'reserved' && s.country === 'AU')).toBe(true);
    expect(counts.ready).toBeGreaterThan(0); // counts cover every status (the status filter doesn't narrow them)
    await expect(api.submissionAction('sub_sample_01', { action: 'archive' })).resolves.toEqual({ fixture: true });
    await expect(api.coachingAction({ action: 'delete', id: 'x' })).resolves.toEqual({ fixture: true });
    await expect(api.submission('nope')).rejects.toThrow('That record no longer exists.');
    expect(mocks.authFetch).not.toHaveBeenCalled();
  });
});

/* ───────────── The pure review model ───────────── */

describe('review model', () => {
  const fx = adminFixture();
  const complete = fx.submissions.submissions.find((s) => s.status === 'reserved' && s.canApprove);

  it('the range preview is the slider’s own maths: basis ± 25% on A$10,000 steps', () => {
    expect(review.rangeFor(1000000)).toEqual({ min: 750000, max: 1250000 });
    expect(review.rangeFor('1234567')).toEqual({ min: 930000, max: 1540000 });
    expect(review.rangeFor(1234567)).toEqual(computePriceOpinionRange({ price: 1234567 }));
    expect(review.rangeFor('')).toBeNull();
    expect(review.rangeFor(0)).toBeNull();
    expect(review.rangeFor(-5)).toBeNull();
  });

  it('form ⇄ review round-trips, and the save body has the documented review keys (the range is derived by the server)', () => {
    const form = review.reviewFromSubmission(complete);
    const body = review.reviewPayload(form, complete);
    expect(sorted([...Object.keys(body), 'opinionRange'])).toEqual(sorted(C.review));
    expect(body.photos.map((p) => Object.keys(p).sort())).toEqual(body.photos.map(() => ['include', 'kind', 'order', 'origin', 'url']));
    expect(body.priceBasis).toEqual({ amount: complete.review.priceBasis.amount, source: complete.review.priceBasis.source, note: complete.review.priceBasis.note, rulesReviewed: true });
    expect(body.auction).toEqual(complete.review.auction);
    expect(body.address.formatted).toBe(complete.review.address.formatted);
    expect(body.propertyTypeCode).toBe(complete.review.propertyTypeCode);
    expect(review.checklistFromReview(body, { agentCountry: complete.agent.country }).complete).toBe(true);
  });

  it('"no auction" is { auction: null, auctionConfirmed: true }', () => {
    const form = { ...review.reviewFromSubmission(complete), noAuction: true, auctionConfirmed: true };
    const body = review.reviewPayload(form, complete);
    expect(body.auction).toBeNull();
    expect(body.auctionConfirmed).toBe(true);
    expect(review.checklistFromReview(body, { agentCountry: complete.agent.country }).checklist.auction).toBe(true);
  });

  it('the basis is never inferred: only a single published amount is prefilled, and never as reviewed', () => {
    const fixed = { ...complete, review: null, extracted: { ...complete.extracted, price: { display: 'Offers over $900,000', kind: 'fixed', amount: 900000 } } };
    expect(review.reviewFromSubmission(fixed)).toMatchObject({ priceAmount: '900000', priceSource: 'published-price', rulesReviewed: false });
    const ranged = { ...fixed, extracted: { ...fixed.extracted, price: { display: '$800,000 – $900,000', kind: 'range', low: 800000, high: 900000 } } };
    expect(review.reviewFromSubmission(ranged)).toMatchObject({ priceAmount: '', priceSource: '' });
  });

  it('photo moves renumber the order and stop at the ends', () => {
    const photos = ['a', 'b', 'c'].map((url, i) => ({ key: url, url, order: i, include: true }));
    expect(review.movePhoto(photos, 1, -1).map((p) => [p.url, p.order])).toEqual([['b', 0], ['a', 1], ['c', 2]]);
    expect(review.movePhoto(photos, 0, -1)).toBe(photos);
    expect(review.movePhoto(photos, 2, 1)).toBe(photos);
  });

  it('only https (or same-site) images and http(s) links are used', () => {
    expect(review.safeImageUrl('https://img.example/a.jpg')).toBe('https://img.example/a.jpg');
    expect(review.safeImageUrl('/prototype-homepage/hero-exterior.jpg')).toBe('/prototype-homepage/hero-exterior.jpg');
    ['http://img.example/a.jpg', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '//evil.example/x.jpg', '/../../etc/x.jpg', 'https://a.example/"onerror="x'].forEach((u) => expect(review.safeImageUrl(u)).toBeNull());
    expect(review.safeLinkUrl('javascript:alert(1)')).toBeNull();
    expect(review.safeLinkUrl('//evil.example/x')).toBeNull();
    expect(review.safeLinkUrl('/find-property?propertyId=p_1')).toBe('/find-property?propertyId=p_1');
    expect(review.fmtDuration(92000)).toBe('1 min 32 s');
    expect(review.fmtDuration(48000)).toBe('48 s');
    expect(review.normalisePropertyType('Unit')).toBe('Apartment');
    expect(review.propertyTypeCode('House')).toBe(1);
  });
});

/* ───────────── Queue ───────────── */

describe('the submissions queue', () => {
  it('lists newest first with counts per status, filters by status and country, and searches', async () => {
    const fx = adminFixture();
    const api = fixtureApi(fx);
    const spy = vi.spyOn(api, 'submissions');
    render(withToasts(createElement(SubmissionsTab, { api, onChanged: vi.fn() })));
    await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(2));
    const all = fx.submissions.submissions;
    expect(screen.getAllByRole('row')).toHaveLength(all.length + 1);
    // Newest first.
    expect(within(screen.getAllByRole('row')[1]).getByRole('button', { name: /^Review / }).getAttribute('aria-label')).toBe(`Review ${all[0].address || all[0].host}`);
    // Counts on the status filters.
    expect(screen.getByRole('button', { name: /^All \(\d+\)$/ }).textContent).toBe(`All (${all.length})`);
    expect(screen.getByRole('button', { name: /^Ready \(\d+\)$/ }).textContent).toBe('Ready (9)');
    expect(screen.getByTestId('queue-measures').textContent).toMatch(/Median review: \d+ min( \d+ s)? \(9 timed; target 1–2 min\)/);
    SUBMISSION_STATUSES.forEach((s) => expect(screen.getByRole('button', { name: new RegExp(`^${review.statusLabel(s)} \\(${all.filter((x) => x.status === s).length}\\)$`) })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /^In review \(\d+\)$/ }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith({ status: 'review', country: '' }));
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(all.filter((s) => s.status === 'review').length + 1));

    fireEvent.click(screen.getByRole('button', { name: /^All \(\d+\)$/ }));
    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'NZ' } });
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith({ status: '', country: 'NZ' }));
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(all.filter((s) => (s.review?.country || s.agent.country) === 'NZ').length + 1));

    fireEvent.change(screen.getByLabelText('Country'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Search by agent, address or website'), { target: { value: 'sample agent 13' } });
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(all.filter((s) => s.agent.name === 'Sample Agent 13').length + 1));
    fireEvent.change(screen.getByLabelText('Search by agent, address or website'), { target: { value: 'no such thing' } });
    await waitFor(() => expect(screen.getByText('No submissions match your search.')).toBeTruthy());
  });

  it('clicking a row opens its review screen, and "All submissions" goes back', async () => {
    const fx = adminFixture();
    render(withToasts(createElement(SubmissionsTab, { api: fixtureApi(fx), onChanged: vi.fn() })));
    const row = await waitFor(() => screen.getAllByRole('row')[1]);
    fireEvent.click(row.querySelector('td'));
    await waitFor(() => expect(screen.getByTestId('submission-review')).toBeTruthy());
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(fx.submissions.submissions[0].address || 'Address not set yet');
    fireEvent.click(screen.getByRole('button', { name: 'All submissions' }));
    await waitFor(() => expect(screen.queryByTestId('submission-review')).toBeNull());
  });

  it('"Add a property for an agent" validates, then sends { uid, url, note }', async () => {
    const fx = adminFixture();
    const api = { ...fixtureApi(fx), createSubmission: vi.fn(async () => ({ submission: null })) };
    render(withToasts(createElement(SubmissionsTab, { api, onChanged: vi.fn() })));
    fireEvent.click(await screen.findByRole('button', { name: 'Add a property for an agent' }));
    const form = screen.getByRole('form', { name: 'Add a property for an agent' });
    await waitFor(() => expect(within(form).getAllByRole('option').length).toBeGreaterThan(1));
    // Only approved agents can be chosen.
    const approved = fx.participants.participants.filter((p) => p.status === 'approved');
    expect(within(form).getAllByRole('option')).toHaveLength(approved.length + 1);
    fireEvent.change(within(form).getByPlaceholderText('https://…'), { target: { value: 'not a link' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add property' }));
    expect(await within(form).findByText('Choose the agent.')).toBeTruthy();
    expect(within(form).getByText('Paste the full link to the listing (https://…).')).toBeTruthy();
    expect(api.createSubmission).not.toHaveBeenCalled();
    fireEvent.change(within(form).getByRole('combobox'), { target: { value: approved[0].uid } });
    fireEvent.change(within(form).getByPlaceholderText('https://…'), { target: { value: ' https://listings.sample-office.example/property/SMP9999 ' } });
    fireEvent.change(within(form).getByPlaceholderText(/agent emailed the link/), { target: { value: '  Emailed by the agent  ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add property' }));
    await waitFor(() => expect(api.createSubmission).toHaveBeenCalledWith({ uid: approved[0].uid, url: 'https://listings.sample-office.example/property/SMP9999', note: 'Emailed by the agent' }));
  });

  it('the console opens a submission straight from a link (?tab=submissions&submission=…)', async () => {
    const fx = adminFixture();
    const sub = fx.submissions.submissions.find((s) => s.status === 'needs_info');
    render(withToasts(createElement(EventConsole, { eventId: 'yourday-2027', fixture: fx, initialTab: 'submissions', initialSubmission: sub.id })));
    await waitFor(() => expect(screen.getByTestId('submission-review')).toBeTruthy());
    expect(screen.getByText(sub.infoRequest.message)).toBeTruthy();
    expect(screen.getAllByRole('tab')[1].textContent).toContain('Property submissions');
  });
});

/* ───────────── Review screen ───────────── */

function renderReview(sub, extra = {}) {
  const api = {
    submission: vi.fn(async () => ({ submission: sub })),
    submissionAction: vi.fn(async () => ({ submission: sub })),
    submissionEmailPreview: vi.fn(async () => fixtureEmailPreview(sub)),
    participants: vi.fn(async () => ({ participants: [] })),
    ...extra,
  };
  const onChanged = vi.fn();
  const utils = render(withToasts(createElement(SubmissionReview, { api, sid: sub.id, onBack: vi.fn(), onChanged })));
  return { api, onChanged, ...utils };
}
const approveButton = () => screen.getByRole('button', { name: /Approve & publish/ });

describe('the review screen', () => {
  const fx = adminFixture();
  const subs = fx.submissions.submissions;
  const complete = subs.find((s) => s.status === 'reserved' && s.canApprove);
  const blocked = subs.find((s) => s.status === 'reserved' && !s.canApprove && s.blockers.length > 1);

  it('shows the original link (new tab, no referrer) and the import details', async () => {
    renderReview(complete);
    const link = await screen.findByRole('link', { name: new RegExp(complete.host) });
    expect(link.getAttribute('href')).toBe(complete.url);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText('Imported')).toBeTruthy();
    expect(screen.getByText('fixture')).toBeTruthy(); // adapter
    expect(screen.getByRole('button', { name: 'Re-run import' })).toBeTruthy();
  });

  it('server blockers keep Approve disabled', async () => {
    renderReview(blocked);
    await screen.findByTestId('submission-review');
    expect(approveButton().disabled).toBe(true);
    const list = screen.getByTestId('blockers');
    blocked.blockers.forEach((b) => expect(within(list).getByText(b)).toBeTruthy());
    expect(screen.getByText(new RegExp(`Not ready: ${blocked.blockers.length} items to resolve`))).toBeTruthy();
  });

  it('a manual entry with no photos says so and cannot be approved', async () => {
    const manual = subs.find((s) => s.import.status === 'manual');
    renderReview(manual);
    await screen.findByTestId('submission-review');
    expect(screen.getByText(manual.import.error)).toBeTruthy();
    expect(screen.getByText(/No photos\. Ask the agent/)).toBeTruthy();
    expect(approveButton().disabled).toBe(true);
  });

  it('the range preview follows the basis, clears "range reviewed", and buyers never see the basis', async () => {
    renderReview(complete);
    await screen.findByTestId('submission-review');
    const reviewed = screen.getByLabelText('Range reviewed against the applicable price-indication and auction rules');
    expect(reviewed.checked).toBe(true);
    const currency = complete.agent.country === 'NZ' ? 'NZ$' : 'A$';
    fireEvent.change(screen.getByLabelText(`Price basis (${currency})`), { target: { value: '1000000' } });
    expect(screen.getByTestId('range-preview').textContent).toBe(`${currency}750,000 – ${currency}1,250,000`);
    expect(reviewed.checked).toBe(false);
    const preview = screen.getByTestId('campaign-preview');
    expect(within(preview).getByTestId('preview-range').textContent).toBe(`${currency}750,000${currency}1,250,000`);
    expect(preview.textContent).not.toContain('1,000,000');
    expect(within(preview).getByTestId('event-brand-lockup')).toBeTruthy();
    expect(within(preview).getByTestId('premarket-badge-subtle')).toBeTruthy();
    // Unsaved edits: approve waits for a save, and the checklist shows the live state.
    expect(approveButton().disabled).toBe(true);
    expect(screen.getByText('Save your changes first: the server rechecks the review when you save.')).toBeTruthy();
    expect(within(screen.getByTestId('blockers')).getByText(/price-indication and auction rules/)).toBeTruthy();
  });

  it('photos reorder with accessible buttons, can be excluded, and save in their new order', async () => {
    const { api } = renderReview(complete);
    await screen.findByTestId('submission-review');
    const urls = () => screen.getAllByTestId('review-photo').map((li) => li.querySelector('p').textContent);
    const before = urls();
    expect(screen.getByRole('button', { name: 'Move photo 1 up' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: `Move photo ${before.length} down` }).disabled).toBe(true);
    const moveUp = screen.getByRole('button', { name: 'Move photo 2 up' });
    fireEvent.click(moveUp);
    expect(urls()).toEqual([before[1], before[0], ...before.slice(2)]);
    expect(document.activeElement?.id).toMatch(/^rv-photo-.+-(up|down)$/); // focus stays on the moved photo's controls
    // Excluding the cover moves "Cover" to the next included photo.
    fireEvent.click(screen.getByLabelText('Include photo 1'));
    const items = screen.getAllByTestId('review-photo');
    expect(within(items[0]).getByText('Excluded')).toBeTruthy();
    expect(within(items[1]).getByText('Cover')).toBeTruthy();
    const order = urls();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.submissionAction).toHaveBeenCalledTimes(1));
    const [sid, body] = api.submissionAction.mock.calls[0];
    expect(sid).toBe(complete.id);
    expect(body.action).toBe('save');
    expect(body.review.photos.map((p) => [p.url, p.order, p.include])).toEqual(order.map((u, i) => [u, i, i !== 0 && complete.review.photos.find((p) => p.url === u).include]));
  });

  it('Approve & publish confirms what it does, sends reviewStartedAt, and shows the links and email outcome', async () => {
    const opened = Date.now();
    const links = { buyer: 'https://staging.premarket.example/prop1000000001', email: 'https://staging.premarket.example/prop1000000001e', sms: 'https://staging.premarket.example/prop1000000001s' };
    const readySub = { ...complete, status: 'ready', canApprove: false, propertyId: 'p_new', campaign: { propertyId: 'p_new', buyerUrl: links.buyer, links } };
    const { api, onChanged } = renderReview(complete, {
      submissionAction: vi.fn(async () => ({ submission: readySub, waitlisted: false, campaign: { propertyId: 'p_new', links }, email: { outcome: 'captured' } })),
    });
    await screen.findByTestId('submission-review');
    expect(approveButton().disabled).toBe(false);
    fireEvent.click(approveButton());
    const dialog = screen.getByTestId('approve-confirm');
    expect(dialog.textContent).toContain('creates the live campaign');
    expect(dialog.textContent).toContain('redeems one sponsored place');
    expect(dialog.textContent).toContain('the place reserved for this property');
    expect(dialog.textContent).toContain('A$199 value, A$0 payable');
    expect(dialog.textContent).toContain('campaign-ready email');
    expect(dialog.textContent).toContain('recorded in the outbox only');
    expect(api.submissionAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve & publish' }).at(-1));
    await waitFor(() => expect(api.submissionAction).toHaveBeenCalledTimes(1));
    const [sid, body] = api.submissionAction.mock.calls[0];
    expect(sid).toBe(complete.id);
    expect(Object.keys(body)).toEqual(['action', 'reviewStartedAt']);
    expect(body.action).toBe('approve');
    // An ISO time (the server reads it with Date.parse), from when the screen opened.
    expect(body.reviewStartedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Date.parse(body.reviewStartedAt)).toBeGreaterThanOrEqual(Math.floor(opened / 1000) * 1000);
    expect(Date.parse(body.reviewStartedAt)).toBeLessThanOrEqual(Date.now());
    const result = await screen.findByTestId('campaign-links');
    expect(result.textContent).toContain('Campaign created and live');
    Object.values(links).forEach((l) => expect(within(result).getByRole('link', { name: l }).getAttribute('rel')).toBe('noopener noreferrer'));
    expect(result.textContent).toContain('Captured on staging: recorded in the outbox, not sent.');
    expect(await screen.findByText('Campaign created.')).toBeTruthy();
    expect(onChanged).toHaveBeenCalled();
    // The campaign is live: the review is locked.
    expect(screen.queryByRole('button', { name: /Approve & publish/ })).toBeNull();
  });

  it('approve that ends on the waitlist says so: no campaign, nothing billed', async () => {
    const waiting = { ...complete, status: 'waitlisted', allocation: null };
    renderReview(complete, { submissionAction: vi.fn(async () => ({ submission: waiting, waitlisted: true })) });
    await screen.findByTestId('submission-review');
    fireEvent.click(approveButton());
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve & publish' }).at(-1));
    expect((await screen.findByTestId('approve-waitlisted')).textContent).toContain('No campaign was created');
    expect(screen.getByText('No sponsored place is free: the property is now waitlisted.')).toBeTruthy();
    expect(screen.queryByTestId('campaign-links')).toBeNull();
    expect(screen.queryByText('Campaign created.')).toBeNull();
  });

  it('a server error on approve is shown and the dialog stays open', async () => {
    renderReview(complete, { submissionAction: vi.fn(async () => { throw new Error('No sponsored place is free: the property joined the waitlist.'); }) });
    await screen.findByTestId('submission-review');
    fireEvent.click(approveButton());
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve & publish' }).at(-1));
    expect(await screen.findByText('No sponsored place is free: the property joined the waitlist.')).toBeTruthy();
    expect(screen.getByTestId('approve-confirm')).toBeTruthy();
  });

  it('other actions send their documented fields; required ones must be filled in first', async () => {
    const { api } = renderReview(blocked);
    await screen.findByTestId('submission-review');
    fireEvent.click(screen.getByRole('button', { name: 'Request information' }));
    const send = screen.getByRole('button', { name: 'Send request' });
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Message to the agent'), { target: { value: '  Please send the floor plan.  ' } });
    fireEvent.click(send);
    await waitFor(() => expect(api.submissionAction).toHaveBeenLastCalledWith(blocked.id, { action: 'request-info', message: 'Please send the floor plan.' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Release place' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Release place' }).at(-1));
    await waitFor(() => expect(api.submissionAction).toHaveBeenLastCalledWith(blocked.id, { action: 'release' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByLabelText('Reason (recorded in the audit log)'), { target: { value: 'Sold before Your Day' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Reject' }).at(-1));
    await waitFor(() => expect(api.submissionAction).toHaveBeenLastCalledWith(blocked.id, { action: 'reject', reason: 'Sold before Your Day' }));
  });

  it('closed submissions can only be reopened, and their review is locked', async () => {
    const dup = subs.find((s) => s.status === 'duplicate');
    renderReview(dup);
    await screen.findByTestId('submission-review');
    expect(screen.getByText(`Duplicate of ${dup.duplicateOf}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Approve & publish/ })).toBeNull();
    expect(screen.getByLabelText('Street').closest('fieldset[disabled]')).toBeTruthy();
  });

  it('the email preview renders in a sandboxed frame', async () => {
    const ready = subs.find((s) => s.status === 'ready');
    const { api } = renderReview(ready);
    await screen.findByTestId('campaign-links');
    fireEvent.click(screen.getByRole('button', { name: 'Preview email' }));
    const frame = await screen.findByTitle('Campaign-ready email preview');
    expect(api.submissionEmailPreview).toHaveBeenCalledWith(ready.id);
    expect(frame.tagName).toBe('IFRAME');
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toContain(ready.campaign.links.email);
    fireEvent.click(screen.getByRole('button', { name: 'Plain text' }));
    expect(screen.getByText(/Fixture preview with synthetic data/)).toBeTruthy();
  });

  it('imported text is shown as text, never as markup', async () => {
    const evil = { ...complete, note: '<img src=x onerror=alert(1)>', review: { ...complete.review, headline: '<b>bold</b><script>x()</script>' } };
    const { container } = renderReview(evil);
    await screen.findByTestId('submission-review');
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(screen.getByDisplayValue('<b>bold</b><script>x()</script>')).toBeTruthy();
  });
});

/* ───────────── Coaching ───────────── */

describe('coaching webinars', () => {
  it('validates the form, including https-only links', () => {
    const blank = coaching.webinarForm(null);
    expect(blank.timeZone).toBe('Australia/Brisbane');
    expect(coaching.validateWebinar(blank)).toMatchObject({ title: 'Enter a title.', when: 'Enter the date and start time.' });
    const ok = { ...blank, title: 'Week 4', date: '2027-03-03', time: '10:00', durationMinutes: '45', joinUrl: 'https://meet.example/w4' };
    expect(coaching.validateWebinar(ok)).toEqual({});
    expect(coaching.validateWebinar({ ...ok, joinUrl: 'http://meet.example/w4' })).toEqual({ joinUrl: 'The joining link must be a full https:// link.' });
    expect(coaching.validateWebinar({ ...ok, recordingUrl: 'javascript:alert(1)' })).toEqual({ recordingUrl: 'The recording link must be a full https:// link.' });
    expect(coaching.validateWebinar({ ...ok, durationMinutes: '5' })).toEqual({ durationMinutes: 'Between 15 and 240 minutes.' });
    expect(coaching.validateWebinar({ ...ok, resources: [{ title: '', url: 'https://x.example/a.pdf' }, { title: 'Slides', url: 'ftp://x.example' }, { title: '', url: '' }] }))
      .toEqual({ 'resources.0.title': 'Give the resource a title.', 'resources.1.url': 'Enter a full https:// link.' });
    ['https://a.example', 'https://a.example/x?y=1'].forEach((u) => expect(coaching.isHttpsUrl(u)).toBe(true));
    ['http://a.example', 'https://localhost', 'https://user:pw@a.example', 'https://a .example', ''].forEach((u) => expect(coaching.isHttpsUrl(u)).toBe(false));
  });

  it('the upsert body has the documented Webinar keys (the server sets id and status) and the right instant', () => {
    const form = { ...coaching.webinarForm(null), title: ' Week 3 ', description: 'Auction prep', date: '2027-02-24', time: '10:00', timeZone: 'Australia/Sydney', durationMinutes: '45', joinUrl: 'https://meet.example/w3', resources: [{ title: 'Slides', url: 'https://r.example/s.pdf' }, { title: '', url: '' }] };
    const w = coaching.webinarPayload(form);
    expect(sorted([...Object.keys(w), 'id', 'status'])).toEqual(sorted(C.webinar));
    expect(w).toMatchObject({ title: 'Week 3', startsAt: '2027-02-23T23:00:00.000Z', endsAt: '2027-02-23T23:45:00.000Z', timeZone: 'Australia/Sydney', resources: [{ title: 'Slides', url: 'https://r.example/s.pdf' }], recordingUrl: null });
    // Editing keeps the id; the form round-trips.
    const back = coaching.webinarForm({ ...w, id: 'w3' });
    expect(back).toMatchObject({ id: 'w3', date: '2027-02-24', time: '10:00', durationMinutes: '45' });
    expect(coaching.webinarPayload(back).id).toBe('w3');
  });

  it('previews each time for Sydney, Brisbane and Auckland agents, with daylight saving per date', () => {
    expect(zonedTimeToUtc('2027-07-14', '10:00', 'Australia/Sydney').toISOString()).toBe('2027-07-14T00:00:00.000Z');
    const summer = zonedTimeToUtc('2027-02-24', '10:00', 'Australia/Sydney').toISOString();
    render(createElement(ZonePreview, { startsAt: summer, endsAt: null }));
    const items = within(screen.getByTestId('zone-preview')).getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toMatch(/Sydney.*10:00 am AEDT/);
    expect(items[1]).toMatch(/Queensland.*9:00 am AEST/);
    expect(items[2]).toMatch(/New Zealand agent.*12:00 pm NZDT/);
    expect(formatInZone('2027-07-14T00:00:00.000Z', 'Pacific/Auckland')).toMatch(/12:00 pm NZST/);
  });

  it('the coaching tab blocks an http joining link, then sends the upsert', async () => {
    const fx = adminFixture();
    const api = { ...fixtureApi(fx), coachingAction: vi.fn(async () => ({})) };
    render(withToasts(createElement(CoachingTab, { api })));
    expect(await screen.findByText(fx.coaching.webinars[0].title)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add webinar' }));
    const form = screen.getByRole('form', { name: 'New webinar' });
    fireEvent.change(within(form).getByLabelText('Title'), { target: { value: 'Week 4: after the auction' } });
    fireEvent.change(within(form).getByLabelText('Date'), { target: { value: '2027-03-03' } });
    fireEvent.change(within(form).getByLabelText('Start time'), { target: { value: '12:00' } });
    fireEvent.change(within(form).getByLabelText('Time zone'), { target: { value: 'Pacific/Auckland' } });
    fireEvent.change(within(form).getByLabelText('Joining link'), { target: { value: 'http://meet.example/w4' } });
    // The preview updates as the time is entered.
    expect(within(form).getByTestId('zone-preview').textContent).toMatch(/10:00 am AEDT.*9:00 am AEST.*12:00 pm NZDT/);
    fireEvent.click(within(form).getByRole('button', { name: 'Add webinar' }));
    expect(await within(form).findByText('The joining link must be a full https:// link.')).toBeTruthy();
    expect(api.coachingAction).not.toHaveBeenCalled();
    fireEvent.change(within(form).getByLabelText('Joining link'), { target: { value: 'https://meet.example/w4' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add webinar' }));
    await waitFor(() => expect(api.coachingAction).toHaveBeenCalledTimes(1));
    const body = api.coachingAction.mock.calls[0][0];
    expect(body.action).toBe('upsert');
    expect(body.webinar).toMatchObject({ title: 'Week 4: after the auction', startsAt: '2027-03-02T23:00:00.000Z', timeZone: 'Pacific/Auckland', joinUrl: 'https://meet.example/w4' });
    expect(body.webinar).not.toHaveProperty('id');
  });

  it('deletes a webinar and saves event-wide resources', async () => {
    const fx = adminFixture();
    const api = { ...fixtureApi(fx), coachingAction: vi.fn(async () => ({})) };
    render(withToasts(createElement(CoachingTab, { api })));
    const w = [...fx.coaching.webinars].sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
    fireEvent.click(await screen.findByRole('button', { name: `Delete ${w.title}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete webinar' }));
    await waitFor(() => expect(api.coachingAction).toHaveBeenCalledWith({ action: 'delete', id: w.id }));

    fireEvent.click(screen.getAllByRole('button', { name: 'Add a resource' }).at(-1));
    const n = fx.coaching.resources.length + 1;
    fireEvent.change(screen.getByLabelText(`Resource ${n} title`), { target: { value: 'Open home QR guide' } });
    fireEvent.change(screen.getByLabelText(`Resource ${n} link`), { target: { value: 'http://r.example/qr.pdf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save resources' }));
    expect(await screen.findByText('Enter a full https:// link.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(`Resource ${n} link`), { target: { value: 'https://r.example/qr.pdf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save resources' }));
    await waitFor(() => expect(api.coachingAction).toHaveBeenLastCalledWith({ action: 'resources', resources: [...fx.coaching.resources, { title: 'Open home QR guide', url: 'https://r.example/qr.pdf' }] }));
  });
});

/* ───────────── Offices ───────────── */

describe('the event as an office', () => {
  it('lists every participating office with its totals, by country too', async () => {
    const fx = adminFixture();
    render(withToasts(createElement(OfficesTab, { api: fixtureApi(fx) })));
    const table = await screen.findByTestId('offices-table');
    const bodyRows = () => within(table).getAllByRole('row').slice(1, -1);
    expect(bodyRows()).toHaveLength(fx.offices.offices.length);
    const foot = within(table).getAllByRole('row').at(-1);
    expect(foot.textContent).toContain('Your Day total');
    const cells = within(foot).getAllByRole('cell').map((c) => c.textContent);
    const t = fx.offices.totals;
    expect(cells.slice(2)).toEqual([t.agents, t.activatedAgents, t.submissions, t.campaigns, t.views, t.priceOpinions, t.registrations].map((n) => n.toLocaleString('en-AU')));

    fireEvent.click(screen.getByRole('button', { name: 'New Zealand' }));
    const nz = fx.offices.offices.filter((o) => o.country === 'NZ');
    expect(bodyRows()).toHaveLength(nz.length);
    const nzFoot = within(table).getAllByRole('row').at(-1);
    expect(nzFoot.textContent).toContain('New Zealand total');
    expect(within(nzFoot).getAllByRole('cell')[5].textContent).toBe(String(nz.reduce((s, o) => s + o.campaigns, 0)));
  });
});
