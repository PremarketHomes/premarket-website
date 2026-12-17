'use client';

/**
 * Your Day branded sign-in, password recovery and password reset. The same Firebase Auth accounts and sessions as the
 * rest of Premarket: only the screens are branded, and every destination is a validated Your Day path
 * (_lib/auth.js safeYourDayReturnTo), so a crafted link can never send someone off-site.
 */
import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { confirmPasswordReset, signInWithEmailAndPassword, verifyPasswordResetCode } from 'firebase/auth';
import { ArrowRight, CircleCheck, KeyRound, LogIn, MailCheck } from 'lucide-react';
import { auth } from '../../firebase/clientApp';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../utils/authFetch';
import { YOURDAY } from '../../utils/events/yourday';
import { ME_URL, REGISTER_PATH, authErrorCopy } from '../_lib/landing';
import {
  FORGOT_PATH, SIGN_IN_PATH, ACTIVATE_PATH, WORKSPACE_PATH, LEADERSHIP_PATH, afterSignInDestination, safeYourDayReturnTo,
  validateNewPassword, resetErrorCopy, MIN_PASSWORD_LENGTH,
} from '../_lib/auth';
import { YourDayHeader, YourDayFooter, btn } from './YourDayChrome';
import { inputClass, Busy, Alert, Field, useFocusOnMount, LoadingLabel } from './ydForm';

const STAGING = process.env.NEXT_PUBLIC_PREMARKET_STAGING === '1';
const LEADERSHIP_URL = `/api/events/${YOURDAY.id}/leadership`;
const RECOVERY_URL = `/api/events/${YOURDAY.id}/password-recovery`;

/**
 * Where a signed-in account belongs in Your Day: a validated return path if one was given; otherwise an invited
 * (roster-prepared) agent goes to activation, a participant to their workspace, a leadership account to the
 * leadership dashboard, and anyone else to registration.
 */
export async function yourDayHome(returnTo) {
  const safe = safeYourDayReturnTo(returnTo);
  try {
    const res = await authFetch(ME_URL, { cache: 'no-store' });
    if (res.ok) {
      const me = await res.json();
      const status = me?.participant?.status;
      if (status === 'invited') return ACTIVATE_PATH;
      if (safe) return safe;
      if (status) return WORKSPACE_PATH;
    }
    if (safe) return safe;
    const lead = await authFetch(LEADERSHIP_URL, { cache: 'no-store' });
    if (lead.ok) return LEADERSHIP_PATH;
  } catch { /* fall through */ }
  return safe || REGISTER_PATH;
}

/** Layout shared by the three screens: the Your Day header, a navy panel and the form card. */
function AuthShell({ eyebrow, title, intro, children }) {
  return (
    <>
      <YourDayHeader>
        <Link href={`/${YOURDAY.slug}`} className={`${btn.headerLink} inline-flex`}>
          <span className="sm:hidden">Overview</span>
          <span className="hidden sm:inline">About Your Day</span>
        </Link>
        <Link href={REGISTER_PATH} className={btn.headerCta}>Register</Link>
      </YourDayHeader>
      <main id="main" className="bg-slate-50">
        <div className="mx-auto grid max-w-5xl gap-8 px-5 py-10 sm:py-14 lg:grid-cols-12 lg:gap-10 lg:py-20">
          <aside className="lg:col-span-5">
            <div className="relative overflow-hidden rounded-3xl bg-(--yd-navy) p-7 text-white sm:p-9 lg:sticky lg:top-32">
              <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-(--yd-blue)/15 blur-3xl" />
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-(--yd-blue)">{eyebrow}</p>
              <h1 className="mt-3 text-3xl leading-tight font-semibold tracking-[-0.025em] text-balance sm:text-4xl">{title}</h1>
              <p className="mt-4 leading-relaxed text-white/80">{intro}</p>
            </div>
          </aside>
          <div className="lg:col-span-7">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-[0_20px_50px_-30px_rgba(0,31,73,0.35)] sm:p-9">
              {children}
            </div>
          </div>
        </div>
      </main>
      <YourDayFooter />
    </>
  );
}

/* ───────────────────────────── sign in ───────────────────────────── */

