'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, ArrowRight, CalendarDays, CalendarPlus, Check, ChevronDown, CircleAlert, CircleCheck, CirclePlay, Clock, Copy,
  ExternalLink, FlaskConical, GraduationCap, Hourglass, House, Info, LifeBuoy, Link2, LoaderCircle, Mail, MapPin,
  MessageSquareText, Palette, QrCode, Send, Ticket, UserPlus, X,
} from 'lucide-react';
import { YOURDAY } from '../../../utils/events/yourday';
import { YOURDAY_BRANDING } from '../../../utils/events/yourdayBranding';
import { crmMessages, CRM_TIPS } from '../../../utils/events/crmCopy';
import { webinarIcs, icsFileName, googleCalendarUrl } from '../../../utils/events/calendar';
import { copyText } from '../../../utils/useShortLinks';
import EventSharePanel from '../../../components/yourday/EventSharePanel';
import { ineligibleCopy } from '../../../yourday/_lib/landing';
import { ACTIVATE_PATH } from '../../../yourday/_lib/auth';
import { YourDayHeader, YourDayFooter, btn, themeStyle } from '../../../yourday/_components/YourDayChrome';
import { inputClass, LABEL, ErrorText, describedBy } from '../../../yourday/_components/ydForm';
import PropertyThumb from '../../../components/PropertyThumb';
import {
  workspaceState, STATE_LABEL, STATUS_COPY, STEPS, currentStep, campaignHref, safeCampaignUrl, countryInfo, formatLocalDate,
  eventDatesView, sponsorshipFigures, placesLine, fmtCount, campaignStatus, CAMPAIGN_METRICS, campaignLinks, campaignPayable,
  displayLink, submissionView, READINESS_STEPS, SUBMIT_COPY, validateSubmission, validateReply, MAX_NOTE, MAX_REPLY,
  coachingView, webinarTimes, supportView, REGISTER_PATH, OVERVIEW_PATH, TERMS_PATH, CONTACT_PATH,
} from './workspace';

/**
 * Harcourts Your Day 2027: the agent's own workspace. Presentational only: `data` is the agent's GET /me payload
 * (docs/yourday/api-contract.md + docs/yourday/submissions-contract.md), already scoped by the server to this agent.
 * A fully managed service: the agent submits a link to their existing listing; Premarket's team does the rest. Shows
 * counts only for the agent's own campaigns: never buyer details, other agents' data or prices.
 *
 *   onSubmit({ url, note })          -> Promise<submitOutcome>   (workspace.js)
 *   onAct(submissionId, action, p)   -> Promise<{ ok, notice }>   action 'reply' (p.message) | 'withdraw'
 */

const CARD = 'rounded-3xl border border-slate-200 bg-white shadow-[0_20px_50px_-34px_rgba(0,31,73,0.4)]';
const PANEL = `${CARD} p-5 sm:p-9`;
const EYEBROW = 'text-xs font-semibold uppercase tracking-[0.2em] text-(--yd-blue-ink)';
// Full width on phones (with a little less padding, so the label stays on one line), natural width from `sm` up.
const WIDE_PRIMARY = `${btn.primaryOnLight} w-full max-sm:px-4 sm:w-auto`;
const SMALL_PRIMARY = 'inline-flex items-center justify-center gap-2 rounded-full bg-(--yd-navy) px-4 py-2 text-sm font-semibold text-white transition hover:bg-(--yd-ink) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--yd-navy) disabled:cursor-not-allowed disabled:opacity-60';
const SMALL_GHOST = 'inline-flex items-center justify-center gap-2 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-(--yd-navy) transition hover:border-(--yd-navy) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--yd-navy) disabled:cursor-not-allowed disabled:opacity-60';
const TINY_GHOST = 'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-(--yd-navy) transition hover:border-(--yd-navy) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--yd-navy)';
const H3 = 'text-base font-semibold text-slate-900';
const SUBMIT_URL_ID = 'yd-submit-url';

/* ───────────── shell ───────────── */

export function SyntheticBadge({ className = 'inline-flex' }) {
  return (
    <span className={`items-center gap-1.5 rounded-full bg-(--yd-gold) px-3 py-1 text-xs font-semibold text-[#1f1600] ${className}`} data-testid="synthetic-badge">
      <FlaskConical className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
      Synthetic demonstration data
    </span>
  );
}

/** Header, concept notice and footer around every workspace screen (also loading and error). */
export function WorkspaceShell({ children, onSignOut }) {
  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-800 antialiased" style={themeStyle}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-(--yd-navy)">
        Skip to content
      </a>
      <YourDayHeader homeHref={OVERVIEW_PATH}>
        <Link href="/dashboard" className={`${btn.headerLink} inline-flex items-center gap-1.5 max-sm:px-2`}>
          <ArrowLeft className="hidden h-4 w-4 sm:block" aria-hidden="true" />
          <span className="sm:hidden">Dashboard</span>
          <span className="hidden sm:inline">Premarket dashboard</span>
        </Link>
        {onSignOut && (
          <button type="button" onClick={onSignOut} className={`${btn.headerLink} inline-flex max-sm:px-2`} data-testid="yd-sign-out">Sign out</button>
        )}
      </YourDayHeader>
      {children}
      <YourDayFooter />
    </div>
  );
}

/** Loading / unavailable / error screens. */
export function WorkspaceMessage({ busy = false, title, body, action, onSignOut }) {
  return (
    <WorkspaceShell onSignOut={onSignOut}>
      <main id="main" className="mx-auto max-w-xl px-5 py-20 text-center sm:py-28">
        {busy ? (
          <div className="flex items-center justify-center gap-3 text-slate-600" role="status" aria-live="polite">
            <LoaderCircle className="h-5 w-5 animate-spin text-(--yd-navy) motion-reduce:animate-none" aria-hidden="true" />
            Loading your Your Day workspace…
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy) sm:text-3xl">{title}</h1>
            {body && <p className="mt-3 leading-relaxed text-slate-600">{body}</p>}
            {action}
          </>
        )}
      </main>
    </WorkspaceShell>
  );
}

/* ───────────── small parts ───────────── */

const TONE = {
  success: { Icon: CircleCheck, box: 'border-emerald-200 bg-emerald-50 text-emerald-900', role: 'status' },
  info: { Icon: Info, box: 'border-sky-200 bg-sky-50 text-slate-800', role: 'status' },
  error: { Icon: CircleAlert, box: 'border-red-200 bg-red-50 text-red-900', role: 'alert' },
};

