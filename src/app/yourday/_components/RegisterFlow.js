'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, setDoc, Timestamp } from 'firebase/firestore';
import {
  ArrowRight, BadgeCheck, CircleAlert, CircleCheck, Clock, Eye, EyeOff, Info, LoaderCircle, ShieldCheck, Ticket,
} from 'lucide-react';
import { auth, db } from '../../firebase/clientApp';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../utils/authFetch';
import { buildLoginUrl } from '../../utils/loginRedirect';
import { YOURDAY } from '../../utils/events/yourday';
import {
  ME_URL, APPLY_URL, REGISTER_PATH, TERMS_PATH, DIAL_CODES, dialCodeFor, groupDigits, splitStoredPhone, sponsorshipView,
  countriesLabel, placesLabel, validateAccount, validateApplication, buildNewUserDoc, buildApplyBody, authErrorCopy,
  registrationView, statusCopy, ineligibleCopy,
} from '../_lib/landing';
import { YourDayHeader, YourDayFooter, btn } from './YourDayChrome';

const SIGN_IN_PAGE = buildLoginUrl(REGISTER_PATH);

const INPUT =
  'w-full rounded-xl border bg-white px-4 py-3 text-[15px] text-slate-900 placeholder:text-slate-500 outline-none transition focus:border-(--yd-navy) focus:ring-4 focus:ring-(--yd-blue)/25';
const inputClass = (invalid) => `${INPUT} ${invalid ? 'border-red-600' : 'border-slate-300'}`;
const LABEL = 'block text-sm font-semibold text-slate-800';

/* ───────────── page ───────────── */

export default function RegisterFlow() {
  const { user, userData, loading, refreshUserData } = useAuth();
  // Account creation in progress (or its profile write failed): keep the account form on screen until it's done,
  // even though Firebase has already signed the new account in.
  const [creating, setCreating] = useState(false);
  const [pendingUid, setPendingUid] = useState(null);
  const [tab, setTab] = useState('create');
  const [prefillEmail, setPrefillEmail] = useState('');
  const showSignedIn = !!user && !creating && !pendingUid;

  const [me, setMe] = useState({ state: 'idle', data: null, httpStatus: null });
  const loadMe = useCallback(async () => {
    setMe((m) => ({ ...m, state: 'loading' }));
    try {
      const res = await authFetch(ME_URL, { cache: 'no-store' });
      if (!res.ok) { setMe({ state: 'error', data: null, httpStatus: res.status }); return; }
      setMe({ state: 'ready', data: await res.json(), httpStatus: res.status });
    } catch {
      setMe({ state: 'error', data: null, httpStatus: 0 });
    }
  }, []);

  const uid = showSignedIn ? user.uid : null;
  useEffect(() => {
    if (uid) loadMe();
    else setMe({ state: 'idle', data: null, httpStatus: null });
  }, [uid, loadMe]);

  const event = me.data?.event || null;
  const view = sponsorshipView(YOURDAY, event);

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
          <RegisterAside view={view} event={event} step={!showSignedIn ? 0 : me.data?.participant?.status ? 2 : 1} />
          <div className="lg:col-span-7">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-[0_20px_50px_-30px_rgba(0,31,73,0.35)] sm:p-9">
              {loading && !user ? (
                <Busy label="Loading" />
              ) : !showSignedIn ? (
                <SignedOut
                  tab={tab}
                  setTab={setTab}
                  prefillEmail={prefillEmail}
                  onUseExisting={(email) => { setPrefillEmail(email); setTab('signin'); }}
                  creating={creating}
                  setCreating={setCreating}
                  pendingUid={pendingUid}
                  setPendingUid={setPendingUid}
                  refreshUserData={refreshUserData}
                />
              ) : (
                <SignedIn
                  user={user}
                  userData={userData}
                  me={me}
                  reload={loadMe}
                  onApplied={(participant) => setMe((m) => ({ ...m, state: 'ready', data: { ...(m.data || {}), participant } }))}
                />
              )}
            </div>
            <p className="mt-5 px-1 text-sm leading-relaxed text-slate-600">
              Already use Premarket? Nothing about your existing account, office or campaigns changes when you register
              for Your Day.
            </p>
          </div>
        </div>
      </main>

      <YourDayFooter />
    </>
  );
}

