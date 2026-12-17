'use client';

/**
 * Your Day activation: the agent's whole onboarding, on one branded screen.
 *
 *   1. Open the activation link (/yourday/activate?t=…), or arrive signed in with a prepared invitation.
 *   2. A prepared NEW account sets its password (Firebase's own reset code, minted only on submit), or an EXISTING
 *      Premarket agent signs in with the password they already have (never reset, never duplicated).
 *   3. Profile photo: optional, skipped automatically when the account already has one, and never blocks activation.
 *   4. Accept the participation terms (which disclose leadership reporting).
 *   5. The ready-to-use Your Day dashboard.
 * Everything else (name, email, office, country, eligibility, branding) was prepared by Premarket. Activation never
 * uses a sponsored place: places are used only when Premarket confirms a property the agent submits afterwards.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { confirmPasswordReset, signInWithEmailAndPassword, signOut, verifyPasswordResetCode } from 'firebase/auth';
import { doc, updateDoc } from 'firebase/firestore';
import { ArrowRight, Camera, CircleCheck, ImagePlus, KeyRound, LogIn, ShieldCheck } from 'lucide-react';
import { auth, db } from '../../firebase/clientApp';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../utils/authFetch';
import { isPlaceholderAvatar, getInitials } from '../../utils/avatar';
import { fitImageForUpload } from '../../utils/fitImageForUpload';
import { YOURDAY } from '../../utils/events/yourday';
import { ME_URL, TERMS_PATH, sponsorshipView, authErrorCopy, LEADERSHIP_REPORTING_SUMMARY } from '../_lib/landing';
import { FORGOT_PATH, WORKSPACE_PATH, validateNewPassword, resetErrorCopy, MIN_PASSWORD_LENGTH } from '../_lib/auth';
import { YourDayHeader, YourDayFooter, btn } from './YourDayChrome';
import { inputClass, Busy, Alert, Field, useFocusOnMount, LoadingLabel } from './ydForm';

const STAGING = process.env.NEXT_PUBLIC_PREMARKET_STAGING === '1';
const INVITATION_URL = `/api/events/${YOURDAY.id}/invitation`;
const ACTIVATE_URL = `/api/events/${YOURDAY.id}/activate`;

const STEPS = ['Your account', 'Profile photo', 'Terms', 'Your dashboard'];

async function postJson(url, body, { authed = false } = {}) {
  const f = authed ? authFetch : fetch;
  const res = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body: json };
}

/** Staging only (no file storage key there): a small square JPEG kept on the profile itself, so the demo still works. */
async function inlineAvatar(file, size = 256) {
  const bitmap = await createImageBitmap(file);
  const s = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  canvas.getContext('2d').drawImage(bitmap, (bitmap.width - s) / 2, (bitmap.height - s) / 2, s, s, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.82);
}

async function uploadProfilePhoto(file) {
  const fitted = await fitImageForUpload(file);
  const form = new FormData();
  form.append('file', fitted);
  const res = await authFetch('/api/upload-image', { method: 'POST', body: form }).catch(() => null);
  if (res?.ok) return (await res.json()).url;
  if (STAGING) return inlineAvatar(file);
  throw new Error('Your photo couldn’t be uploaded. You can skip this and add it later from Settings.');
}

