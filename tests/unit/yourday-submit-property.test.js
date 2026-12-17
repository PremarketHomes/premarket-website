// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';

// Your Day workspace, Submit Property: the client-side checks, the exact request body, the friendly copy for every
// server answer, focus and live-region behaviour, and the simulated flow in fixture mode.

const mocks = vi.hoisted(() => ({ authFetch: vi.fn(), replace: vi.fn(), signOut: vi.fn() }));
let authState;
vi.mock('../../src/app/utils/authFetch', () => ({ authFetch: (...a) => mocks.authFetch(...a) }));
vi.mock('../../src/app/context/AuthContext', () => ({ useAuth: () => authState }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mocks.replace, push: vi.fn() }), notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('next/image', () => ({ default: ({ alt, src }) => React.createElement('img', { alt, src: typeof src === 'string' ? src : '' }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }) => React.createElement('a', { href, ...r }, children) }));

const { workspaceFixture } = await import('../../src/app/dashboard/yourday/_workspace/fixture');
const W = await import('../../src/app/dashboard/yourday/_workspace/workspace');
const { default: WorkspaceView } = await import('../../src/app/dashboard/yourday/_workspace/WorkspaceView');
const { default: YourDayWorkspaceClient } = await import('../../src/app/dashboard/yourday/_workspace/YourDayWorkspaceClient');
const { YOURDAY } = await import('../../src/app/utils/events/yourday');

const h = React.createElement;
const NOW = Date.parse('2027-02-16T00:00:00Z');
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const ME = `/api/events/${YOURDAY.id}/me`;
const SUBMIT = `/api/events/${YOURDAY.id}/submissions`;
const LISTING = 'https://office.example.com/listing/99-new-street';
const CONFIRM = 'I’m authorised to provide this listing’s content and photography for my Your Day campaign, and my vendor agrees.';

beforeEach(() => {
  mocks.authFetch.mockReset();
  mocks.replace.mockReset();
  authState = { user: { uid: 'agent-1' }, userData: { firstName: 'Alex', lastName: 'Agent' }, loading: false, signOut: mocks.signOut };
  process.env.NEXT_PUBLIC_EVENTS_ENABLED = '1';
});
afterEach(() => {
  cleanup();
  delete process.env.NEXT_PUBLIC_EVENTS_ENABLED;
});

/* ───────────── pure helpers ───────────── */

describe('checks before sending', () => {
  it('an https listing link is required', () => {
    expect(W.validateSubmission({ url: '', confirmAuthorised: true }).url).toMatch(/Paste the link/);
    expect(W.validateSubmission({ url: 'http://office.example.com/x', confirmAuthorised: true }).url).toMatch(/starting with https/);
    expect(W.validateSubmission({ url: 'office.example.com/x', confirmAuthorised: true }).url).toMatch(/starting with https/);
    expect(W.validateSubmission({ url: 'javascript:alert(1)', confirmAuthorised: true }).url).toBeTruthy();
    expect(W.validateSubmission({ url: 'https://localhost/x', confirmAuthorised: true }).url).toBeTruthy();
    expect(W.validateSubmission({ url: `  ${LISTING}  `, confirmAuthorised: true })).toEqual({});
  });
  it('the authorisation box must be ticked; the note is optional but bounded', () => {
    expect(W.validateSubmission({ url: LISTING }).confirm).toMatch(/authorised/);
    expect(W.validateSubmission({ url: LISTING, confirmAuthorised: 'yes' }).confirm).toBeTruthy();
    expect(W.validateSubmission({ url: LISTING, confirmAuthorised: true, note: 'x'.repeat(W.MAX_NOTE + 1) }).note).toBeTruthy();
  });
  it('the request body is { url, note?, confirmAuthorised: true }', () => {
    expect(W.buildSubmitBody({ url: ` ${LISTING} `, note: '  ' })).toEqual({ url: LISTING, confirmAuthorised: true });
    expect(W.buildSubmitBody({ url: LISTING, note: ' Auction 20 March ' })).toEqual({ url: LISTING, note: 'Auction 20 March', confirmAuthorised: true });
  });
});