/** A message box. `live={false}` when it sits inside a persistent live region (which does the announcing). */
function Notice({ notice, onDismiss, live = true, testId = 'workspace-notice', children }) {
  const t = TONE[notice.tone] || TONE.info;
  return (
    <div role={live ? t.role : undefined} className={`flex gap-3 rounded-2xl border p-4 text-sm leading-relaxed ${t.box}`} data-testid={testId} data-tone={notice.tone}>
      <t.Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {notice.title && <p className="font-semibold">{notice.title}</p>}
        {notice.text && <p className={notice.title ? 'mt-0.5' : ''}>{notice.text}</p>}
        {children}
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="-m-1 h-7 w-7 shrink-0 rounded-full p-1 opacity-70 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-current" aria-label="Dismiss">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function PanelIcon({ Icon, tone = 'info' }) {
  const ring = { success: 'bg-emerald-50 text-emerald-700', info: 'bg-sky-50 text-(--yd-blue-ink)', neutral: 'bg-slate-100 text-(--yd-navy)' }[tone];
  return (
    <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${ring}`}>
      <Icon className="h-6 w-6" aria-hidden="true" />
    </span>
  );
}

function PanelHeading({ Icon, tone, title, kicker, children }) {
  return (
    <div>
      <PanelIcon Icon={Icon} tone={tone} />
      {kicker && <p className="mt-5 text-sm font-semibold text-emerald-700">{kicker}</p>}
      <h2 className={`${kicker ? 'mt-1' : 'mt-5'} text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy) text-balance sm:text-[1.9rem] sm:leading-tight`}>{title}</h2>
      {children && <div className="mt-3 text-base leading-relaxed text-slate-600 sm:text-lg">{children}</div>}
    </div>
  );
}

function ParticipantFacts({ participant }) {
  const c = YOURDAY.countries[participant.country];
  const office = participant.declaredOffice;
  const applied = formatLocalDate(participant.appliedAt, participant.country);
  if (!office?.name && !c && !applied) return null;
  return (
    <dl className="mt-6 grid gap-4 rounded-2xl bg-slate-50 p-5 text-sm sm:grid-cols-3">
      {office?.name && (
        <div><dt className="text-slate-600">Harcourts office</dt><dd className="mt-0.5 font-semibold text-slate-900">{office.name}{office.city ? `, ${office.city}` : ''}</dd></div>
      )}
      {c && <div><dt className="text-slate-600">Country</dt><dd className="mt-0.5 font-semibold text-slate-900">{c.name}</dd></div>}
      {applied && <div><dt className="text-slate-600">Applied</dt><dd className="mt-0.5 font-semibold text-slate-900">{applied}</dd></div>}
    </dl>
  );
}

/** An external link that opens in a new tab and says so. `href` must already be a safe absolute URL. */
function ExternalA({ href, className, children, testId }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className} data-testid={testId}>
      {children}
      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/** Copies `value`; reports the result to `onResult(message)` for the surrounding live region. */
function CopyButton({ value, label, copiedMessage, onResult, className = TINY_GHOST, testId }) {
  const [done, setDone] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    const ok = await copyText(value);
    onResult?.(ok ? copiedMessage : 'Your browser blocked copying. Select the text and copy it instead.');
    setDone(ok);
    clearTimeout(timer.current);
    if (ok) timer.current = setTimeout(() => setDone(false), 2500);
  };
  return (
    <button type="button" onClick={copy} disabled={!value} className={className} aria-label={label} data-testid={testId}>
      {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

/* ───────────── status panels ───────────── */

function NonePanel({ eligibility }) {
  const canApply = eligibility?.canApply !== false;
  return (
    <section className={PANEL} aria-labelledby="yd-ws-panel" data-testid="panel-none">
      <PanelHeading Icon={UserPlus} tone="info" title={<span id="yd-ws-panel">You haven&rsquo;t registered for Your Day yet</span>}>
        <p>
          Your Day 2027 sponsors Premarket campaigns for approved Harcourts agents, prepared for you by our team. Register
          with your Harcourts office details, and once you&rsquo;re approved you can submit your property links here.
        </p>
      </PanelHeading>
      {!canApply && (
        <p className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">{ineligibleCopy(eligibility?.reason)}</p>
      )}
      <div className="mt-7 flex flex-col gap-3 sm:flex-row">
        {canApply ? (
          <Link href={REGISTER_PATH} className={btn.primaryOnLight}>Register for Your Day <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
        ) : null}
        <Link href={OVERVIEW_PATH} className={canApply ? btn.ghostOnLight : btn.primaryOnLight}>About Your Day</Link>
      </div>
    </section>
  );
}

const MESSAGE_ICON = { applied: Clock, waitlisted: Hourglass, declined: Info, withdrawn: Info, removed: Info };

function MessagePanel({ state, participant }) {
  const copy = STATUS_COPY[state];
  return (
    <section className={PANEL} aria-labelledby="yd-ws-panel" data-testid={`panel-${state}`}>
      <PanelHeading Icon={MESSAGE_ICON[state] || Info} tone={copy.tone} title={<span id="yd-ws-panel">{copy.title}</span>}>
        <p>{copy.body}</p>
      </PanelHeading>
      {copy.next && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-slate-900">What happens next</h3>
          <ol className="mt-3 space-y-2.5">
            {copy.next.map((line, i) => (
              <li key={line} className="flex gap-3 text-[15px] leading-relaxed text-slate-700">
                <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-(--yd-navy)/[0.07] text-xs font-semibold text-(--yd-navy)">{i + 1}</span>
                <span>{line}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <ParticipantFacts participant={participant} />
      {copy.help && (
        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Link href={CONTACT_PATH} className={btn.ghostOnLight}>Contact Premarket</Link>
          <p className="text-sm text-slate-600">{copy.help}</p>
        </div>
      )}
    </section>
  );
}

/* ───────────── Submit Property ───────────── */

const SUBMISSIONS_NOT_OPEN = {
  paused: 'Property submissions are paused at the moment. Please check back soon.',
  closed: 'Your Day 2027 has closed, so no more properties can be submitted.',
};

function SubmitPropertyPanel({ event, onSubmit }) {
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState(null);
  const urlRef = useRef(null);
  const confirmRef = useRef(null);
  const noteRef = useRef(null);
  const closed = SUBMISSIONS_NOT_OPEN[event?.status] || null;

  const focusField = (field) => ({ url: urlRef, confirm: confirmRef, note: noteRef }[field]?.current?.focus());

  const submit = async (e) => {
    e.preventDefault();
    if (busy || !onSubmit) return;
    const found = validateSubmission({ url, note, confirmAuthorised: confirmed });
    setErrors(found);
    if (Object.keys(found).length) {
      setOutcome(null);
      focusField(['url', 'note', 'confirm'].find((f) => found[f]));
      return;
    }
    setBusy(true);
    setOutcome(null);
    try {
      const o = await onSubmit({ url: url.trim(), note: note.trim() });
      setOutcome(o);
      if (o?.clear) {
        setUrl('');
        setNote('');
        setConfirmed(false);
        setErrors({});
      } else if (o?.notice?.field) {
        setErrors({ [o.notice.field]: o.notice.fieldText || o.notice.title });
        focusField(o.notice.field);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="submit-property" className={`${PANEL} scroll-mt-24`} aria-labelledby="yd-submit-heading" data-testid="submit-property">
      <PanelHeading Icon={Link2} tone="info" kicker="You’re participating" title={<span id="yd-submit-heading">{SUBMIT_COPY.heading}</span>}>
        <p>{SUBMIT_COPY.intro}</p>
      </PanelHeading>
      {closed ? (
        <p className="mt-7 rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700" data-testid="submissions-closed">{closed}</p>
      ) : (
        <form className="mt-7 space-y-5" onSubmit={submit} noValidate aria-busy={busy} data-testid="submit-form">
          <div>
            <label htmlFor={SUBMIT_URL_ID} className={LABEL}>{SUBMIT_COPY.urlLabel}</label>
            <p id={`${SUBMIT_URL_ID}-hint`} className="mt-1 text-sm text-slate-600">{SUBMIT_COPY.urlHint}</p>
            <input
              ref={urlRef}
              id={SUBMIT_URL_ID}
              name="url"
              type="url"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              placeholder="https://"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              aria-invalid={errors.url ? true : undefined}
              aria-describedby={describedBy(SUBMIT_URL_ID, { error: errors.url, hint: true })}
              required
              className={`${inputClass(!!errors.url)} mt-2`}
            />
            <ErrorText id={`${SUBMIT_URL_ID}-error`}>{errors.url}</ErrorText>
          </div>
          <div>
            <label htmlFor="yd-submit-note" className={LABEL}>{SUBMIT_COPY.noteLabel}</label>
            <p id="yd-submit-note-hint" className="mt-1 text-sm text-slate-600">{SUBMIT_COPY.noteHint}</p>
            <textarea
              ref={noteRef}
              id="yd-submit-note"
              name="note"
              rows={3}
              maxLength={MAX_NOTE}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-invalid={errors.note ? true : undefined}
              aria-describedby={describedBy('yd-submit-note', { error: errors.note, hint: true })}
              className={`${inputClass(!!errors.note)} mt-2 resize-y`}
            />
            <ErrorText id="yd-submit-note-error">{errors.note}</ErrorText>
          </div>
          <div>
            <div className={`flex gap-3 rounded-2xl border p-4 ${errors.confirm ? 'border-red-600 bg-red-50/40' : 'border-slate-200 bg-slate-50'}`}>
              <input
                ref={confirmRef}
                id="yd-submit-confirm"
                name="confirmAuthorised"
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                aria-invalid={errors.confirm ? true : undefined}
                aria-describedby={errors.confirm ? 'yd-submit-confirm-error' : undefined}
                required
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-400 accent-(--yd-navy)"
              />
              <label htmlFor="yd-submit-confirm" className="text-[15px] leading-relaxed text-slate-800">{SUBMIT_COPY.confirm}</label>
            </div>
            <ErrorText id="yd-submit-confirm-error">{errors.confirm}</ErrorText>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
            <button type="submit" disabled={busy || !onSubmit} className={WIDE_PRIMARY}>
              {busy
                ? <><LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Submitting…</>
                : <>{SUBMIT_COPY.button} <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
            </button>
            <p className="text-sm leading-relaxed text-slate-600">No address, description, photos or settings needed. You can submit more than one property.</p>
          </div>
        </form>
      )}
      <div className="mt-5" role="status" aria-live="polite" data-testid="submit-outcome-region">
        {outcome?.notice && (
          <Notice notice={outcome.notice} live={false} testId="submit-outcome">
            {outcome.notice.action === 'activate' && (
              <Link href={ACTIVATE_PATH} className={`${btn.textLink} mt-2 inline-block`}>Activate my account</Link>
            )}
          </Notice>
        )}
      </div>
    </section>
  );
}

/* ───────────── My properties ───────────── */

const PILL = {
  success: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
  attention: 'bg-amber-50 text-amber-900 ring-amber-600/25',
  closed: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  progress: 'bg-sky-50 text-(--yd-blue-ink) ring-sky-600/20',
};

function Readiness({ step }) {
  return (
    <div className="mt-4">
      <p className="sr-only">Campaign readiness: step {step} of {READINESS_STEPS.length}, {READINESS_STEPS[step - 1]}</p>
      <ol className="grid grid-cols-4 gap-1.5" aria-hidden="true" data-testid="submission-readiness" data-step={step}>
        {READINESS_STEPS.map((label, i) => (
          <li key={label} className="min-w-0">
            <span className={`block h-1.5 rounded-full ${i < step ? (step === READINESS_STEPS.length ? 'bg-emerald-500' : 'bg-(--yd-navy)') : 'bg-slate-200'}`} />
            <span className={`mt-1.5 block truncate text-[11px] leading-tight ${i === step - 1 ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ReplyForm({ id, onAct, onDone }) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const fieldId = `yd-reply-${id}`;
  const send = async (e) => {
    e.preventDefault();
    if (busy) return;
    const problem = validateReply(message);
    setError(problem);
    if (problem) { ref.current?.focus(); return; }
    setBusy(true);
    try {
      const o = await onAct(id, 'reply', { message: message.trim() });
      if (o?.ok) setMessage('');
      onDone(o);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={send} noValidate className="mt-4" aria-busy={busy} data-testid="reply-form">
      <label htmlFor={fieldId} className={LABEL}>Your reply</label>
      <textarea
        ref={ref}
        id={fieldId}
        rows={3}
        maxLength={MAX_REPLY}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : undefined}
        className={`${inputClass(!!error)} mt-2 resize-y`}
      />
      <ErrorText id={`${fieldId}-error`}>{error}</ErrorText>
      <button type="submit" disabled={busy} className={`${SMALL_PRIMARY} mt-3`}>
        {busy ? <><LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Sending…</> : <><Send className="h-4 w-4" aria-hidden="true" /> Send reply</>}
      </button>
    </form>
  );
}

function WithdrawControl({ id, label, onAct, onDone }) {
  const [mode, setMode] = useState('idle'); // idle | confirm | busy
  const withdrawRef = useRef(null);
  const keepRef = useRef(null);
  const questionId = `yd-withdraw-q-${id}`;
  useEffect(() => { if (mode === 'confirm') keepRef.current?.focus(); }, [mode]);
  const cancel = () => { setMode('idle'); setTimeout(() => withdrawRef.current?.focus(), 0); };
  const confirm = async () => {
    setMode('busy');
    const o = await onAct(id, 'withdraw', {});
    setMode('idle');
    onDone(o);
  };
  if (mode === 'idle') {
    return (
      <button ref={withdrawRef} type="button" onClick={() => setMode('confirm')} className={`${TINY_GHOST} text-red-800 hover:border-red-700`} aria-label={`Withdraw ${label}`}>
        Withdraw
      </button>
    );
  }
  return (
    <div role="group" aria-labelledby={questionId} className="mt-1 w-full rounded-2xl border border-red-200 bg-red-50/60 p-4" data-testid="withdraw-confirm">
      <p id={questionId} className="text-sm font-semibold text-red-900">Withdraw this property?</p>
      <p className="mt-0.5 text-sm leading-relaxed text-slate-700">
        It won&rsquo;t become a Your Day campaign, and any sponsored place held for it is released. You can submit it again later.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={confirm} disabled={mode === 'busy'} className="inline-flex items-center gap-2 rounded-full bg-red-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:opacity-60">
          {mode === 'busy' ? <><LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Withdrawing…</> : 'Yes, withdraw'}
        </button>
        <button ref={keepRef} type="button" onClick={cancel} disabled={mode === 'busy'} className={SMALL_GHOST} aria-describedby={questionId}>Keep it</button>
      </div>
    </div>
  );
}

function SubmissionItem({ sub, country, onAct }) {
  const v = submissionView(sub, country);
  const [notice, setNotice] = useState(null);
  const noticeRef = useRef(null);
  const done = (o) => {
    setNotice(o?.notice || null);
    setTimeout(() => noticeRef.current?.focus(), 0);
  };
  const label = v.address || v.host;
  return (
    <li className={`${CARD} p-5 sm:p-6 ${v.tone === 'closed' ? 'opacity-90' : ''}`} data-testid="submission-item" data-status={v.status.key}>
      <article aria-labelledby={`yd-sub-${v.id}`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h3 id={`yd-sub-${v.id}`} className="flex items-start gap-1.5 text-base font-semibold leading-snug text-(--yd-navy) sm:text-lg">
              <MapPin className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="min-w-0 break-words">{v.address || 'Address to be confirmed'}</span>
            </h3>
            <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pl-[1.375rem] text-sm text-slate-600">
              {v.href ? (
                <ExternalA href={v.href} className="inline-flex min-w-0 items-center gap-1 font-medium text-(--yd-blue-ink) underline decoration-1 underline-offset-4 hover:text-(--yd-navy)" testId="submission-link">
                  <span className="truncate">{v.host}</span>
                </ExternalA>
              ) : (
                <span className="font-medium">{v.host}</span>
              )}
              {v.submitted && <span aria-hidden="true">·</span>}
              {v.submitted && <span>Submitted {v.submitted}</span>}
            </p>
          </div>
          <span className={`inline-flex shrink-0 items-center self-start rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${PILL[v.tone]}`} data-testid="submission-status">
            {v.status.label}
          </span>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-slate-700" data-testid="submission-detail">{v.status.detail}</p>
        {v.step && <Readiness step={v.step} />}

        {v.infoRequest && (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4" data-testid="info-request">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-amber-950">
              <MessageSquareText className="h-4 w-4" aria-hidden="true" /> Message from the Premarket team
              {v.infoRequest.at && <span className="font-normal text-amber-900/80">· {v.infoRequest.at}</span>}
            </p>
            <p className="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed text-slate-800">{v.infoRequest.message}</p>
          </div>
        )}
        {v.reply && (
          <div className="mt-3 rounded-2xl bg-slate-50 p-4" data-testid="sent-reply">
            <p className="text-sm font-semibold text-slate-800">Your reply{v.reply.at ? <span className="font-normal text-slate-600"> · {v.reply.at}</span> : null}</p>
            <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">{v.reply.message}</p>
          </div>
        )}
        {v.canReply && onAct && <ReplyForm id={v.id} onAct={onAct} onDone={done} />}

        {(v.campaign || (v.canWithdraw && onAct)) && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {v.campaign && (
              <>
                <Link href={v.campaign.reportHref} className={SMALL_PRIMARY}>Campaign report <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
                {v.campaign.buyerHref && (v.campaign.buyerHref.startsWith('/')
                  ? <Link href={v.campaign.buyerHref} target="_blank" rel="noopener" className={SMALL_GHOST}>Buyer page <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></Link>
                  : <ExternalA href={v.campaign.buyerHref} className={SMALL_GHOST}>Buyer page</ExternalA>)}
                <a href={`#campaign-${encodeURIComponent(v.campaign.propertyId)}`} className={`${btn.textLink} text-sm`}>Links and CRM wording</a>
              </>
            )}
            {v.canWithdraw && onAct && <WithdrawControl id={v.id} label={label} onAct={onAct} onDone={done} />}
          </div>
        )}
        <div className="mt-3" role="status" aria-live="polite">
          {notice && (
            <div ref={noticeRef} tabIndex={-1} className="outline-none">
              <Notice notice={notice} live={false} testId="submission-notice" onDismiss={() => setNotice(null)} />
            </div>
          )}
        </div>
      </article>
    </li>
  );
}

function SubmissionsList({ submissions, country, onAct }) {
  return (
    <section aria-labelledby="yd-ws-submissions" data-testid="submission-list">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1">
        <h2 id="yd-ws-submissions" className="text-xl font-semibold tracking-[-0.015em] text-(--yd-navy)">My properties</h2>
        <p className="text-sm text-slate-600">{submissions.length === 1 ? '1 property submitted' : `${submissions.length} properties submitted`}</p>
      </div>
      <ul className="mt-4 space-y-4">
        {submissions.map((s) => <SubmissionItem key={s.id} sub={s} country={country} onAct={onAct} />)}
      </ul>
    </section>
  );
}

/* ───────────── campaigns ───────────── */

function CountryChip({ country }) {
  const c = countryInfo(country);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-300">
      <span aria-hidden="true" className="text-[10px] tracking-wider text-slate-500">{c.code}</span>
      {c.name}
    </span>
  );
}

const LINK_ROWS = [
  { key: 'buyer', label: 'Buyer page', copied: 'Buyer page link copied.' },
  { key: 'email', label: 'Email link', copied: 'Email link copied. Use it in your CRM email.' },
  { key: 'sms', label: 'SMS link', copied: 'SMS link copied. Use it in your CRM SMS.' },
];

function CampaignLinks({ links, onResult }) {
  const rows = LINK_ROWS.filter((r) => links[r.key]);
  if (!rows.length) return null;
  return (
    <dl className="mt-5 divide-y divide-slate-100 rounded-2xl border border-slate-200" data-testid="campaign-links">
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-3 px-4 py-2.5" data-testid={`campaign-link-${r.key}`}>
          <dt className="w-24 shrink-0 text-xs font-semibold text-slate-600 sm:text-sm">{r.label}</dt>
          <dd className="min-w-0 flex-1 truncate text-sm font-medium text-(--yd-blue-ink)" title={links[r.key]}>{displayLink(links[r.key])}</dd>
          <dd className="shrink-0">
            <CopyButton value={links[r.key]} label={`Copy ${r.label}`} copiedMessage={r.copied} onResult={onResult} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function CopyBlock({ id, label, value, copyLabel, copiedMessage, onResult, rows = 3 }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-slate-800">{label}</label>
        <CopyButton value={value} label={copyLabel} copiedMessage={copiedMessage} onResult={onResult} />
      </div>
      <textarea
        id={id}
        readOnly
        rows={rows}
        value={value}
        onFocus={(e) => e.target.select()}
        className="mt-2 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-800 focus:border-(--yd-navy) focus:outline-none focus:ring-4 focus:ring-(--yd-blue)/25"
      />
    </div>
  );
}

/** Copy-ready SMS and email wording for the agent's own CRM. Premarket never sends anything to the agent's database. */
function CrmGuidance({ c, links, agentName, onResult }) {
  const base = useId();
  const m = crmMessages({ address: c.address, links: { email: links.email, sms: links.sms }, agentName });
  return (
    <section aria-labelledby={`${base}-h`} data-testid="crm-guidance">
      <h4 id={`${base}-h`} className="flex items-center gap-2 text-base font-semibold text-(--yd-navy)">
        <MessageSquareText className="h-4 w-4" aria-hidden="true" /> Share with your buyer database
      </h4>
      <p className="mt-2 rounded-xl bg-sky-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-700" data-testid="crm-consent-note">
        Premarket never contacts your database. You send these messages yourself, from your own CRM, to contacts who have
        agreed to hear from you, under your own marketing consent obligations.
      </p>
      <div className="mt-4 space-y-4">
        <CopyBlock id={`${base}-sms`} label="SMS" value={m.sms} copyLabel="Copy SMS wording" copiedMessage="SMS wording copied." onResult={onResult} rows={4} />
        <CopyBlock id={`${base}-subject`} label="Email subject" value={m.emailSubject} copyLabel="Copy email subject" copiedMessage="Email subject copied." onResult={onResult} rows={1} />
        <CopyBlock id={`${base}-body`} label="Email" value={m.emailBody} copyLabel="Copy email wording" copiedMessage="Email wording copied." onResult={onResult} rows={9} />
      </div>
      <h5 className="mt-5 text-sm font-semibold text-slate-900">Tips</h5>
      <ul className="mt-2 space-y-1.5" data-testid="crm-tips">
        {CRM_TIPS.map((tip) => (
          <li key={tip} className="flex items-start gap-2 text-sm leading-relaxed text-slate-700">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /> {tip}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Disclosure({ label, Icon, open, onToggle, controls, testId }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={controls} className={SMALL_GHOST} data-testid={testId}>
      <Icon className="h-4 w-4" aria-hidden="true" /> {label}
      <ChevronDown className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  );
}

function CampaignCard({ c, agentName, sharing = true }) {
  const st = campaignStatus(c.status);
  const created = formatLocalDate(c.createdAt, c.country);
  const links = campaignLinks(c);
  const live = c.status === 'live';
  const buyerPath = !links.buyer && live ? safeCampaignUrl(c.campaignUrl) : null;
  const m = c.metrics || {};
  const [panel, setPanel] = useState(null); // null | 'qr' | 'crm'
  const [copied, setCopied] = useState('');
  const qrId = useId();
  const crmId = useId();
  const canQr = live && !!c.propertyId && (sharing || !!links.buyer);
  const canCrm = live && !!(links.email || links.sms);
  const toggle = (p) => setPanel((cur) => (cur === p ? null : p));
  return (
    <li id={c.propertyId ? `campaign-${encodeURIComponent(c.propertyId)}` : undefined} className={`${CARD} scroll-mt-24 overflow-hidden`} data-testid="campaign-card">
      <article className="flex flex-col sm:flex-row" aria-label={c.address || 'Sponsored campaign'}>
        <div className="relative aspect-[16/9] w-full shrink-0 bg-slate-100 sm:aspect-auto sm:w-56 lg:w-60">
          {c.thumbnail ? (
            <PropertyThumb src={c.thumbnail} alt="" fill sizes="(min-width: 640px) 240px, 100vw" className="object-cover" />
          ) : (
            <div className="flex h-full min-h-[8rem] w-full items-center justify-center text-slate-400"><House className="h-8 w-8" aria-hidden="true" /></div>
          )}
        </div>
        <div className="min-w-0 flex-1 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${st.className}`} title={st.hint}>{st.label}</span>
            <CountryChip country={c.country} />
            <span className="inline-flex items-center gap-1 rounded-full bg-(--yd-navy) px-2.5 py-0.5 text-xs font-semibold text-white" data-testid="campaign-payable">
              <Ticket className="h-3 w-3" aria-hidden="true" /> Sponsored · {campaignPayable(c)} payable
            </span>
          </div>
          <h3 className="mt-3 flex items-start gap-1.5 text-lg font-semibold leading-snug text-(--yd-navy)">
            <MapPin className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="min-w-0 break-words">{c.address || 'Address not available'}</span>
          </h3>
          {created && <p className="mt-1 pl-[1.375rem] text-sm text-slate-600">Created {created}</p>}
          <dl className="mt-5 grid grid-cols-3 divide-x divide-slate-200 rounded-2xl bg-slate-50 py-3.5" data-testid="campaign-metrics">
            {CAMPAIGN_METRICS.map(({ key, label }) => (
              // Label first in the DOM (dt before dd), figure shown on top; justify-end keeps every figure on one line
              // when a label wraps on narrow screens.
              <div key={key} className="flex flex-col-reverse justify-end px-2 text-center sm:px-4">
                <dt className="mt-0.5 text-[11px] leading-tight text-slate-600 sm:text-xs">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums tracking-tight text-(--yd-navy) sm:text-2xl">{fmtCount(m[key])}</dd>
              </div>
            ))}
          </dl>
          {live && <CampaignLinks links={links} onResult={setCopied} />}
          <div className="mt-5 flex flex-wrap gap-2.5">
            {c.propertyId && (
              <Link href={campaignHref(c.propertyId)} className={SMALL_PRIMARY}>
                Campaign report <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            {live && links.buyer && <ExternalA href={links.buyer} className={SMALL_GHOST}>Open buyer page</ExternalA>}
            {buyerPath && (
              <Link href={buyerPath} target="_blank" rel="noopener" className={SMALL_GHOST}>
                Open buyer page <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
              </Link>
            )}
            {canQr && <Disclosure label="QR code" Icon={QrCode} open={panel === 'qr'} onToggle={() => toggle('qr')} controls={qrId} testId="share-toggle" />}
            {canCrm && <Disclosure label="SMS and email wording" Icon={Mail} open={panel === 'crm'} onToggle={() => toggle('crm')} controls={crmId} testId="crm-toggle" />}
          </div>
          {!live && <p className="mt-3 text-sm text-slate-600">{st.hint}{st.hint ? '. ' : ''}Sharing links appear while the campaign is live.</p>}
          <p className="mt-2 min-h-[1.25rem] text-xs text-slate-600" role="status" aria-live="polite" data-testid="copy-status">{copied}</p>
        </div>
      </article>
      {canQr && panel === 'qr' && (
        <div id={qrId} className="border-t border-slate-100 bg-slate-50/60 p-5 sm:p-6">
          <EventSharePanel propertyId={c.propertyId} address={c.address || ''} link={links.buyer} />
        </div>
      )}
      {canCrm && panel === 'crm' && (
        <div id={crmId} className="border-t border-slate-100 bg-white p-5 sm:p-6">
          <CrmGuidance c={c} links={links} agentName={agentName} onResult={setCopied} />
        </div>
      )}
    </li>
  );
}

function CampaignList({ campaigns, agentName, sharing = true }) {
  return (
    <section aria-labelledby="yd-ws-campaigns" data-testid="campaign-list">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1">
        <h2 id="yd-ws-campaigns" className="text-xl font-semibold tracking-[-0.015em] text-(--yd-navy)">
          {campaigns.length === 1 ? 'Your active campaign' : 'Your active campaigns'}
        </h2>
        <p className="text-sm text-slate-600">Results so far</p>
      </div>
      <ul className="mt-4 space-y-4">
        {campaigns.map((c) => <CampaignCard key={c.propertyId || c.address} c={c} agentName={agentName} sharing={sharing} />)}
      </ul>
      <p className="mt-3 px-1 text-xs leading-relaxed text-slate-600">
        Counts only, as of when this page was opened. Views leave out suspected link scanners. Price opinions count genuine
        buyer responses; registered buyers are counted separately.
      </p>
    </section>
  );
}

/* ───────────── coaching ───────────── */

/** The viewer's own time zone, read after mounting (the server can't know it); `override` for tests and demos. */
function useViewerTimeZone(override) {
  const [tz, setTz] = useState(override || null);
  useEffect(() => {
    if (override) { setTz(override); return; }
    try { setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || null); } catch { /* keep the fallback */ }
  }, [override]);
  return tz;
}

function WebinarWhen({ webinar, viewerTimeZone, compact = false }) {
  const t = webinarTimes(webinar, { viewerTimeZone: viewerTimeZone || webinar.timeZone });
  if (!t) return null;
  const minutes = Math.round((Date.parse(webinar.endsAt) - Date.parse(webinar.startsAt)) / 60000);
  return (
    <div className={compact ? 'mt-1' : 'mt-4'}>
      <p className={compact ? 'text-sm font-medium text-slate-800' : 'flex items-start gap-2 text-base font-semibold'} data-testid="webinar-local-time">
        {!compact && <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 opacity-80" aria-hidden="true" />}
        <span>
          <time dateTime={webinar.startsAt}>{t.local.text}</time>
          {Number.isFinite(minutes) && minutes > 0 && minutes < 600 && <span className="font-normal opacity-80"> · {minutes} min</span>}
        </span>
      </p>
      {t.others.length > 0 && (
        <ul className={`${compact ? 'mt-0.5 text-xs text-slate-600' : 'mt-1.5 pl-7 text-sm opacity-85'} flex flex-wrap gap-x-3 gap-y-0.5`} data-testid="webinar-other-times" aria-label="In other time zones">
          {t.others.map((o) => <li key={o.label}><span className="font-semibold">{o.label}</span> {o.text}</li>)}
        </ul>
      )}
    </div>
  );
}

/** Add to calendar: a .ics file made in the browser, and a Google Calendar link. */
function AddToCalendar({ webinar, onResult, tone = 'light' }) {
  const google = googleCalendarUrl(webinar);
  const download = () => {
    const ics = webinarIcs(webinar, { nowMs: Date.now() });
    if (!ics) return;
    const a = document.createElement('a');
    let objectUrl = null;
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      objectUrl = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
      a.href = objectUrl;
    } else {
      a.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
    }
    a.download = icsFileName(webinar);
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (objectUrl) setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    onResult?.('Calendar file downloaded. Open it to add the session to your calendar.');
  };
  const cls = tone === 'dark'
    ? 'inline-flex items-center justify-center gap-2 rounded-full border border-white/35 px-4 py-2 text-sm font-semibold text-white transition hover:border-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
    : SMALL_GHOST;
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={`Add “${webinar.title}” to your calendar`}>
      <button type="button" onClick={download} className={cls} data-testid="webinar-ics">
        <CalendarPlus className="h-4 w-4" aria-hidden="true" /> Add to calendar (.ics)
      </button>
      {google && <ExternalA href={google} className={cls} testId="webinar-google">Google Calendar</ExternalA>}
    </div>
  );
}

function ResourceList({ resources, testId }) {
  return (
    <ul className="mt-2 space-y-1.5" data-testid={testId}>
      {resources.map((r) => (
        <li key={r.url}>
          <ExternalA href={r.url} className="inline-flex items-center gap-1.5 text-sm font-semibold text-(--yd-blue-ink) underline decoration-1 underline-offset-4 hover:text-(--yd-navy)">
            {r.title}
          </ExternalA>
        </li>
      ))}
    </ul>
  );
}

function CoachingPanel({ coaching, now, viewerTimeZone }) {
  const v = coachingView(coaching, now);
  const [status, setStatus] = useState('');
  const next = v.next;
  return (
    <section id="coaching" className={`${CARD} scroll-mt-24 p-5 sm:p-9`} aria-labelledby="yd-ws-coaching" data-testid="coaching">
      <p className={EYEBROW}>Coaching &amp; support</p>
      <h2 id="yd-ws-coaching" className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-[-0.02em] text-(--yd-navy)">
        <GraduationCap className="h-6 w-6 text-(--yd-blue-ink)" aria-hidden="true" /> Coaching webinars
      </h2>
      <p className="mt-2 text-base leading-relaxed text-slate-600">Live sessions to help you get the most from your Your Day campaigns. Times are shown in your own time zone.</p>

      {next ? (
        <div className="relative mt-6 overflow-hidden rounded-3xl bg-(--yd-navy) p-5 text-white sm:p-7" data-testid="next-webinar">
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-(--yd-blue)/20 blur-3xl" />
          <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.15em] text-(--yd-blue)">
            {next.live ? <><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" /> Live now</> : 'Next webinar'}
          </p>
          <h3 className="mt-3 text-xl font-semibold leading-snug tracking-[-0.01em] text-balance sm:text-2xl">{next.title}</h3>
          {next.description && <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-white/80">{next.description}</p>}
          <WebinarWhen webinar={next} viewerTimeZone={viewerTimeZone} />
          <div className="mt-5 flex flex-wrap gap-2.5">
            {next.joinUrl && (
              <ExternalA href={next.joinUrl} className={`${btn.primary} max-sm:w-full`} testId="webinar-join">
                {next.live ? 'Join now' : 'Join the webinar'}
              </ExternalA>
            )}
            <AddToCalendar webinar={next} onResult={setStatus} tone="dark" />
          </div>
          {next.resources.length > 0 && (
            <div className="mt-5 rounded-2xl bg-white p-4">
              <p className="text-sm font-semibold text-slate-900">Session resources</p>
              <ResourceList resources={next.resources} testId="next-webinar-resources" />
            </div>
          )}
        </div>
      ) : (
        <p className="mt-6 rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700" data-testid="no-webinars">
          The next coaching session will appear here as soon as it&rsquo;s scheduled.
        </p>
      )}
      <p className="mt-2 min-h-[1.25rem] text-xs text-slate-600" role="status" aria-live="polite" data-testid="calendar-status">{status}</p>

      {v.upcoming.length > 0 && (
        <div className="mt-6">
          <h3 className={H3}>Also coming up</h3>
          <ul className="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-200" data-testid="upcoming-webinars">
            {v.upcoming.map((w) => (
              <li key={w.id || w.startsAt} className="p-4">
                <p className="font-semibold text-slate-900">{w.title}</p>
                <WebinarWhen webinar={w} viewerTimeZone={viewerTimeZone} compact />
                <div className="mt-3 flex flex-wrap gap-2">
                  {w.joinUrl && <ExternalA href={w.joinUrl} className={SMALL_PRIMARY}>Join</ExternalA>}
                  <AddToCalendar webinar={w} onResult={setStatus} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {v.past.length > 0 && (
        <div className="mt-6">
          <h3 className={H3}>Past sessions</h3>
          <ul className="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-200" data-testid="past-webinars">
            {v.past.map((w) => (
              <li key={w.id || w.startsAt} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{w.title}</p>
                  <p className="text-sm text-slate-600">{webinarTimes(w, { viewerTimeZone: viewerTimeZone || w.timeZone })?.local.date}</p>
                </div>
                {w.recordingUrl
                  ? <ExternalA href={w.recordingUrl} className={SMALL_GHOST} testId="webinar-recording"><CirclePlay className="h-4 w-4" aria-hidden="true" /> Watch recording</ExternalA>
                  : <span className="text-sm text-slate-500">Recording coming soon</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {v.resources.length > 0 && (
        <div className="mt-6">
          <h3 className={H3}>Resources</h3>
          <ResourceList resources={v.resources} testId="coaching-resources" />
        </div>
      )}
    </section>
  );
}

/* ───────────── side panels ───────────── */

function SponsorshipCard({ me, state }) {
  const f = sponsorshipFigures(me);
  const places = placesLine(me.event);
  const participating = state === 'approved';
  return (
    <section aria-labelledby="yd-ws-sponsorship" className="relative overflow-hidden rounded-3xl border border-white/15 bg-(--yd-navy) p-6 text-white shadow-[0_20px_50px_-30px_rgba(0,31,73,0.6)] max-sm:p-5 sm:p-7" data-testid="sponsorship-card">
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-20 h-52 w-52 rounded-full bg-(--yd-blue)/15 blur-3xl" />
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-(--yd-blue)" id="yd-ws-sponsorship">Your sponsorship</p>
      <dl className="mt-4 divide-y divide-white/10">
        <div className="flex items-baseline justify-between gap-4 pb-3">
          <dt className="text-sm text-white/75">Standard campaign value</dt>
          <dd className="text-xl font-semibold tracking-tight">{f.value}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 py-3">
          <dt className="text-sm text-white/75">You pay</dt>
          <dd className="text-xl font-semibold tracking-tight text-(--yd-blue)">{f.payable}</dd>
        </div>
        {participating && (
          <div className="flex items-baseline justify-between gap-4 py-3">
            <dt className="text-sm text-white/75">Sponsored campaigns created</dt>
            <dd className="text-xl font-semibold tracking-tight">{f.used}</dd>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-4 pt-3">
          <dt className="text-sm text-white/75">Properties per agent</dt>
          <dd className="text-xl font-semibold tracking-tight">{f.limitLabel}</dd>
        </div>
      </dl>
      {places && <p className="mt-4 rounded-xl bg-white/[0.07] px-3 py-2 text-sm font-medium text-white/90">{places}</p>}
      <p className="mt-4 text-xs leading-relaxed text-white/70">
        {f.limit == null ? 'Submit as many eligible properties as you like while places remain. ' : ''}Nothing to pay for you, your vendor or your office.
      </p>
    </section>
  );
}

function SupportCard({ me }) {
  const s = supportView(me);
  return (
    <section aria-labelledby="yd-ws-support" className={`${CARD} p-5 sm:p-7`} data-testid="support-card">
      <h2 id="yd-ws-support" className="flex items-center gap-2 text-lg font-semibold tracking-[-0.01em] text-(--yd-navy)">
        <LifeBuoy className="h-5 w-5 text-(--yd-blue-ink)" aria-hidden="true" /> Need a hand?
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">Our Your Day team can help with your properties, campaigns and coaching.</p>
      <a href={`mailto:${s.email}?subject=${encodeURIComponent('Your Day 2027')}`} className={`${btn.textLink} mt-3 inline-flex items-center gap-1.5 break-all text-sm`} data-testid="support-email">
        <Mail className="h-4 w-4 shrink-0" aria-hidden="true" /> {s.email}
      </a>
      <p className="mt-2 text-sm text-slate-600" data-testid="support-hours">{s.hours}</p>
    </section>
  );
}

function HowItWorks({ state, me }) {
  const step = currentStep(state, me);
  return (
    <section aria-labelledby="yd-ws-how" className={`${CARD} p-5 sm:p-7`} data-testid="how-it-works">
      <p className={EYEBROW}>Done for you</p>
      <h2 id="yd-ws-how" className="mt-2 text-lg font-semibold tracking-[-0.01em] text-(--yd-navy)">How Your Day works</h2>
      <ol className="mt-5 grid gap-5 sm:grid-cols-2 sm:gap-6 xl:grid-cols-4">
        {STEPS.map((s, i) => {
          const n = i + 1;
          const done = step != null && n < step;
          const current = step === n;
          return (
            <li key={s.title} className="flex gap-3.5 sm:flex-col sm:gap-3" aria-current={current ? 'step' : undefined}>
              <span
                aria-hidden="true"
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  done ? 'bg-emerald-600 text-white' : current ? 'bg-(--yd-navy) text-white ring-4 ring-(--yd-blue)/25' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : n}
              </span>
              <div className="min-w-0">
                <h3 className={`text-[15px] font-semibold ${current ? 'text-(--yd-navy)' : 'text-slate-900'}`}>
                  {s.title}
                  {done && <span className="sr-only"> (done)</span>}
                  {current && <span className="sr-only"> (you are here)</span>}
                </h3>
                <p className="mt-0.5 text-sm leading-relaxed text-slate-600">{s.body}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** What Premarket prepares for every Your Day campaign, from the central brand: the agent sets nothing up. */
const PREPARED = [
  'Your listing imported and checked by our team',
  'Harcourts Your Day buyer page',
  'Email and SMS links for your CRM',
  'Branded QR code for open homes',
  'Campaign report',
];

function PreparedForYou() {
  const b = YOURDAY_BRANDING;
  return (
    <section aria-labelledby="yd-ws-prepared" className={`${CARD} p-5 sm:p-7`} data-testid="prepared-for-you">
      <h2 id="yd-ws-prepared" className="flex items-center gap-2 text-lg font-semibold tracking-[-0.01em] text-(--yd-navy)">
        <Palette className="h-5 w-5 text-(--yd-blue-ink)" aria-hidden="true" />
        Branding is done for you
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">
        Premarket prepares every sponsored campaign with the {b.partner.name} {b.event.shortName} look. There&rsquo;s nothing
        for you to build, design or upload, and your usual branding stays as it is for your other campaigns.
      </p>
      <ul className="mt-4 space-y-2 text-sm text-slate-800">
        {PREPARED.map((item) => (
          <li key={item} className="flex items-start gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}

function KeyDates({ event, country }) {
  const v = eventDatesView(event, country);
  return (
    <section aria-labelledby="yd-ws-dates" className={`${CARD} p-5 sm:p-7`} data-testid="key-dates">
      <h2 id="yd-ws-dates" className="flex items-center gap-2 text-lg font-semibold tracking-[-0.01em] text-(--yd-navy)">
        <CalendarDays className="h-5 w-5 text-(--yd-blue-ink)" aria-hidden="true" />
        Key dates
      </h2>
      {v.confirmed ? (
        <dl className="mt-4 divide-y divide-slate-100 text-sm">
          {v.rows.map((r) => (
            <div key={r.key} className="flex items-baseline justify-between gap-4 py-2.5">
              <dt className="text-slate-600">{r.label}</dt>
              <dd className="text-right font-semibold text-slate-900">{r.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <>
          <p className="mt-3 text-base font-semibold text-slate-900">Dates to be confirmed</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">Key dates appear here once they&rsquo;re confirmed.</p>
        </>
      )}
      <div className="mt-5 border-t border-slate-100 pt-4 text-sm">
        <p className="text-slate-600">
          Questions? <Link href={CONTACT_PATH} className={btn.textLink}>Contact Premarket</Link>
        </p>
        <p className="mt-1.5 text-slate-600">
          <Link href={TERMS_PATH} className={btn.textLink}>Participation terms (draft)</Link>
        </p>
      </div>
    </section>
  );
}

/* ───────────── page ───────────── */

const HERO_LINE = {
  approved: 'Submit the link to your property listing. Our team imports it, applies the Your Day branding and launches your sponsored campaign, with nothing to pay.',
  default: 'Your application, your properties and how your sponsored campaigns are going, all in one place.',
};

export default function WorkspaceView({
  data, now = Date.now(), onSubmit, onAct, notice = null, onDismissNotice, onSignOut, sharing = true, agentName = '', timeZone = null,
}) {
  const state = workspaceState(data);
  const participant = data.participant || null;
  const campaigns = Array.isArray(data.campaigns) ? data.campaigns.filter((c) => c && typeof c === 'object') : [];
  const submissions = Array.isArray(data.submissions) ? data.submissions.filter((s) => s && typeof s === 'object' && s.id) : [];
  const country = participant?.country;
  const office = participant?.declaredOffice;
  const approved = state === 'approved';
  const viewerTimeZone = useViewerTimeZone(timeZone);

  const goToSubmit = (e) => {
    const input = typeof document !== 'undefined' ? document.getElementById(SUBMIT_URL_ID) : null;
    if (!input) return;
    e.preventDefault();
    input.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    input.focus({ preventScroll: true });
  };

  let panel;
  if (state === 'none') panel = <NonePanel eligibility={data.eligibility} />;
  else if (approved) panel = <SubmitPropertyPanel event={data.event} onSubmit={onSubmit} />;
  else panel = <MessagePanel state={state} participant={participant} />;

  return (
    <WorkspaceShell onSignOut={onSignOut}>
      <section className="bg-(--yd-navy) text-white" aria-labelledby="yd-ws-title">
        <div className="mx-auto max-w-6xl px-5 pt-8 pb-16 sm:pt-14 sm:pb-24">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-(--yd-blue)">Agent workspace</p>
          <h1 id="yd-ws-title" className="mt-3 text-[2rem] leading-[1.1] font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
            {data.event?.name || YOURDAY.name}
          </h1>
          <p className={`mt-4 max-w-2xl text-base leading-relaxed text-white/80 sm:text-lg ${approved ? '' : 'hidden sm:block'}`} data-testid="hero-next-step">
            {approved ? HERO_LINE.approved : HERO_LINE.default}
          </p>
          {approved && (
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
              <a href="#submit-property" onClick={goToSubmit} className={`${btn.primary} max-sm:w-full`} data-testid="hero-submit">
                <Link2 className="h-4 w-4" aria-hidden="true" /> Submit a property
              </a>
              <a href="#coaching" className={`${btn.ghostOnDark} max-sm:w-full`}>Coaching &amp; support</a>
            </div>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 text-sm">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/[0.06] px-3 py-1 font-semibold text-white" data-testid="state-label">
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${approved ? 'bg-emerald-400' : 'bg-(--yd-gold)'}`} />
              {STATE_LABEL[state]}
            </span>
            {office?.name && (
              <span className="text-white/75">{office.name}{office.city ? `, ${office.city}` : ''}{country && YOURDAY.countries[country] ? ` · ${YOURDAY.countries[country].name}` : ''}</span>
            )}
            {data.synthetic && <SyntheticBadge />}
          </div>
        </div>
      </section>

      <main id="main" className="mx-auto -mt-10 max-w-6xl px-5 pb-16 sm:-mt-14 sm:pb-20">
        <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
          <div className="min-w-0 space-y-6 lg:col-span-8">
            {notice && <Notice notice={notice} onDismiss={onDismissNotice} />}
            {panel}
            {approved && submissions.length > 0 && <SubmissionsList submissions={submissions} country={country} onAct={onAct} />}
            {campaigns.length > 0 && <CampaignList campaigns={campaigns} agentName={agentName} sharing={sharing} />}
            {approved && <CoachingPanel coaching={data.coaching} now={now} viewerTimeZone={viewerTimeZone} />}
            <HowItWorks state={state} me={data} />
          </div>
          <aside className="grid min-w-0 content-start gap-6 md:grid-cols-2 lg:col-span-4 lg:grid-cols-1" aria-label="About your sponsorship">
            <SponsorshipCard me={data} state={state} />
            <SupportCard me={data} />
            <PreparedForYou />
            <KeyDates event={data.event} country={country} />
          </aside>
        </div>
      </main>
    </WorkspaceShell>
  );
}