export default function ActivationFlow() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, userData, loading, refreshUserData } = useAuth();
  // The token is read once, then removed from the address bar (it is a credential: keep it out of screenshots,
  // history and shared URLs).
  const tokenRef = useRef(null);
  if (tokenRef.current === null) tokenRef.current = params.get('t') || '';
  const token = tokenRef.current;
  useEffect(() => {
    if (token && typeof window !== 'undefined' && window.location.search.includes('t=')) window.history.replaceState(null, '', window.location.pathname);
  }, [token]);

  const [invite, setInvite] = useState({ status: token ? 'loading' : 'none', data: null, error: null });
  const [me, setMe] = useState({ status: 'idle', data: null });
  const [photoDone, setPhotoDone] = useState(false);
  const [finished, setFinished] = useState(false);

  // 1. What the link is for (read-only: opening the page changes nothing).
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    postJson(INVITATION_URL, { token }).then((r) => {
      if (cancelled) return;
      setInvite(r.ok ? { status: 'ready', data: r.body, error: null } : { status: 'error', data: null, error: r.body?.error || 'This activation link isn’t valid.' });
    }).catch(() => { if (!cancelled) setInvite({ status: 'error', data: null, error: 'We couldn’t reach the server. Check your connection and try again.' }); });
    return () => { cancelled = true; };
  }, [token]);

  // The signed-in account's own Your Day record.
  const uid = user?.uid || null;
  const loadMe = useCallback(async () => {
    setMe({ status: 'loading', data: null });
    try {
      const res = await authFetch(ME_URL, { cache: 'no-store' });
      setMe(res.ok ? { status: 'ready', data: await res.json() } : { status: 'error', data: null });
    } catch { setMe({ status: 'error', data: null }); }
  }, []);
  useEffect(() => { if (uid) loadMe(); else setMe({ status: 'idle', data: null }); }, [uid, loadMe]);

  const participant = me.data?.participant || null;
  const alreadyActive = participant && participant.status !== 'invited';
  useEffect(() => {
    if (alreadyActive && !finished) router.replace(WORKSPACE_PATH);
  }, [alreadyActive, finished, router]);

  const view = sponsorshipView(YOURDAY, me.data?.event || null);
  const inv = invite.data;
  const hasPhoto = !!userData && !isPlaceholderAvatar(userData.avatar);

  // Which step is on screen.
  let step; let body;
  if (loading || invite.status === 'loading' || (uid && (me.status === 'loading' || me.status === 'idle'))) {
    step = 0; body = <Busy label="Preparing your workspace" />;
  } else if (invite.status === 'error') {
    step = 0; body = <LinkProblem message={invite.error} signedIn={!!uid} />;
  } else if (!uid) {
    step = 0;
    if (!inv) body = <NoInvitation />;
    else if (inv.needsPassword) body = <SetPassword token={token} invite={inv} />;
    else body = <SignInExisting invite={inv} />;
  } else if (me.status === 'error') {
    step = 0; body = <Alert>We couldn’t load your Your Day details. Please refresh the page.</Alert>;
  } else if (!participant) {
    step = 0; body = <WrongAccount invite={inv} email={user.email} />;
  } else if (alreadyActive || finished) {
    step = 3; body = <Busy label="Opening your Your Day dashboard" />;
  } else if (!hasPhoto && !photoDone) {
    step = 1; body = <PhotoStep user={user} userData={userData} onDone={async () => { await refreshUserData?.(); setPhotoDone(true); }} />;
  } else {
    step = 2; body = <TermsStep token={token} view={view} participant={participant} onActivated={() => { setFinished(true); router.replace(WORKSPACE_PATH); }} />;
  }

  const firstName = inv?.firstName || userData?.firstName || '';
  return (
    <>
      <YourDayHeader>
        <Link href={`/${YOURDAY.slug}`} className={`${btn.headerLink} inline-flex`}>
          <span className="sm:hidden">Overview</span>
          <span className="hidden sm:inline">About Your Day</span>
        </Link>
      </YourDayHeader>
      <main id="main" className="bg-slate-50">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:py-14 lg:grid-cols-12 lg:gap-12 lg:py-20">
          <aside className="lg:col-span-5">
            <div className="relative overflow-hidden rounded-3xl bg-(--yd-navy) p-7 text-white sm:p-9 lg:sticky lg:top-32">
              <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-(--yd-blue)/15 blur-3xl" />
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-(--yd-blue)">Activate</p>
              <h1 className="mt-3 text-3xl leading-tight font-semibold tracking-[-0.025em] text-balance sm:text-4xl">
                {firstName ? `${firstName}, your Your Day workspace is ready` : 'Your Your Day workspace is ready'}
              </h1>
              <p className="mt-4 leading-relaxed text-white/80">
                Premarket has prepared everything: your details{inv?.officeName ? ` (${inv.officeName})` : ''}, the Harcourts Your Day
                branding and your workspace. Once you&rsquo;re in, send us your property links and Premarket builds each
                sponsored campaign for you ({view.value} value each, {view.payable} to pay).
              </p>
              <ol className="mt-7 grid grid-cols-4 gap-2 border-t border-white/15 pt-5 text-xs" aria-label="Activation steps">
                {STEPS.map((s, i) => (
                  <li key={s} aria-current={i === step ? 'step' : undefined} className="flex flex-col gap-2">
                    <span className={`h-1 rounded-full ${i === step ? 'bg-(--yd-blue)' : i < step ? 'bg-white/70' : 'bg-white/20'}`} />
                    <span className={i === step ? 'font-semibold text-white' : 'text-white/70'}><span className="sr-only">Step {i + 1}: </span>{s}</span>
                  </li>
                ))}
              </ol>
            </div>
          </aside>
          <div className="lg:col-span-7">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-[0_20px_50px_-30px_rgba(0,31,73,0.35)] sm:p-9" data-testid="yd-activation-card">
              {body}
            </div>
          </div>
        </div>
      </main>
      <YourDayFooter />
    </>
  );
}