describe('every server answer has friendly copy', () => {
  const sub = (status = 'received') => ({ id: 's1', status });
  it.each([
    ['created', 201, { submission: sub() }, true, /Property received/],
    ['existing', 200, { submission: sub('review'), existing: true }, true, /already submitted this property/],
    ['duplicate', 200, { submission: sub('duplicate') }, true, /has already been submitted/],
  ])('%s', (kind, status, body, ok, title) => {
    const o = W.submitOutcome(status, body);
    expect(o).toMatchObject({ ok, kind, clear: true });
    expect(o.notice.title).toMatch(title);
  });

  it.each([
    ['invalid-url', 400, /doesn’t look right/, 'url'],
    ['unsupported-url', 400, /can’t use that link/, 'url'],
    ['confirm-required', 400, /confirm you’re authorised/, 'confirm'],
    ['not-approved', 403, /isn’t approved yet/, undefined],
    ['not-activated', 403, /Finish setting up your account/, undefined],
    ['too-many', 429, /lot of properties for one day/, undefined],
  ])('%s', (reason, status, title, field) => {
    const o = W.submitOutcome(status, { error: 'raw server text', reason });
    expect(o).toMatchObject({ ok: false, kind: reason, clear: false });
    expect(o.notice.title).toMatch(title);
    expect(o.notice.field).toBe(field);
    expect(JSON.stringify(o.notice)).not.toMatch(/raw server text/);
  });

  it('no response, 429 without a reason, unknown reasons and 500s', () => {
    expect(W.submitOutcome(0, null)).toMatchObject({ kind: 'offline', notice: { title: /couldn’t reach Premarket/ } });
    expect(W.submitOutcome(0, null).notice.text).toMatch(/hasn’t been submitted/);
    expect(W.submitOutcome(429, {}).kind).toBe('too-many');
    expect(W.submitOutcome(400, { reason: 'something-new' }).kind).toBe('failed');
    expect(W.submitOutcome(400, { reason: 'created' }).kind).toBe('failed'); // a reason can't fake success
    expect(W.submitOutcome(500, { error: 'x' }).notice.title).toMatch(/couldn’t submit your property/);
    expect(W.submitOutcome(200, {}).ok).toBe(false); // success needs a submission
  });

  it('the reason list covers the contract', () => {
    for (const r of ['existing', 'duplicate', 'invalid-url', 'unsupported-url', 'confirm-required', 'not-approved', 'not-activated', 'too-many']) {
      expect(W.SUBMIT_REASONS).toContain(r);
    }
  });
});

/* ───────────── the form ───────────── */

const fx = (state = 'approved') => workspaceFixture(state, { nowMs: NOW });
const view = (props = {}, data = fx()) => render(h(WorkspaceView, { data, now: NOW, timeZone: 'Australia/Brisbane', ...props }));
const fill = ({ url = LISTING, note = '', tick = true } = {}) => {
  fireEvent.change(screen.getByLabelText('Listing link'), { target: { value: url } });
  if (note) fireEvent.change(screen.getByLabelText(/Note for our team/), { target: { value: note } });
  if (tick) fireEvent.click(screen.getByLabelText(CONFIRM));
};
const submitBtn = () => screen.getByRole('button', { name: /Submit property/ });