export function SignInScreen() {
  const id = useId();
  const router = useRouter();
  const params = useSearchParams();
  const returnTo = params.get('returnTo');
  const { user, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [routing, setRouting] = useState(false);
  const [error, setError] = useState(null);
  const signedOut = params.get('signedOut') === '1';
  const reset = params.get('reset') === '1';

  // Already signed in (or just signed in): go to the right Your Day screen.
  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;
    setRouting(true);
    yourDayHome(returnTo).then((dest) => { if (!cancelled) router.replace(dest); });
    return () => { cancelled = true; };
  }, [loading, user, returnTo, router]);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      // The same non-blocking follow-up as the main sign-in page (finalises an invited account's first sign-in).
      authFetch('/api/offices/activate', { method: 'POST' }).catch(() => {});
    } catch (err) {
      setError(authErrorCopy(err?.code));
      setBusy(false);
    }
  };

  const forgotHref = returnTo && safeYourDayReturnTo(returnTo) ? `${FORGOT_PATH}?returnTo=${encodeURIComponent(safeYourDayReturnTo(returnTo))}` : FORGOT_PATH;
  // "Leadership Login" on the landing page is this same sign-in, returning to the leadership dashboard.
  const forLeaders = safeYourDayReturnTo(returnTo)?.split(/[?#]/)[0] === LEADERSHIP_PATH;
  const shell = forLeaders
    ? { eyebrow: 'Leadership login', intro: 'Use your Premarket email and password. You’ll go straight to Your Day leadership reporting.' }
    : { eyebrow: 'Agent login', intro: 'Use your Premarket email and password. You’ll go straight to your Your Day dashboard.' };
  return (
    <AuthShell eyebrow={shell.eyebrow} title={`Sign in to ${YOURDAY.shortName} 2027`} intro={shell.intro}>
      {loading || routing ? <Busy label={routing ? (forLeaders ? 'Opening Your Day leadership reporting' : 'Opening your Your Day dashboard') : 'Loading'} /> : (
        <form onSubmit={submit} noValidate className="space-y-5" data-testid="yd-sign-in-form">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-(--yd-navy)/[0.06]"><LogIn className="h-5 w-5 text-(--yd-navy)" aria-hidden="true" /></span>
            <h2 className="text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy)">Welcome back</h2>
          </div>
          {signedOut && <Alert tone="info">You’ve signed out of Your Day.</Alert>}
          {reset && <Alert tone="info">Your password has been changed. Sign in with your new password.</Alert>}
          <Field id={`${id}-email`} label="Email">
            <input id={`${id}-email`} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass(false)} />
          </Field>
          <Field id={`${id}-password`} label="Password">
            <input id={`${id}-password`} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass(false)} />
          </Field>
          {error && <Alert>{error}</Alert>}
          <button type="submit" disabled={busy} className={`${btn.primaryOnLight} w-full`}>
            {busy ? <LoadingLabel>Signing in…</LoadingLabel> : <>Sign in <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
          </button>
          <div className="flex flex-col items-center gap-2 text-sm text-slate-600 sm:flex-row sm:justify-between">
            <Link href={forgotHref} className={btn.textLink}>Forgotten your password?</Link>
            {forLeaders
              ? <span>Leadership access is set up by Premarket.</span>
              : <span>New to Your Day? <Link href={REGISTER_PATH} className={btn.textLink}>Register</Link></span>}
          </div>
        </form>
      )}
    </AuthShell>
  );
}

/* ───────────────────────────── forgotten password ───────────────────────────── */

export function ForgotPasswordScreen() {
  const id = useId();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter the email address you use for Premarket.'); return; }
    setBusy(true);
    try {
      const res = await fetch(RECOVERY_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim() }) });
      if (res.ok) setSent(true);
      else setError(res.status === 400 ? 'Enter a valid email address.' : 'Something went wrong. Please try again.');
    } catch {
      setError('We couldn’t reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell eyebrow="Password help" title="Forgotten your password?" intro="Enter your Premarket email and we’ll send you a link to choose a new password.">
      {sent ? <RecoverySent email={email.trim()} /> : (
        <form onSubmit={submit} noValidate className="space-y-5" data-testid="yd-forgot-form">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-(--yd-navy)/[0.06]"><KeyRound className="h-5 w-5 text-(--yd-navy)" aria-hidden="true" /></span>
            <h2 className="text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy)">Reset your password</h2>
          </div>
          <Field id={`${id}-email`} label="Email">
            <input id={`${id}-email`} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass(false)} />
          </Field>
          {error && <Alert>{error}</Alert>}
          <button type="submit" disabled={busy} className={`${btn.primaryOnLight} w-full`}>
            {busy ? <LoadingLabel>Sending…</LoadingLabel> : <>Email me a reset link <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
          </button>
          <p className="text-center text-sm text-slate-600">Remembered it? <Link href={SIGN_IN_PATH} className={btn.textLink}>Back to sign in</Link></p>
        </form>
      )}
    </AuthShell>
  );
}