function StepHeading({ Icon, children }) {
  const ref = useFocusOnMount();
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-(--yd-navy)/[0.06]"><Icon className="h-5 w-5 text-(--yd-navy)" aria-hidden="true" /></span>
      <h2 ref={ref} tabIndex={-1} className="text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy) outline-none">{children}</h2>
    </div>
  );
}

/* ───────── account ───────── */

function SetPassword({ token, invite }) {
  const id = useId();
  const [f, setF] = useState({ password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    const errs = validateNewPassword(f.password, f.confirm);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r = await postJson(INVITATION_URL, { token, intent: 'password' });
      if (!r.ok) { setError(r.body?.error || 'Something went wrong. Please try again.'); setBusy(false); return; }
      if (r.body.alreadyActive) { setError('This account already has a password. Sign in with it instead.'); setBusy(false); return; }
      const email = await verifyPasswordResetCode(auth, r.body.oobCode);
      await confirmPasswordReset(auth, r.body.oobCode, f.password);
      await signInWithEmailAndPassword(auth, email, f.password);
      authFetch('/api/offices/activate', { method: 'POST' }).catch(() => {});
      // The page moves on by itself once the session is in place.
    } catch (err) {
      setError(resetErrorCopy(err?.code));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5" data-testid="yd-set-password">
      <StepHeading Icon={KeyRound}>Set your password</StepHeading>
      <p className="text-slate-600">
        Your Premarket account{invite.emailHint ? <> (<span className="font-medium text-slate-800">{invite.emailHint}</span>)</> : null} is ready. Choose a password to finish setting it up.
      </p>
      <Field id={`${id}-pw`} label="Password" error={errors.password} hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}>
        <input id={`${id}-pw`} type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF((x) => ({ ...x, password: e.target.value }))} aria-invalid={!!errors.password} className={inputClass(!!errors.password)} />
      </Field>
      <Field id={`${id}-confirm`} label="Confirm password" error={errors.confirm}>
        <input id={`${id}-confirm`} type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF((x) => ({ ...x, confirm: e.target.value }))} aria-invalid={!!errors.confirm} className={inputClass(!!errors.confirm)} />
      </Field>
      {error && <Alert>{error}</Alert>}
      <button type="submit" disabled={busy} className={`${btn.primaryOnLight} w-full`}>
        {busy ? <LoadingLabel>Setting up…</LoadingLabel> : <>Save password and continue <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
      </button>
    </form>
  );
}

