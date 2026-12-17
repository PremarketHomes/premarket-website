// @vitest-environment jsdom
/**
 * The Your Day branded auth journey and activation flow, rendered with Firebase and the network mocked:
 * sign-in → the right Your Day screen; forgotten password → the same answer whatever the email; reset → signed in;
 * activation link → password (new) or sign-in (existing) → optional photo → terms → dashboard.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

const m = vi.hoisted(() => ({
  signIn: vi.fn(), verifyCode: vi.fn(), confirmReset: vi.fn(), fbSignOut: vi.fn(), updateDoc: vi.fn(),
  authFetch: vi.fn(), replace: vi.fn(), params: new URLSearchParams(),
}));
vi.mock('firebase/auth', () => ({
  signInWithEmailAndPassword: (...a) => m.signIn(...a),
  verifyPasswordResetCode: (...a) => m.verifyCode(...a),
  confirmPasswordReset: (...a) => m.confirmReset(...a),
  signOut: (...a) => m.fbSignOut(...a),
}));
vi.mock('firebase/firestore', () => ({ doc: (_db, col, id) => ({ path: `${col}/${id}` }), updateDoc: (...a) => m.updateDoc(...a) }));
vi.mock('../../src/app/firebase/clientApp', () => ({ auth: { name: 'auth' }, db: { name: 'db' } }));
let authState;
vi.mock('../../src/app/context/AuthContext', () => ({ useAuth: () => authState }));
vi.mock('../../src/app/utils/authFetch', () => ({ authFetch: (...a) => m.authFetch(...a) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: m.replace, push: vi.fn() }), useSearchParams: () => m.params, notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }) => React.createElement('a', { href, ...r }, children) }));
vi.mock('next/image', () => ({ default: ({ alt }) => React.createElement('img', { alt }) }));

const { SignInScreen, ForgotPasswordScreen, ResetPasswordScreen, yourDayHome } = await import('../../src/app/yourday/_components/YourDayAuth');
const { default: ActivationFlow } = await import('../../src/app/yourday/_components/ActivationFlow');
const { YOURDAY } = await import('../../src/app/utils/events/yourday');

const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
const h = React.createElement;
const ME = `/api/events/${YOURDAY.id}/me`;

beforeEach(() => {
  Object.values(m).forEach((f) => typeof f?.mockReset === 'function' && f.mockReset());
  m.params = new URLSearchParams();
  authState = { user: null, userData: null, loading: false, refreshUserData: vi.fn(async () => true) };
  m.authFetch.mockResolvedValue(res(404, {}));
  global.fetch = vi.fn(async () => res(200, { ok: true }));
  window.history.replaceState(null, '', '/');
});
afterEach(cleanup);

describe('where a signed-in account belongs', () => {
  it('invited → activation; participant → workspace (or a safe return path); leader → leadership; else register', async () => {
    m.authFetch.mockImplementation(async (url) => (url === ME ? res(200, { participant: { status: 'invited' } }) : res(403, {})));
    expect(await yourDayHome('/dashboard/yourday/leadership')).toBe('/yourday/activate'); // activation comes first
    m.authFetch.mockImplementation(async (url) => (url === ME ? res(200, { participant: { status: 'approved' } }) : res(403, {})));
    expect(await yourDayHome(null)).toBe('/dashboard/yourday');
    expect(await yourDayHome('https://evil.example')).toBe('/dashboard/yourday');
    m.authFetch.mockImplementation(async (url) => (url === ME ? res(200, { participant: null }) : res(200, {})));
    expect(await yourDayHome(null)).toBe('/dashboard/yourday/leadership');
    m.authFetch.mockImplementation(async (url) => (url === ME ? res(200, { participant: null }) : res(403, {})));
    expect(await yourDayHome(null)).toBe('/yourday/register');
  });
});

describe('Your Day sign-in', () => {
  it('signs in with the existing Premarket account, then goes to the Your Day dashboard (never the generic login)', async () => {
    m.signIn.mockResolvedValue({ user: { uid: 'u1' } });
    const { rerender } = render(h(SignInScreen));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Sign in to Your Day 2027/);
    expect(screen.getByRole('link', { name: /Forgotten your password/ }).getAttribute('href')).toBe('/yourday/forgot-password');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' agent@example.com ' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-pass' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/ }));
    await waitFor(() => expect(m.signIn).toHaveBeenCalledWith({ name: 'auth' }, 'agent@example.com', 'secret-pass'));
    // Firebase confirms the session: the page routes to the account's Your Day home.
    m.authFetch.mockImplementation(async (url) => (url === ME ? res(200, { participant: { status: 'approved' } }) : res(404, {})));
    authState = { ...authState, user: { uid: 'u1' } };
    rerender(h(SignInScreen));
    await waitFor(() => expect(m.replace).toHaveBeenCalledWith('/dashboard/yourday'));
  });

  it('a hostile returnTo is ignored and never reaches the forgotten-password link', async () => {
    m.params = new URLSearchParams('returnTo=//evil.example');
    render(h(SignInScreen));
    expect(screen.getByRole('link', { name: /Forgotten your password/ }).getAttribute('href')).toBe('/yourday/forgot-password');
    expect(screen.getByText('Agent login')).toBeTruthy(); // a hostile value never turns on the leadership wording
  });

  it('Agent Login (the landing page link): agent wording, with a way to register', () => {
    m.params = new URL('/yourday/sign-in', 'https://x.example').searchParams;
    render(h(SignInScreen));
    expect(screen.getByText('Agent login')).toBeTruthy();
    expect(screen.getByText(/You’ll go straight to your Your Day dashboard/)).toBeTruthy();
    expect(screen.getByText(/New to Your Day\?/)).toBeTruthy();
  });

  it('Leadership Login (the landing page link): the same sign-in, leadership wording, returning to leadership reporting', async () => {
    m.params = new URL('/yourday/sign-in?returnTo=/dashboard/yourday/leadership', 'https://x.example').searchParams;
    m.signIn.mockResolvedValue({ user: { uid: 'lead' } });
    const { rerender } = render(h(SignInScreen));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Sign in to Your Day 2027/);
    expect(screen.getByText('Leadership login')).toBeTruthy();
    expect(screen.getByText(/You’ll go straight to Your Day leadership reporting/)).toBeTruthy();
    expect(screen.getByText('Leadership access is set up by Premarket.')).toBeTruthy();
    expect(screen.queryByText(/New to Your Day\?/)).toBeNull();
    expect(screen.getByRole('link', { name: /Forgotten your password/ }).getAttribute('href')).toBe(`/yourday/forgot-password?returnTo=${encodeURIComponent('/dashboard/yourday/leadership')}`);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'leader@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-pass' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/ }));
    await waitFor(() => expect(m.signIn).toHaveBeenCalled());
    m.authFetch.mockImplementation(async (url) => (url === ME ? res(200, { participant: null }) : res(200, {})));
    authState = { ...authState, user: { uid: 'lead' } };
    rerender(h(SignInScreen));
    await waitFor(() => expect(m.replace).toHaveBeenCalledWith('/dashboard/yourday/leadership'));
  });
});

describe('forgotten password', () => {
  it('the same confirmation whatever the email (nothing reveals whether an account exists)', async () => {
    render(h(ForgotPasswordScreen));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'someone@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /reset link|Send/i }));
    await waitFor(() => expect(screen.getByTestId('yd-recovery-sent')).toBeTruthy());
    expect(global.fetch).toHaveBeenCalledWith(`/api/events/${YOURDAY.id}/password-recovery`, expect.objectContaining({ method: 'POST', body: JSON.stringify({ email: 'someone@example.com' }) }));
  });
});

describe('choose a new password', () => {
  it('checks the code, sets the password with Firebase, signs in and goes to Your Day', async () => {
    m.params = new URLSearchParams('oobCode=CODE123');
    m.verifyCode.mockResolvedValue('agent@example.com');
    m.confirmReset.mockResolvedValue();
    m.signIn.mockResolvedValue({ user: { uid: 'u1' } });
    m.authFetch.mockImplementation(async (url) => (url === ME ? res(200, { participant: { status: 'approved' } }) : res(404, {})));
    render(h(ResetPasswordScreen));
    await screen.findByTestId('yd-reset-form');
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'brand-new-pass' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'brand-new-pass' } });
    fireEvent.click(screen.getByRole('button', { name: /password/i }));
    await waitFor(() => expect(m.confirmReset).toHaveBeenCalledWith({ name: 'auth' }, 'CODE123', 'brand-new-pass'));
    await waitFor(() => expect(m.replace).toHaveBeenCalledWith('/dashboard/yourday'));
  });

  it('an expired or used link says so, with a way to ask for a new one', async () => {
    m.params = new URLSearchParams('oobCode=OLD');
    m.verifyCode.mockRejectedValue({ code: 'auth/expired-action-code' });
    render(h(ResetPasswordScreen));
    expect((await screen.findByTestId('yd-reset-invalid')).textContent).toMatch(/expired/);
  });
});

describe('activation', () => {
  const invite = (over = {}) => ({ firstName: 'Ava', officeName: 'Harcourts Demo Brisbane', country: 'AU', needsPassword: true, existingAccount: false, emailHint: 'a••••••@example.test', hasPhoto: false, activated: false, status: 'invited', ...over });

  it('a new prepared account: the link opens a password step (and the token is taken out of the address bar)', async () => {
    window.history.replaceState(null, '', '/yourday/activate?t=TOKEN1');
    m.params = new URLSearchParams('t=TOKEN1');
    global.fetch = vi.fn(async (url, init) => (JSON.parse(init.body).intent === 'password' ? res(200, { oobCode: 'OOB' }) : res(200, invite())));
    m.verifyCode.mockResolvedValue('ava@example.test');
    render(h(ActivationFlow));
    expect(await screen.findByTestId('yd-set-password')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ava, your Your Day workspace is ready');
    // Prepared workspace, not a reserved place: properties are sent in from the dashboard after activation.
    expect(document.body.textContent).toContain('A$199 value each, $0 to pay');
    expect(document.body.textContent).toMatch(/Once you’re in, send us your property links and Premarket builds each\s+sponsored campaign for you/);
    expect(window.location.search).toBe('');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: /Save password/ }));
    expect(await screen.findByText('Use at least 8 characters.')).toBeTruthy();
    expect(m.confirmReset).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'ava-new-pass-1' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'ava-new-pass-1' } });
    fireEvent.click(screen.getByRole('button', { name: /Save password/ }));
    await waitFor(() => expect(m.confirmReset).toHaveBeenCalledWith({ name: 'auth' }, 'OOB', 'ava-new-pass-1'));
    expect(m.signIn).toHaveBeenCalledWith({ name: 'auth' }, 'ava@example.test', 'ava-new-pass-1');
  });

  it('an existing Premarket agent signs in with their own password: no reset is ever requested', async () => {
    m.params = new URLSearchParams('t=TOKEN2');
    global.fetch = vi.fn(async () => res(200, invite({ needsPassword: false, existingAccount: true, firstName: 'Sam' })));
    render(h(ActivationFlow));
    expect(await screen.findByTestId('yd-existing-sign-in')).toBeTruthy();
    expect(screen.getByText(/stay exactly as they are/)).toBeTruthy();
    expect(screen.queryByTestId('yd-set-password')).toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(1); // inspect only
  });

  it('signed in: photo (optional, skippable) → terms → activate → the Your Day dashboard', async () => {
    authState = { ...authState, user: { uid: 'ava', email: 'ava@example.test' }, userData: { firstName: 'Ava', lastName: 'Roster', avatar: null } };
    const participant = { status: 'invited', country: 'AU', declaredOffice: { name: 'Harcourts Demo Brisbane' } };
    let activateBody = null;
    m.authFetch.mockImplementation(async (url, init) => {
      if (url === ME) return res(200, { event: { sponsorship: { cap: 100, valueAmount: 199 } }, participant });
      if (url === `/api/events/${YOURDAY.id}/activate`) { activateBody = JSON.parse(init.body); return res(200, { activated: true, participant: { ...participant, status: 'approved' } }); }
      return res(404, {});
    });
    render(h(ActivationFlow));
    expect(await screen.findByTestId('yd-photo-step')).toBeTruthy();
    fireEvent.click(screen.getByTestId('yd-photo-skip'));
    expect(await screen.findByTestId('yd-terms-step')).toBeTruthy();
    expect(screen.getByText(/Leading Your Day Agents/)).toBeTruthy();
    expect(screen.getByText('A$199 value, $0 to pay')).toBeTruthy();
    // Activation never reserves a place: properties are submitted from the dashboard afterwards.
    expect(screen.getByText(/Activating doesn’t use a sponsored place/).textContent).toMatch(/submit your property links from your Your Day dashboard/);
    expect(document.body.textContent).not.toMatch(/reserved for you when you activate|sponsored campaign entitlement/);
    expect(document.body.textContent).toMatch(/send us your property links and Premarket builds each\s+sponsored campaign for you/);
    fireEvent.click(screen.getByRole('button', { name: /Activate and open my dashboard/ }));
    expect(await screen.findByText(/Please accept the Your Day participation terms/)).toBeTruthy();
    expect(activateBody).toBeNull();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Activate and open my dashboard/ }));
    await waitFor(() => expect(m.replace).toHaveBeenCalledWith('/dashboard/yourday'));
    expect(activateBody).toEqual({ acceptTerms: true, termsVersion: YOURDAY.termsVersion });
    expect(m.updateDoc).not.toHaveBeenCalled(); // skipping the photo changes nothing
  });

  it('an account that already has a photo goes straight to the terms', async () => {
    authState = { ...authState, user: { uid: 'sam' }, userData: { firstName: 'Sam', avatar: 'https://cdn.example/sam.jpg' } };
    m.authFetch.mockImplementation(async (url) => (url === ME ? res(200, { participant: { status: 'invited', country: 'NZ' } }) : res(404, {})));
    render(h(ActivationFlow));
    expect(await screen.findByTestId('yd-terms-step')).toBeTruthy();
    expect(screen.getByText('New Zealand')).toBeTruthy();
  });

  it('an already-active participant is sent to their dashboard; a bad link explains itself', async () => {
    authState = { ...authState, user: { uid: 'x' } };
    m.authFetch.mockImplementation(async (url) => (url === ME ? res(200, { participant: { status: 'approved', country: 'AU' } }) : res(404, {})));
    render(h(ActivationFlow));
    await waitFor(() => expect(m.replace).toHaveBeenCalledWith('/dashboard/yourday'));
    cleanup();
    authState = { ...authState, user: null };
    m.params = new URLSearchParams('t=BAD');
    global.fetch = vi.fn(async () => res(404, { error: 'This activation link isn’t valid.' }));
    render(h(ActivationFlow));
    expect((await screen.findByTestId('yd-link-problem')).textContent).toMatch(/isn’t valid/);
  });
});