function RecoverySent({ email }) {
  const ref = useFocusOnMount();
  return (
    <div data-testid="yd-recovery-sent">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><MailCheck className="h-6 w-6" aria-hidden="true" /></span>
      <h2 ref={ref} tabIndex={-1} className="mt-5 text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy) outline-none">Check your email</h2>
      <p className="mt-3 text-lg leading-relaxed text-slate-600">
        If there’s a Premarket account for <span className="font-semibold text-slate-800">{email}</span>, we’ve sent it a link to choose a new
        password. The link works once and expires in an hour.
      </p>
      {STAGING && (
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Staging: emails are never sent. The reset email is recorded in the event console’s Emails tab, where its link can be opened.
        </p>
      )}
      <Link href={SIGN_IN_PATH} className={`${btn.ghostOnLight} mt-7`}>Back to sign in</Link>
    </div>
  );
}

/* ───────────────────────────── choose a new password ───────────────────────────── */

export function ResetPasswordScreen() {
  const id = useId();
  const router = useRouter();
  const params = useSearchParams();
  const oobCode = params.get('oobCode') || '';
  const setup = params.get('setup') === '1';
  const [state, setState] = useState({ status: 'checking', email: null, error: null });
  const [f, setF] = useState({ password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!oobCode) { setState({ status: 'invalid', email: null, error: resetErrorCopy('auth/invalid-action-code') }); return undefined; }
    verifyPasswordResetCode(auth, oobCode)
      .then((email) => { if (!cancelled) setState({ status: 'ready', email, error: null }); })
      .catch((err) => { if (!cancelled) setState({ status: 'invalid', email: null, error: resetErrorCopy(err?.code) }); });
    return () => { cancelled = true; };
  }, [oobCode]);

  const submit = async (e) => {
    e.preventDefault();
    setFormError(null);
    const errs = validateNewPassword(f.password, f.confirm);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await confirmPasswordReset(auth, oobCode, f.password);
    } catch (err) {
      setFormError(resetErrorCopy(err?.code));
      setBusy(false);
      return;
    }
    try {
      await signInWithEmailAndPassword(auth, state.email, f.password);
      authFetch('/api/offices/activate', { method: 'POST' }).catch(() => {});
      setState((s) => ({ ...s, status: 'done' }));
      router.replace(await yourDayHome(null));
    } catch {
      // The password is changed; signing in is the only thing that didn't work. Send them to sign in.
      router.replace(`${SIGN_IN_PATH}?reset=1`);
    }
  };

  const title = setup ? 'Set your password' : 'Choose a new password';
  return (
    <AuthShell eyebrow={setup ? 'Get started' : 'Password help'} title={title} intro={setup ? 'Choose a password for your Premarket account. You’ll go straight to Your Day.' : 'Choose a new password for your Premarket account. You’ll be signed in straight away.'}>
      {state.status === 'checking' || state.status === 'done' ? <Busy label={state.status === 'done' ? 'Signing you in' : 'Checking your link'} /> : state.status === 'invalid' ? (
        <div data-testid="yd-reset-invalid">
          <Alert>{state.error}</Alert>
          <Link href={FORGOT_PATH} className={`${btn.primaryOnLight} mt-6`}>Ask for a new link</Link>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-5" data-testid="yd-reset-form">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-(--yd-navy)/[0.06]"><CircleCheck className="h-5 w-5 text-(--yd-navy)" aria-hidden="true" /></span>
            <h2 className="text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy)">{title}</h2>
          </div>
          <p className="text-slate-600">For <span className="font-semibold text-slate-800">{state.email}</span></p>
          <Field id={`${id}-pw`} label="New password" error={errors.password} hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}>
            <input id={`${id}-pw`} type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF((x) => ({ ...x, password: e.target.value }))} aria-invalid={!!errors.password} className={inputClass(!!errors.password)} />
          </Field>
          <Field id={`${id}-confirm`} label="Confirm new password" error={errors.confirm}>
            <input id={`${id}-confirm`} type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF((x) => ({ ...x, confirm: e.target.value }))} aria-invalid={!!errors.confirm} className={inputClass(!!errors.confirm)} />
          </Field>
          {formError && <Alert>{formError}</Alert>}
          <button type="submit" disabled={busy} className={`${btn.primaryOnLight} w-full`}>
            {busy ? <LoadingLabel>Saving…</LoadingLabel> : <>Save password and continue <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