function SignInExisting({ invite }) {
  const id = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      authFetch('/api/offices/activate', { method: 'POST' }).catch(() => {});
    } catch (err) {
      setError(authErrorCopy(err?.code));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-5" data-testid="yd-existing-sign-in">
      <StepHeading Icon={LogIn}>Sign in with your Premarket account</StepHeading>
      <p className="text-slate-600">
        You already have a Premarket account{invite.emailHint ? <> (<span className="font-medium text-slate-800">{invite.emailHint}</span>)</> : null}.
        Sign in with your existing password: your account, office and campaigns stay exactly as they are.
      </p>
      <Field id={`${id}-email`} label="Email">
        <input id={`${id}-email`} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass(false)} />
      </Field>
      <Field id={`${id}-password`} label="Password">
        <input id={`${id}-password`} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass(false)} />
      </Field>
      {error && <Alert>{error}</Alert>}
      <button type="submit" disabled={busy} className={`${btn.primaryOnLight} w-full`}>
        {busy ? <LoadingLabel>Signing in…</LoadingLabel> : <>Sign in and continue <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
      </button>
      <p className="text-center text-sm"><Link href={FORGOT_PATH} className={btn.textLink}>Forgotten your password?</Link></p>
    </form>
  );
}

function WrongAccount({ invite, email }) {
  return (
    <div data-testid="yd-wrong-account">
      <StepHeading Icon={LogIn}>This invitation is for another account</StepHeading>
      <p className="mt-4 text-slate-600">
        You’re signed in as <span className="font-semibold text-slate-800">{email}</span>, which has no Your Day invitation
        {invite?.emailHint ? <>. This invitation was sent to <span className="font-semibold text-slate-800">{invite.emailHint}</span></> : null}.
      </p>
      <button type="button" onClick={() => signOut(auth)} className={`${btn.primaryOnLight} mt-6`}>Sign out and continue</button>
    </div>
  );
}

function NoInvitation() {
  return (
    <div>
      <StepHeading Icon={ShieldCheck}>Open your activation link</StepHeading>
      <p className="mt-4 text-slate-600">Use the activation link in your Your Day email, or sign in if you’ve already activated.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href={`/${YOURDAY.slug}/sign-in`} className={btn.primaryOnLight}>Sign in</Link>
        <Link href={`/${YOURDAY.slug}/register`} className={btn.ghostOnLight}>Register instead</Link>
      </div>
    </div>
  );
}

function LinkProblem({ message, signedIn }) {
  return (
    <div data-testid="yd-link-problem">
      <StepHeading Icon={ShieldCheck}>We couldn’t use this link</StepHeading>
      <div className="mt-5"><Alert>{message}</Alert></div>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href={signedIn ? WORKSPACE_PATH : `/${YOURDAY.slug}/sign-in`} className={btn.primaryOnLight}>{signedIn ? 'Go to my Your Day dashboard' : 'Sign in'}</Link>
        <Link href="/contact" className={btn.ghostOnLight}>Contact Premarket</Link>
      </div>
    </div>
  );
}

/* ───────── photo ───────── */

function PhotoStep({ user, userData, onDone }) {
  const id = useId();
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const choose = (e) => {
    const f = e.target.files?.[0];
    setError(null);
    if (!f) return;
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(f.type)) { setError('Choose a JPEG, PNG or WebP photo.'); return; }
    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };

  const save = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const url = await uploadProfilePhoto(file);
      await updateDoc(doc(db, 'users', user.uid), { avatar: url });
      await onDone();
    } catch (err) {
      setError(err?.message || 'Your photo couldn’t be saved. You can skip this and add it later.');
      setBusy(false);
    }
  };

  const initials = getInitials(userData?.firstName, userData?.lastName);
  return (
    <div className="space-y-5" data-testid="yd-photo-step">
      <StepHeading Icon={Camera}>Add your profile photo</StepHeading>
      <p className="text-slate-600">Buyers see it on your Your Day campaign pages, and Harcourts leadership sees it in Your Day reporting. You can skip this and add it later.</p>
      <div className="flex items-center gap-5">
        <span className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full bg-(--yd-navy) text-2xl font-semibold text-white ring-4 ring-slate-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview ? <img src={preview} alt="Your new profile photo" className="h-full w-full object-cover" /> : (initials || <Camera className="h-7 w-7" aria-hidden="true" />)}
        </span>
        <label htmlFor={`${id}-file`} className={`${btn.ghostOnLight} cursor-pointer`}>
          <ImagePlus className="h-4 w-4" aria-hidden="true" /> {file ? 'Choose a different photo' : 'Choose a photo'}
        </label>
        <input id={`${id}-file`} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" onChange={choose} className="sr-only" />
      </div>
      {STAGING && <p className="text-xs text-slate-500">Staging: file storage isn’t connected here, so a small copy of the photo is kept on the demo profile instead.</p>}
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-col gap-3 sm:flex-row">
        <button type="button" onClick={save} disabled={!file || busy} className={`${btn.primaryOnLight} sm:flex-1`}>
          {busy ? <LoadingLabel>Saving…</LoadingLabel> : <>Save photo and continue <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
        </button>
        <button type="button" onClick={onDone} disabled={busy} className={btn.ghostOnLight} data-testid="yd-photo-skip">Skip for now</button>
      </div>
    </div>
  );
}