function RegisterAside({ view, event, step }) {
  const places = placesLabel(event, view.cap);
  return (
    <aside className="lg:col-span-5" aria-labelledby="yd-register-title">
      <div className="relative overflow-hidden rounded-3xl bg-(--yd-navy) p-7 text-white sm:p-9 lg:sticky lg:top-32">
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-(--yd-blue)/15 blur-3xl" />
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-(--yd-blue)">Register</p>
        <h1 id="yd-register-title" className="mt-3 text-3xl leading-tight font-semibold tracking-[-0.025em] text-balance sm:text-4xl">
          Register for {YOURDAY.shortName} 2027
        </h1>
        <p className="mt-4 leading-relaxed text-white/80">
          {view.total} in campaign sponsorship for {view.cap} Harcourts property campaigns across {countriesLabel(view.countries)}.
        </p>
        {/* On phones the form matters most: the summary list is left to larger screens. */}
        <ul className="mt-7 hidden space-y-3.5 text-[0.95rem] sm:block">
          {[
            [Ticket, `One sponsored campaign per approved agent, standard value ${view.value}`],
            [BadgeCheck, `${view.payable} to vendors, agents and offices`],
            [ShieldCheck, 'Buyer identities are never shown with their price opinions'],
          ].map(([Icon, text]) => (
            <li key={text} className="flex gap-3">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-(--yd-blue)" aria-hidden="true" />
              <span className="text-white/90">{text}</span>
            </li>
          ))}
        </ul>
        <ol className="mt-6 grid grid-cols-3 gap-2 border-t border-white/15 pt-5 text-xs sm:mt-8 sm:pt-6" aria-label="Registration steps">
          {['Your account', 'Your office', 'Approval'].map((s, i) => {
            const current = i === step;
            return (
              <li key={s} aria-current={current ? 'step' : undefined} className="flex flex-col gap-2">
                <span className={`h-1 rounded-full ${current ? 'bg-(--yd-blue)' : i < step ? 'bg-white/70' : 'bg-white/20'}`} />
                <span className={current ? 'font-semibold text-white' : 'text-white/70'}>
                  <span className="sr-only">Step {i + 1}: </span>{s}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="mt-6 text-sm text-white/75">{places.text}</p>
      </div>
    </aside>
  );
}

/* ───────────── shared bits ───────────── */

function Busy({ label }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-slate-600" role="status" aria-live="polite">
      <LoaderCircle className="h-5 w-5 animate-spin motion-reduce:animate-none text-(--yd-navy)" aria-hidden="true" />
      {label}…
    </div>
  );
}

function ErrorText({ id, children }) {
  if (!children) return null;
  return <p id={id} className="mt-1.5 text-sm font-medium text-red-700">{children}</p>;
}

function Alert({ tone = 'error', children }) {
  const styles = tone === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-sky-200 bg-sky-50 text-slate-800';
  const Icon = tone === 'error' ? CircleAlert : Info;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex gap-3 rounded-xl border p-4 text-sm leading-relaxed ${styles}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

/** Focus a screen's heading when it appears, so keyboard and screen-reader users land on the new content. */
function useFocusOnMount() {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return ref;
}

function Field({ id, label, error, hint, children }) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      {hint && <p id={`${id}-hint`} className="mt-1 text-sm text-slate-600">{hint}</p>}
      <div className="mt-2">{children}</div>
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </div>
  );
}

const describedBy = (id, { error, hint } = {}) => [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;

function MobileInput({ id, dialCode, mobile, onDial, onMobile, error, autoComplete = 'tel-national' }) {
  return (
    <div className="flex gap-2">
      <label htmlFor={`${id}-dial`} className="sr-only">Country code</label>
      <select
        id={`${id}-dial`}
        value={dialCode}
        onChange={(e) => onDial(e.target.value)}
        className="rounded-xl border border-slate-300 bg-white px-3 py-3 text-[15px] text-slate-900 outline-none transition focus:border-(--yd-navy) focus:ring-4 focus:ring-(--yd-blue)/25"
      >
        {DIAL_CODES.map((d) => <option key={d.code} value={d.code}>{d.short}</option>)}
      </select>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete={autoComplete}
        value={mobile}
        onChange={(e) => onMobile(groupDigits(e.target.value))}
        placeholder={dialCode === '+64' ? '21 234 5678' : '412 345 678'}
        aria-invalid={!!error}
        aria-describedby={describedBy(id, { error })}
        className={`min-w-0 flex-1 ${inputClass(!!error)}`}
      />
    </div>
  );
}

function focusFirstError(formEl, errors) {
  const first = Object.keys(errors)[0];
  if (!first || !formEl) return;
  formEl.querySelector(`[data-field="${first}"]`)?.focus();
}

/* ───────────── signed out ───────────── */

const TABS = [
  { id: 'create', label: 'Create an account' },
  { id: 'signin', label: 'I already use Premarket' },
];

function SignedOut(props) {
  const { tab, setTab } = props;
  const base = useId();
  const tabRefs = useRef({});
  const onKeyDown = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + 1) % TABS.length].id;
    setTab(next);
    tabRefs.current[next]?.focus();
  };
  return (
    <div>
      <div role="tablist" aria-label="How would you like to register?" className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => { tabRefs.current[t.id] = el; }}
            id={`${base}-tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls={`${base}-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={onKeyDown}
            className={`rounded-xl px-3 py-2.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--yd-navy) ${tab === t.id ? 'bg-white text-(--yd-navy) shadow-sm' : 'text-slate-600 hover:text-(--yd-navy)'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* Both panels stay mounted (hidden when inactive) so typed details survive switching tabs. */}
      <div id={`${base}-panel-create`} role="tabpanel" aria-labelledby={`${base}-tab-create`} hidden={tab !== 'create'} className="mt-8">
        <CreateAccount {...props} />
      </div>
      <div id={`${base}-panel-signin`} role="tabpanel" aria-labelledby={`${base}-tab-signin`} hidden={tab !== 'signin'} className="mt-8">
        <SignIn key={props.prefillEmail} prefillEmail={props.prefillEmail} />
      </div>
    </div>
  );
}

function CreateAccount({ onUseExisting, creating, setCreating, pendingUid, setPendingUid, refreshUserData }) {
  const id = useId();
  const formRef = useRef(null);
  const [f, setF] = useState({ firstName: '', lastName: '', email: '', dialCode: '+61', mobile: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));

  const submit = async (e) => {
    e.preventDefault();
    setFormError(null);
    const errs = validateAccount(f);
    setErrors(errs);
    if (Object.keys(errs).length) { focusFirstError(formRef.current, errs); return; }
    setCreating(true);
    let newUid = pendingUid;
    try {
      if (!newUid) {
        const cred = await createUserWithEmailAndPassword(auth, f.email.trim(), f.password);
        newUid = cred.user.uid;
      }
    } catch (err) {
      setCreating(false);
      setFormError({ text: authErrorCopy(err?.code), existing: err?.code === 'auth/email-already-in-use' });
      return;
    }
    try {
      // Exactly the fields /join writes for an individual agent (see buildNewUserDoc); nothing server-only.
      await setDoc(doc(db, 'users', newUid), buildNewUserDoc(f, Timestamp.now));
    } catch (err) {
      console.error('Your Day: profile write failed after the account was created (retryable):', err);
      // The account exists and is signed in; only the profile is missing. Submitting again retries just this step.
      setPendingUid(newUid);
      setCreating(false);
      setFormError({ text: 'Your account was created, but we couldn’t finish setting up your profile. Please press “Continue” to try again.' });
      return;
    }
    await refreshUserData();
    setPendingUid(null);
    setCreating(false);
  };

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-5" aria-describedby={`${id}-intro`}>
      <p id={`${id}-intro`} className="text-slate-600">
        New to Premarket? Create your agent account. Next, you&rsquo;ll tell us your Harcourts office.
      </p>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={`${id}-first`} label="First name" error={errors.firstName}>
          <input id={`${id}-first`} data-field="firstName" autoComplete="given-name" value={f.firstName} onChange={(e) => set('firstName')(e.target.value)} aria-invalid={!!errors.firstName} aria-describedby={describedBy(`${id}-first`, { error: errors.firstName })} className={inputClass(!!errors.firstName)} disabled={!!pendingUid} />
        </Field>
        <Field id={`${id}-last`} label="Last name" error={errors.lastName}>
          <input id={`${id}-last`} data-field="lastName" autoComplete="family-name" value={f.lastName} onChange={(e) => set('lastName')(e.target.value)} aria-invalid={!!errors.lastName} aria-describedby={describedBy(`${id}-last`, { error: errors.lastName })} className={inputClass(!!errors.lastName)} disabled={!!pendingUid} />
        </Field>
      </div>
      <Field id={`${id}-email`} label="Work email" error={errors.email}>
        <input id={`${id}-email`} data-field="email" type="email" autoComplete="email" value={f.email} onChange={(e) => set('email')(e.target.value)} placeholder="you@harcourts.example" aria-invalid={!!errors.email} aria-describedby={describedBy(`${id}-email`, { error: errors.email })} className={inputClass(!!errors.email)} disabled={!!pendingUid} />
      </Field>
      <Field id={`${id}-mobile`} label="Mobile" error={errors.mobile}>
        <div data-field="mobile" tabIndex={-1} className="outline-none">
          <MobileInput id={`${id}-mobile`} dialCode={f.dialCode} mobile={f.mobile} onDial={set('dialCode')} onMobile={set('mobile')} error={errors.mobile} />
        </div>
      </Field>
      <Field id={`${id}-password`} label="Password" error={errors.password} hint="At least 8 characters.">
        <div className="relative">
          <input id={`${id}-password`} data-field="password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={f.password} onChange={(e) => set('password')(e.target.value)} aria-invalid={!!errors.password} aria-describedby={describedBy(`${id}-password`, { error: errors.password, hint: true })} className={`${inputClass(!!errors.password)} pr-12`} disabled={!!pendingUid} />
          <button type="button" onClick={() => setShowPassword((s) => !s)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-600 hover:text-(--yd-navy) focus-visible:outline-2 focus-visible:outline-(--yd-navy)">
            {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
      </Field>

      {formError && (
        <Alert>
          {formError.text}{' '}
          {formError.existing && (
            <button type="button" onClick={() => onUseExisting(f.email.trim())} className="font-semibold underline underline-offset-2">
              Sign in instead
            </button>
          )}
        </Alert>
      )}

      <button type="submit" disabled={creating} className={`${btn.primaryOnLight} w-full`}>
        {creating ? <><LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Creating your account…</> : <>{pendingUid ? 'Continue' : 'Create account and continue'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
      </button>
      <p className="text-center text-xs leading-relaxed text-slate-600">
        By creating an account you agree to Premarket&rsquo;s{' '}
        <Link href="/terms" className="underline underline-offset-2 hover:text-(--yd-navy)">terms</Link> and{' '}
        <Link href="/privacy" className="underline underline-offset-2 hover:text-(--yd-navy)">privacy policy</Link>.
        Creating an account doesn&rsquo;t register you for Your Day: that&rsquo;s the next step.
      </p>
    </form>
  );
}

function SignIn({ prefillEmail }) {
  const id = useId();
  const [email, setEmail] = useState(prefillEmail || '');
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
      // Same non-blocking follow-up as the main sign-in page: finalises an office-invited agent's first sign-in and is
      // a no-op for everyone else.
      authFetch('/api/offices/activate', { method: 'POST' }).catch(() => {});
    } catch (err) {
      setError(authErrorCopy(err?.code));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <p className="text-slate-600">
        Sign in with your existing Premarket account. Your account, office and campaigns stay exactly as they are.
      </p>
      <Field id={`${id}-email`} label="Email">
        <input id={`${id}-email`} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass(false)} />
      </Field>
      <Field id={`${id}-password`} label="Password">
        <input id={`${id}-password`} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass(false)} />
      </Field>
      {error && <Alert>{error}</Alert>}
      <button type="submit" disabled={busy} className={`${btn.primaryOnLight} w-full`}>
        {busy ? <><LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Signing in…</> : <>Sign in and continue <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
      </button>
      <p className="text-center text-sm text-slate-600">
        Forgotten your password, or prefer the main sign-in page?{' '}
        <Link href={SIGN_IN_PAGE} className={btn.textLink}>Sign in on Premarket</Link>
        <span className="block mt-1 text-xs">You&rsquo;ll come straight back here afterwards.</span>
      </p>
    </form>
  );
}

/* ───────────── signed in ───────────── */

function SignedIn({ user, userData, me, reload, onApplied }) {
  let body;
  if (me.state === 'idle' || me.state === 'loading') body = <Busy label="Checking your registration" />;
  else if (me.state === 'error') body = <NotAvailable httpStatus={me.httpStatus} retry={reload} />;
  else {
    const v = registrationView(me.data);
    if (v.kind === 'status') body = <StatusCard participant={me.data.participant} />;
    else if (v.kind === 'ineligible') body = <Ineligible reason={v.reason} />;
    else body = <ApplicationForm userData={userData} onApplied={onApplied} reload={reload} />;
  }
  return (
    <div>
      {me.data?.synthetic && (
        <p className="mb-5 inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">Synthetic demonstration data</p>
      )}
      {body}
      <p className="mt-8 border-t border-slate-100 pt-5 text-sm text-slate-600">
        Signed in as <span className="font-medium text-slate-800">{user.email}</span>.{' '}
        <button type="button" onClick={() => signOut(auth)} className="font-semibold text-(--yd-blue-ink) underline underline-offset-2 hover:text-(--yd-navy) focus-visible:outline-2 focus-visible:outline-(--yd-navy) rounded-sm">
          Not you? Sign out
        </button>
      </p>
    </div>
  );
}

function NotAvailable({ httpStatus, retry }) {
  const ref = useFocusOnMount();
  const notOpen = httpStatus === 404;
  return (
    <div className="py-4 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-100">
        <Clock className="h-6 w-6 text-(--yd-navy)" aria-hidden="true" />
      </span>
      <h2 ref={ref} tabIndex={-1} className="mt-5 text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy) outline-none">
        {notOpen ? 'Registration isn’t open yet' : 'Registration isn’t available right now'}
      </h2>
      <p className="mx-auto mt-3 max-w-md leading-relaxed text-slate-600">
        {notOpen
          ? 'Your account is ready. Come back here once registration for Your Day 2027 opens, and you can register in a couple of minutes.'
          : 'We couldn’t load your registration just now. Your account is fine. Please try again in a moment.'}
      </p>
      {!notOpen && (
        <button type="button" onClick={retry} className={`${btn.ghostOnLight} mt-6`}>Try again</button>
      )}
    </div>
  );
}

function Ineligible({ reason }) {
  const ref = useFocusOnMount();
  return (
    <div className="py-4">
      <h2 ref={ref} tabIndex={-1} className="text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy) outline-none">You can&rsquo;t register just now</h2>
      <p className="mt-3 leading-relaxed text-slate-600">{ineligibleCopy(reason)}</p>
      <Link href="/contact" className={`${btn.ghostOnLight} mt-6`}>Contact Premarket</Link>
    </div>
  );
}

const TONE = {
  success: { Icon: CircleCheck, ring: 'bg-emerald-50 text-emerald-700' },
  info: { Icon: Clock, ring: 'bg-sky-50 text-(--yd-blue-ink)' },
  neutral: { Icon: Info, ring: 'bg-slate-100 text-(--yd-navy)' },
};

const formatDay = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'long', year: 'numeric' }).format(d) : null;
};

function StatusCard({ participant }) {
  const ref = useFocusOnMount();
  const copy = statusCopy(participant.status);
  const { Icon, ring } = TONE[copy.tone] || TONE.neutral;
  const country = YOURDAY.countries[participant.country]?.name;
  const office = participant.declaredOffice;
  const applied = formatDay(participant.appliedAt);
  return (
    <div>
      <span className={`flex h-14 w-14 items-center justify-center rounded-full ${ring}`}>
        <Icon className="h-6 w-6" aria-hidden="true" />
      </span>
      <h2 ref={ref} tabIndex={-1} className="mt-5 text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy) outline-none sm:text-3xl">{copy.title}</h2>
      <p className="mt-3 text-lg leading-relaxed text-slate-600">{copy.body}</p>
      {(office?.name || country || applied) && (
        <dl className="mt-6 grid gap-4 rounded-2xl bg-slate-50 p-5 text-sm sm:grid-cols-2">
          {office?.name && (
            <div><dt className="text-slate-600">Harcourts office</dt><dd className="mt-0.5 font-semibold text-slate-900">{office.name}{office.city ? `, ${office.city}` : ''}</dd></div>
          )}
          {country && <div><dt className="text-slate-600">Country</dt><dd className="mt-0.5 font-semibold text-slate-900">{country}</dd></div>}
          {applied && <div><dt className="text-slate-600">Registered</dt><dd className="mt-0.5 font-semibold text-slate-900">{applied}</dd></div>}
          <div><dt className="text-slate-600">Name on leaderboards</dt><dd className="mt-0.5 font-semibold text-slate-900">{participant.leadershipNameConsent ? 'Shown to Harcourts leadership' : 'Not shown'}</dd></div>
        </dl>
      )}
      {copy.cta && (
        <Link href={copy.cta.href} className={`${participant.status === 'approved' ? btn.primaryOnLight : btn.ghostOnLight} mt-7`}>
          {copy.cta.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

function ApplicationForm({ userData, onApplied, reload }) {
  const id = useId();
  const formRef = useRef(null);
  const headingRef = useFocusOnMount();
  const [f, setF] = useState(() => initialApplication(userData));
  const [touched, setTouched] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const set = (k) => (v) => { setTouched(true); setF((s) => ({ ...s, [k]: v })); };

  // The profile can arrive after this form first renders (a reload, or a brand-new account): prefill once, untouched.
  useEffect(() => {
    if (!touched && userData) setF(initialApplication(userData));
  }, [userData, touched]);

  const chooseCountry = (c) => {
    setTouched(true);
    // The mobile's country code follows the office's country until a number is typed.
    setF((s) => ({ ...s, country: c, dialCode: s.mobile ? s.dialCode : dialCodeFor(c) }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setFormError(null);
    const errs = validateApplication(f);
    setErrors(errs);
    if (Object.keys(errs).length) { focusFirstError(formRef.current, errs); return; }
    setBusy(true);
    try {
      const res = await authFetch(APPLY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildApplyBody(f)),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body?.participant) { onApplied(body.participant); return; }
      if (res.status === 409 && body?.reason === 'already-applied') { reload(); return; }
      if (res.status === 404) setFormError('Registration isn’t open yet. Please check back soon.');
      else if (res.status >= 500 || !res.status) setFormError('Something went wrong on our side. Your details haven’t been lost: please try again.');
      else setFormError(body?.error || ineligibleCopy(body?.reason));
    } catch {
      setFormError('We couldn’t reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const firstName = userData?.firstName?.trim();
  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-6">
      <div>
        <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy) outline-none sm:text-3xl">
          {firstName ? `Welcome, ${firstName}. Tell us about your office.` : 'Tell us about your Harcourts office.'}
        </h2>
        <p className="mt-2 leading-relaxed text-slate-600">
          We use this to confirm you&rsquo;re a Harcourts agent. It&rsquo;s recorded for Your Day only and doesn&rsquo;t change
          your Premarket account or office.
        </p>
      </div>

      <fieldset data-field="country" tabIndex={-1} className="outline-none">
        <legend className={LABEL}>Country</legend>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {Object.values(YOURDAY.countries).map((c) => {
            const checked = f.country === c.code;
            return (
              <label key={c.code} className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-3.5 text-[15px] font-semibold whitespace-nowrap sm:gap-3 sm:px-4 transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-(--yd-blue)/30 ${checked ? 'border-(--yd-navy) bg-(--yd-navy)/[0.04] text-(--yd-navy)' : 'border-slate-300 text-slate-800 hover:border-slate-400'}`}>
                <input type="radio" name={`${id}-country`} value={c.code} checked={checked} onChange={() => chooseCountry(c.code)} className="h-4 w-4 accent-(--yd-navy)" />
                {c.name}
              </label>
            );
          })}
        </div>
        <ErrorText id={`${id}-country-error`}>{errors.country}</ErrorText>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={`${id}-office`} label="Harcourts office name" error={errors.officeName}>
          <input id={`${id}-office`} data-field="officeName" autoComplete="organization" value={f.officeName} onChange={(e) => set('officeName')(e.target.value)} placeholder="e.g. Harcourts Example" aria-invalid={!!errors.officeName} aria-describedby={describedBy(`${id}-office`, { error: errors.officeName })} className={inputClass(!!errors.officeName)} />
        </Field>
        <Field id={`${id}-city`} label="Office town or city" error={errors.officeCity}>
          <input id={`${id}-city`} data-field="officeCity" autoComplete="address-level2" value={f.officeCity} onChange={(e) => set('officeCity')(e.target.value)} placeholder={f.country === 'NZ' ? 'e.g. Christchurch' : 'e.g. Brisbane'} aria-invalid={!!errors.officeCity} aria-describedby={describedBy(`${id}-city`, { error: errors.officeCity })} className={inputClass(!!errors.officeCity)} />
        </Field>
      </div>

      <Field id={`${id}-mobile`} label="Mobile" error={errors.mobile}>
        <div data-field="mobile" tabIndex={-1} className="outline-none">
          <MobileInput id={`${id}-mobile`} dialCode={f.dialCode} mobile={f.mobile} onDial={set('dialCode')} onMobile={set('mobile')} error={errors.mobile} />
        </div>
      </Field>

      <div className="space-y-4 rounded-2xl bg-slate-50 p-5">
        <div>
          <label className="flex cursor-pointer gap-3 text-[15px] leading-relaxed text-slate-800">
            <input
              type="checkbox"
              data-field="acceptTerms"
              checked={f.acceptTerms}
              onChange={(e) => set('acceptTerms')(e.target.checked)}
              aria-invalid={!!errors.acceptTerms}
              aria-describedby={errors.acceptTerms ? `${id}-terms-error` : undefined}
              className="mt-1 h-4 w-4 shrink-0 accent-(--yd-navy)"
            />
            <span>
              I accept the{' '}
              <Link href={TERMS_PATH} target="_blank" rel="noopener" className={btn.textLink}>
                Your Day participation terms<span className="sr-only"> (opens in a new tab)</span>
              </Link>
              .
            </span>
          </label>
          <ErrorText id={`${id}-terms-error`}>{errors.acceptTerms}</ErrorText>
        </div>
        <label className="flex cursor-pointer gap-3 text-[15px] leading-relaxed text-slate-800">
          <input
            type="checkbox"
            checked={f.leadershipNameConsent}
            onChange={(e) => set('leadershipNameConsent')(e.target.checked)}
            aria-describedby={`${id}-consent-hint`}
            className="mt-1 h-4 w-4 shrink-0 accent-(--yd-navy)"
          />
          <span>
            Harcourts leadership may see my name in event leaderboards.
            <span id={`${id}-consent-hint`} className="block text-sm text-slate-600">
              Optional. Leaving this unticked doesn&rsquo;t affect your place.
            </span>
          </span>
        </label>
      </div>

      {formError && <Alert>{formError}</Alert>}

      <button type="submit" disabled={busy} className={`${btn.primaryOnLight} w-full`}>
        {busy ? <><LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Submitting…</> : <>Submit registration <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
      </button>
      <p className="text-center text-xs leading-relaxed text-slate-600">
        Registering doesn&rsquo;t reserve a place or create a campaign. Once you&rsquo;re approved, you reserve your sponsored
        place from your Your Day dashboard.
      </p>
    </form>
  );
}

function initialApplication(userData) {
  const { dialCode, local } = splitStoredPhone(userData?.phone);
  const company = String(userData?.companyName || '').trim();
  return {
    country: dialCode === '+64' ? 'NZ' : 'AU',
    // An existing agent whose agency is a Harcourts office: a helpful starting point, always editable.
    officeName: /harcourts/i.test(company) ? company : '',
    officeCity: '',
    dialCode,
    mobile: local,
    acceptTerms: false,
    leadershipNameConsent: false,
  };
}