describe('Submit your property (form)', () => {
  it('heading, intro, the three fields and nothing else', () => {
    view();
    const panel = within(screen.getByTestId('submit-property'));
    expect(panel.getByRole('heading', { name: 'Submit your property' })).toBeTruthy();
    expect(panel.getByText('Paste the link to your existing online property listing and our team will take care of the rest.')).toBeTruthy();
    const url = panel.getByLabelText('Listing link');
    expect(url.getAttribute('type')).toBe('url');
    expect(url.getAttribute('aria-describedby')).toContain('yd-submit-url-hint');
    expect(panel.getByLabelText(/Note for our team \(optional\)/).tagName).toBe('TEXTAREA');
    const box = panel.getByLabelText(CONFIRM);
    expect(box.getAttribute('type')).toBe('checkbox');
    expect(box.checked).toBe(false);
    // Never asks for address, description, photos or configuration.
    const form = screen.getByTestId('submit-form');
    expect(form.querySelectorAll('input, textarea, select')).toHaveLength(3);
    expect(form.querySelector('input[type="file"]')).toBeNull();
    // ("photography" is in the authorisation wording; no field asks for photos.)
    expect(within(form).queryByLabelText(/\baddress\b|description|\bphotos?\b|bedroom|price|upload/i)).toBeNull();
  });

  it('the hero says what to do next and takes you to the link field', () => {
    view();
    expect(screen.getByTestId('hero-next-step').textContent).toMatch(/Submit the link to your property listing/);
    fireEvent.click(screen.getByTestId('hero-submit'));
    expect(document.activeElement).toBe(screen.getByLabelText('Listing link'));
  });

  it('nothing is sent until the link is valid and the box is ticked; focus goes to the problem', async () => {
    const onSubmit = vi.fn();
    view({ onSubmit });
    fireEvent.click(submitBtn());
    expect(onSubmit).not.toHaveBeenCalled();
    const url = screen.getByLabelText('Listing link');
    expect(url.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(url);
    expect(screen.getByText('Paste the link to your property’s listing.')).toBeTruthy();

    fill({ url: 'http://office.example.com/x', tick: false });
    fireEvent.click(submitBtn());
    expect(screen.getByText('Enter the full link, starting with https://')).toBeTruthy();

    fireEvent.change(url, { target: { value: LISTING } });
    fireEvent.click(submitBtn());
    expect(onSubmit).not.toHaveBeenCalled();
    const box = screen.getByLabelText(CONFIRM);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(box);
  });

  it('success: sends { url, note }, shows the confirmation in a live region, clears the form', async () => {
    const onSubmit = vi.fn().mockResolvedValue(W.submitOutcome(201, { submission: { id: 's9', status: 'received' } }));
    view({ onSubmit });
    fill({ url: ` ${LISTING} `, note: 'Auction 20 March' });
    fireEvent.click(submitBtn());
    await waitFor(() => expect(screen.getByTestId('submit-outcome').textContent).toMatch(/Property received/));
    expect(onSubmit).toHaveBeenCalledWith({ url: LISTING, note: 'Auction 20 March' });
    expect(screen.getByTestId('submit-outcome-region').getAttribute('aria-live')).toBe('polite');
    expect(screen.getByLabelText('Listing link').value).toBe('');
    expect(screen.getByLabelText(/Note for our team/).value).toBe('');
    expect(screen.getByLabelText(CONFIRM).checked).toBe(false); // confirmed again for each property
  });

  it.each([
    ['invalid-url', 400, /doesn’t look right/, 'Listing link'],
    ['unsupported-url', 400, /can’t use that link/, 'Listing link'],
    ['confirm-required', 400, /confirm you’re authorised/, CONFIRM],
  ])('%s: friendly copy, the form is kept, focus on the field', async (reason, status, copy, label) => {
    const onSubmit = vi.fn().mockResolvedValue(W.submitOutcome(status, { error: 'server text', reason }));
    view({ onSubmit });
    fill();
    fireEvent.click(submitBtn());
    await waitFor(() => expect(screen.getByTestId('submit-outcome').textContent).toMatch(copy));
    expect(screen.getByTestId('submit-outcome').textContent).not.toMatch(/server text/);
    expect(screen.getByLabelText('Listing link').value).toBe(LISTING);
    expect(document.activeElement).toBe(screen.getByLabelText(label));
    expect(screen.getByLabelText(label).getAttribute('aria-invalid')).toBe('true');
  });

  it.each([
    ['existing', 200, { submission: { id: 's1', status: 'review' }, existing: true }, /already submitted this property/],
    ['duplicate', 200, { submission: { id: 's2', status: 'duplicate' } }, /has already been submitted.*Our team will confirm/],
    ['not-approved', 403, { reason: 'not-approved' }, /isn’t approved yet/],
    ['too-many', 429, { reason: 'too-many' }, /daily limit/],
  ])('%s', async (kind, status, body, copy) => {
    view({ onSubmit: vi.fn().mockResolvedValue(W.submitOutcome(status, body)) });
    fill();
    fireEvent.click(submitBtn());
    await waitFor(() => expect(screen.getByTestId('submit-outcome').textContent).toMatch(copy));
  });

  it('not-activated: links to activation', async () => {
    view({ onSubmit: vi.fn().mockResolvedValue(W.submitOutcome(403, { reason: 'not-activated' })) });
    fill();
    fireEvent.click(submitBtn());
    const link = await screen.findByRole('link', { name: 'Activate my account' });
    expect(link.getAttribute('href')).toBe('/yourday/activate');
  });

  it('submissions paused or closed: no form, says why', () => {
    const data = fx();
    view({}, { ...data, event: { ...data.event, status: 'closed' } });
    expect(screen.queryByTestId('submit-form')).toBeNull();
    expect(screen.getByTestId('submissions-closed').textContent).toMatch(/closed/);
  });

  it('an agent who is not approved never sees the form', () => {
    for (const state of ['none', 'applied', 'waitlisted', 'declined', 'withdrawn', 'removed']) {
      view({}, fx(state));
      expect(screen.queryByTestId('submit-property')).toBeNull();
      expect(screen.queryByTestId('hero-submit')).toBeNull();
      cleanup();
    }
  });
});

/* ───────────── the container: request and re-read ───────────── */

function serve({ me, submit }) {
  mocks.authFetch.mockImplementation(async (url, opts = {}) => {
    if (url === ME) return res(200, me);
    if (url === SUBMIT && opts.method === 'POST') {
      if (submit === 'offline') throw new TypeError('Failed to fetch');
      return res(submit.status, submit.body);
    }
    return res(404, {});
  });
}

describe('YourDayWorkspaceClient: submitting', () => {
  it('POSTs the exact body with the signed-in fetch, then re-reads /me', async () => {
    const me = { ...fx(), synthetic: false };
    serve({ me, submit: { status: 201, body: { submission: { id: 's_new', status: 'received' } } } });
    render(h(YourDayWorkspaceClient, { timeZone: 'Australia/Brisbane' }));
    await screen.findByRole('heading', { name: 'Submit your property' });
    fill({ note: 'Auction 20 March' });
    fireEvent.click(submitBtn());
    await waitFor(() => expect(screen.getByTestId('submit-outcome').textContent).toMatch(/Property received/));
    const call = mocks.authFetch.mock.calls.find(([u]) => u === SUBMIT);
    expect(call[1].method).toBe('POST');
    expect(call[1].headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(call[1].body)).toEqual({ url: LISTING, note: 'Auction 20 March', confirmAuthorised: true });
    await waitFor(() => expect(mocks.authFetch.mock.calls.filter(([u]) => u === ME)).toHaveLength(2));
  });

  it('a server reason is shown as friendly copy, and /me is read again', async () => {
    serve({ me: fx(), submit: { status: 429, body: { error: 'Too many', reason: 'too-many' } } });
    render(h(YourDayWorkspaceClient));
    await screen.findByRole('heading', { name: 'Submit your property' });
    fill();
    fireEvent.click(submitBtn());
    await waitFor(() => expect(screen.getByTestId('submit-outcome').textContent).toMatch(/daily limit/));
    await waitFor(() => expect(mocks.authFetch.mock.calls.filter(([u]) => u === ME)).toHaveLength(2));
  });

  it('offline: says so and keeps the link', async () => {
    serve({ me: fx(), submit: 'offline' });
    render(h(YourDayWorkspaceClient));
    await screen.findByRole('heading', { name: 'Submit your property' });
    fill();
    fireEvent.click(submitBtn());
    await waitFor(() => expect(screen.getByTestId('submit-outcome').textContent).toMatch(/couldn’t reach Premarket/));
    expect(screen.getByLabelText('Listing link').value).toBe(LISTING);
  });

  it('fixture mode: no network; a new link appears as Received, a repeated link is "already submitted"', async () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(h(YourDayWorkspaceClient, { fixture: fx(), initialNowMs: NOW, timeZone: 'Australia/Brisbane' }));
    const before = screen.getAllByTestId('submission-item').length;
    fill();
    fireEvent.click(submitBtn());
    await waitFor(() => expect(screen.getAllByTestId('submission-item')).toHaveLength(before + 1));
    const first = screen.getAllByTestId('submission-item')[0];
    expect(first.getAttribute('data-status')).toBe('received');
    expect(within(first).getByTestId('submission-status').textContent).toBe('Received');
    expect(within(first).getByText('office.example.com')).toBeTruthy();
    fill();
    fireEvent.click(submitBtn());
    await waitFor(() => expect(screen.getByTestId('submit-outcome').textContent).toMatch(/already submitted this property/));
    expect(screen.getAllByTestId('submission-item')).toHaveLength(before + 1);
    expect(mocks.authFetch).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('fixture mode with a forced reason previews that answer', async () => {
    authState = { user: null, loading: false, signOut: mocks.signOut };
    render(h(YourDayWorkspaceClient, { fixture: fx(), fixtureSubmitReason: 'unsupported-url', initialNowMs: NOW }));
    fill();
    fireEvent.click(submitBtn());
    await waitFor(() => expect(screen.getByTestId('submit-outcome').textContent).toMatch(/can’t use that link/));
  });
});