/* ───────── terms ───────── */

function TermsStep({ token, view, participant, onActivated }) {
  const id = useId();
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const activate = async (e) => {
    e.preventDefault();
    setError(null);
    if (!accepted) { setError('Please accept the Your Day participation terms to continue.'); return; }
    setBusy(true);
    const r = await postJson(ACTIVATE_URL, { acceptTerms: true, termsVersion: YOURDAY.termsVersion, ...(token ? { token } : {}) }, { authed: true }).catch(() => ({ ok: false, body: {} }));
    if (r.ok) { onActivated(); return; }
    setError(r.body?.error || 'Something went wrong. Please try again.');
    setBusy(false);
  };
  const country = YOURDAY.countries[participant.country]?.name;
  return (
    <form onSubmit={activate} noValidate className="space-y-5" data-testid="yd-terms-step">
      <StepHeading Icon={CircleCheck}>Accept the participation terms</StepHeading>
      <dl className="grid gap-4 rounded-2xl bg-slate-50 p-5 text-sm sm:grid-cols-2">
        {participant.declaredOffice?.name && <div><dt className="text-slate-600">Harcourts office</dt><dd className="mt-0.5 font-semibold text-slate-900">{participant.declaredOffice.name}</dd></div>}
        {country && <div><dt className="text-slate-600">Country</dt><dd className="mt-0.5 font-semibold text-slate-900">{country}</dd></div>}
        <div><dt className="text-slate-600">Each sponsored campaign</dt><dd className="mt-0.5 font-semibold text-slate-900">{view.value} value, {view.payable} to pay</dd></div>
        <div><dt className="text-slate-600">Branding</dt><dd className="mt-0.5 font-semibold text-slate-900">Harcourts Your Day, set up by Premarket</dd></div>
      </dl>
      <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700 marker:text-slate-400">
        <li>Activating doesn’t use a sponsored place. After activation, you submit your property links from your Your Day dashboard; each eligible property uses one place when Premarket confirms it, while places remain. Nothing converts to a paid campaign.</li>
        <li>{LEADERSHIP_REPORTING_SUMMARY}</li>
      </ul>
      <label className="flex cursor-pointer gap-3 text-[15px] leading-relaxed text-slate-800">
        <input id={`${id}-terms`} type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-(--yd-navy)" data-field="acceptTerms" />
        <span>
          I accept the{' '}
          <Link href={TERMS_PATH} target="_blank" rel="noopener" className={btn.textLink}>Your Day participation terms<span className="sr-only"> (opens in a new tab)</span></Link>.
        </span>
      </label>
      {error && <Alert>{error}</Alert>}
      <button type="submit" disabled={busy} className={`${btn.primaryOnLight} w-full`}>
        {busy ? <LoadingLabel>Activating…</LoadingLabel> : <>Activate and open my dashboard <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
      </button>
    </form>
  );
}
