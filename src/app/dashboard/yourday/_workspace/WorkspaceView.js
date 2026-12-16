'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, ArrowRight, BadgeCheck, CalendarDays, Check, ChevronDown, CircleAlert, CircleCheck, Clock, ExternalLink, FlaskConical,
  Hourglass, House, Info, LoaderCircle, MapPin, Palette, QrCode, Ticket, UserPlus, X,
} from 'lucide-react';
import { YOURDAY } from '../../../utils/events/yourday';
import { YOURDAY_BRANDING } from '../../../utils/events/yourdayBranding';
import EventSharePanel from '../../../components/yourday/EventSharePanel';
import { ineligibleCopy } from '../../../yourday/_lib/landing';
import { YourDayHeader, YourDayFooter, btn, themeStyle } from '../../../yourday/_components/YourDayChrome';
import PropertyThumb from '../../../components/PropertyThumb';
import {
  workspaceState, liveReservation, lapsedReservation, STATE_LABEL, STATUS_COPY, currentStep, createCampaignHref, campaignHref,
  safeCampaignUrl, countryInfo, formatLocalDateTime, formatLocalDate, timeRemaining, eventDatesView, sponsorshipFigures,
  placesLine, fmtCount, campaignStatus, CAMPAIGN_METRICS, REGISTER_PATH, OVERVIEW_PATH, TERMS_PATH, CONTACT_PATH,
} from './workspace';

/**
 * Harcourts Your Day 2027: the agent's own workspace. Presentational only: `data` is the agent's GET /me payload
 * (docs/yourday/api-contract.md), already scoped by the server to this agent. Shows counts only for the agent's own
 * sponsored campaigns: never buyer details, other agents' data or prices.
 */

const CARD = 'rounded-3xl border border-slate-200 bg-white shadow-[0_20px_50px_-34px_rgba(0,31,73,0.4)]';
const PANEL = `${CARD} p-5 sm:p-9`;
const EYEBROW = 'text-xs font-semibold uppercase tracking-[0.2em] text-(--yd-blue-ink)';
// Full width on phones (with a little less padding, so the label stays on one line), natural width from `sm` up.
const WIDE_PRIMARY = `${btn.primaryOnLight} w-full max-sm:px-4 sm:w-auto`;
const SMALL_PRIMARY = 'inline-flex items-center justify-center gap-2 rounded-full bg-(--yd-navy) px-4 py-2 text-sm font-semibold text-white transition hover:bg-(--yd-ink) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--yd-navy)';
const SMALL_GHOST = 'inline-flex items-center justify-center gap-2 rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-(--yd-navy) transition hover:border-(--yd-navy) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--yd-navy)';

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

function Notice({ notice, onDismiss }) {
  const t = TONE[notice.tone] || TONE.info;
  return (
    <div role={t.role} className={`flex gap-3 rounded-2xl border p-4 text-sm leading-relaxed ${t.box}`} data-testid="workspace-notice">
      <t.Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {notice.title && <p className="font-semibold">{notice.title}</p>}
        {notice.text && <p className={notice.title ? 'mt-0.5' : ''}>{notice.text}</p>}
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

/** "A$200 sponsored · You pay $0". */
function ValueStrip({ figures }) {
  return (
    <dl className="mt-6 grid grid-cols-2 gap-3" data-testid="value-strip">
      <div className="rounded-2xl bg-slate-50 px-4 py-4 sm:px-5">
        <dt className="text-sm text-slate-600">Sponsored value</dt>
        <dd className="mt-1 text-2xl font-semibold tracking-tight text-(--yd-navy) sm:text-3xl">{figures.value}</dd>
      </div>
      <div className="rounded-2xl bg-emerald-50 px-4 py-4 sm:px-5">
        <dt className="text-sm text-emerald-900">You pay</dt>
        <dd className="mt-1 text-2xl font-semibold tracking-tight text-emerald-800 sm:text-3xl">{figures.payable}</dd>
      </div>
    </dl>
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

/* ───────────── status panels ───────────── */

function NonePanel({ eligibility }) {
  const canApply = eligibility?.canApply !== false;
  return (
    <section className={`${PANEL}`} aria-labelledby="yd-ws-panel" data-testid="panel-none">
      <PanelHeading Icon={UserPlus} tone="info" title={<span id="yd-ws-panel">You haven&rsquo;t registered for Your Day yet</span>}>
        <p>
          Your Day 2027 sponsors one Premarket campaign for each approved Harcourts agent. Register with your Harcourts
          office details, and once you&rsquo;re approved you can reserve your sponsored campaign here.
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
    <section className={`${PANEL}`} aria-labelledby="yd-ws-panel" data-testid={`panel-${state}`}>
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

const EVENT_NOT_OPEN = {
  preview: 'Reservations open when Your Day opens. You’ll be able to reserve your place here.',
  paused: 'Reservations are paused at the moment. Please check back soon.',
  closed: 'Your Day 2027 has closed, so no more places can be reserved.',
};

function ReservePanel({ me, now, onReserve, reserving }) {
  const figures = sponsorshipFigures(me);
  const lapsed = lapsedReservation(me.allocations, now);
  const eventStatus = me.event?.status;
  const notOpen = eventStatus && eventStatus !== 'open' ? (EVENT_NOT_OPEN[eventStatus] || EVENT_NOT_OPEN.paused) : null;
  const places = placesLine(me.event);
  const country = me.participant?.country;
  return (
    <section className={`${PANEL}`} aria-labelledby="yd-ws-panel" data-testid="panel-approved">
      <PanelHeading Icon={Ticket} tone="info" kicker="You’re approved" title={<span id="yd-ws-panel">Reserve your sponsored campaign</span>}>
        <p>
          Reserve your sponsored campaign place, then create the campaign while the place is held for you. One sponsored
          campaign per approved agent.
        </p>
      </PanelHeading>
      <ValueStrip figures={figures} />
      {lapsed && (
        <p className="mt-5 flex gap-2.5 text-sm leading-relaxed text-slate-600" data-testid="lapsed-note">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <span>
            Your earlier reservation{lapsed.expiresAt ? ` expired on ${formatLocalDateTime(lapsed.expiresAt, country)}` : ' expired'} before a campaign was
            created. You can reserve again while places remain.
          </span>
        </p>
      )}
      {notOpen ? (
        <p className="mt-7 rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">{notOpen}</p>
      ) : (
        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
          <button type="button" onClick={onReserve} disabled={reserving || !onReserve} aria-busy={reserving} className={`${WIDE_PRIMARY}`}>
            {reserving
              ? <><LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Reserving…</>
              : <>Reserve my sponsored campaign <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
          </button>
          {places && <p className="text-center text-sm text-slate-600 sm:text-left">{places}</p>}
        </div>
      )}
    </section>
  );
}

function ReservedPanel({ me, now }) {
  const figures = sponsorshipFigures(me);
  const country = me.participant?.country;
  const a = liveReservation(me.allocations, now);
  const until = formatLocalDateTime(a.expiresAt, country);
  const left = timeRemaining(a.expiresAt, now);
  const tz = countryInfo(country).timezone;
  return (
    <section className={`${PANEL}`} aria-labelledby="yd-ws-panel" data-testid="panel-reserved">
      <PanelHeading Icon={CircleCheck} tone="success" title={<span id="yd-ws-panel">Your sponsored place is reserved</span>}>
        <p>Create your campaign before the reservation expires. If it isn&rsquo;t used by then, the place is released for another agent.</p>
      </PanelHeading>
      <ValueStrip figures={figures} />
      <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <p className="text-sm text-slate-600">Reserved until</p>
          <p className="mt-0.5 text-base font-semibold text-slate-900 sm:text-lg" data-testid="reservation-expiry">
            <time dateTime={a.expiresAt} title={`${tz.replace(/_/g, ' ')} time`}>{until}</time>
          </p>
        </div>
        {left && (
          <p
            className={`inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1 text-sm font-semibold sm:self-auto ${left.urgent ? 'bg-amber-100 text-amber-900' : 'bg-sky-50 text-(--yd-blue-ink)'}`}
            data-testid="reservation-remaining"
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {left.text}
          </p>
        )}
      </div>
      <div className="mt-7">
        <Link href={createCampaignHref(a.id, country)} className={`${WIDE_PRIMARY}`} data-testid="create-campaign">
          Create my sponsored campaign <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          You&rsquo;ll use the usual Add Property steps. The campaign is marked as sponsored, so there&rsquo;s nothing to pay.
        </p>
      </div>
    </section>
  );
}

function RedeemedPanel({ me }) {
  const has = (me.campaigns || []).length > 0;
  return (
    <section className={`${PANEL}`} aria-labelledby="yd-ws-panel" data-testid="panel-redeemed">
      <PanelHeading Icon={BadgeCheck} tone="success" title={<span id="yd-ws-panel">Your sponsored campaign is underway</span>}>
        <p>
          {has
            ? 'Your sponsored place has been used for the campaign below. Its results update as buyers view it and share their price opinions.'
            : 'Your sponsored place has been used. A place stays with its campaign, so it can’t be reserved again if that campaign was removed.'}
        </p>
      </PanelHeading>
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

function CampaignCard({ c, sharing = true }) {
  const st = campaignStatus(c.status);
  const created = formatLocalDate(c.createdAt, c.country);
  const publicUrl = c.status === 'live' ? safeCampaignUrl(c.campaignUrl) : null;
  const m = c.metrics || {};
  const [shareOpen, setShareOpen] = useState(false);
  const shareId = useId();
  const canShare = sharing && !!c.propertyId && (c.status === 'live' || c.status === 'hidden');
  return (
    <li className={`${CARD} overflow-hidden`} data-testid="campaign-card">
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
            <span className="inline-flex items-center gap-1 rounded-full bg-(--yd-navy) px-2.5 py-0.5 text-xs font-semibold text-white">
              <Ticket className="h-3 w-3" aria-hidden="true" /> Sponsored · $0 payable
            </span>
          </div>
          <h3 className="mt-3 flex items-start gap-1.5 text-lg font-semibold leading-snug text-(--yd-navy)">
            <MapPin className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="min-w-0 break-words">{c.address || 'Address not available'}</span>
          </h3>
          {created && <p className="mt-1 pl-[1.375rem] text-sm text-slate-600">Created {created}</p>}
          {c.status === 'hidden' && (
            <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900" data-testid="campaign-private-hint">
              {st.hint}.
            </p>
          )}
          <dl className="mt-5 grid grid-cols-3 divide-x divide-slate-200 rounded-2xl bg-slate-50 py-3.5" data-testid="campaign-metrics">
            {CAMPAIGN_METRICS.map(({ key, label }) => (
              // Label first in the DOM (dt before dd), figure shown on top; justify-end keeps every figure on one line
              // when a label wraps on narrow screens.
              <div key={key} className="flex flex-col-reverse justify-end px-3 text-center sm:px-4">
                <dt className="mt-0.5 text-[11px] leading-tight text-slate-600 sm:text-xs">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums tracking-tight text-(--yd-navy) sm:text-2xl">{fmtCount(m[key])}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 flex flex-wrap gap-2.5">
            {c.propertyId && (
              <Link href={campaignHref(c.propertyId)} className={SMALL_PRIMARY}>
                Open campaign <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            {publicUrl && (
              <Link href={publicUrl} target="_blank" rel="noopener" className={SMALL_GHOST}>
                Buyer page <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
              </Link>
            )}
            {canShare && (
              <button
                type="button"
                onClick={() => setShareOpen((o) => !o)}
                aria-expanded={shareOpen}
                aria-controls={shareId}
                className={SMALL_GHOST}
                data-testid="share-toggle"
              >
                <QrCode className="h-4 w-4" aria-hidden="true" /> QR code and link
                <ChevronDown className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${shareOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </article>
      {canShare && shareOpen && (
        <div id={shareId} className="border-t border-slate-100 bg-slate-50/60 p-5 sm:p-6">
          <EventSharePanel propertyId={c.propertyId} address={c.address || ''} />
        </div>
      )}
    </li>
  );
}

function CampaignList({ campaigns, sharing = true }) {
  return (
    <section aria-labelledby="yd-ws-campaigns" data-testid="campaign-list">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1">
        <h2 id="yd-ws-campaigns" className="text-xl font-semibold tracking-[-0.015em] text-(--yd-navy)">
          {campaigns.length === 1 ? 'Your sponsored campaign' : 'Your sponsored campaigns'}
        </h2>
        <p className="text-sm text-slate-600">Results so far</p>
      </div>
      <ul className="mt-4 space-y-4">
        {campaigns.map((c) => <CampaignCard key={c.propertyId || c.address} c={c} sharing={sharing} />)}
      </ul>
      <p className="mt-3 px-1 text-xs leading-relaxed text-slate-600">
        Counts only, as of when this page was opened. Views leave out suspected link scanners; price opinions and registered
        buyers count genuine buyer responses.
      </p>
    </section>
  );
}

/* ───────────── side panels ───────────── */

function SponsorshipCard({ me, state }) {
  const f = sponsorshipFigures(me);
  const showUse = state === 'approved' || state === 'reserved' || state === 'redeemed';
  return (
    <section aria-labelledby="yd-ws-sponsorship" className="relative overflow-hidden rounded-3xl border border-white/15 bg-(--yd-navy) p-6 text-white shadow-[0_20px_50px_-30px_rgba(0,31,73,0.6)] max-sm:p-5 sm:p-7">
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
        <div className="flex items-baseline justify-between gap-4 pt-3">
          <dt className="text-sm text-white/75">{showUse ? 'Sponsored campaigns used' : 'Sponsored campaigns per agent'}</dt>
          <dd className="text-xl font-semibold tracking-tight">{showUse ? `${f.used} of ${f.limit}` : f.limit}</dd>
        </div>
      </dl>
      <p className="mt-4 text-xs leading-relaxed text-white/70">Nothing to pay for you, your vendor or your office.</p>
    </section>
  );
}

const STEPS = [
  { title: 'Register', body: 'Register with your Harcourts office details. We confirm you’re a Harcourts agent.' },
  { title: 'Reserve your place', body: 'Once approved, reserve your one sponsored campaign. The place is held for you while you set it up.' },
  { title: 'Create and follow', body: 'Create the campaign with nothing to pay, then follow its views, price opinions and registered buyers here.' },
];

function HowItWorks({ state }) {
  const step = currentStep(state);
  return (
    <section aria-labelledby="yd-ws-how" className={`${CARD} p-5 sm:p-7`} data-testid="how-it-works">
      <p className={EYEBROW}>Step by step</p>
      <h2 id="yd-ws-how" className="mt-2 text-lg font-semibold tracking-[-0.01em] text-(--yd-navy)">How Your Day works</h2>
      <ol className="mt-5 grid gap-5 sm:grid-cols-3 sm:gap-6">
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
  'Harcourts Your Day buyer page',
  'Branded QR code and share message',
  'Open-home iPad screen',
  'Campaign report and emails',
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
        Premarket sets up the {b.partner.name} {b.event.shortName} look on every sponsored campaign. There&rsquo;s nothing for
        you to design or upload, and your usual branding stays as it is for your other campaigns.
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

export default function WorkspaceView({ data, now, onReserve, reserving = false, notice = null, onDismissNotice, onSignOut, sharing = true }) {
  const state = workspaceState(data, now);
  const participant = data.participant || null;
  const campaigns = Array.isArray(data.campaigns) ? data.campaigns : [];
  const country = participant?.country;
  const office = participant?.declaredOffice;

  let panel;
  if (state === 'none') panel = <NonePanel eligibility={data.eligibility} />;
  else if (state === 'approved') panel = <ReservePanel me={data} now={now} onReserve={onReserve} reserving={reserving} />;
  else if (state === 'reserved') panel = <ReservedPanel me={data} now={now} />;
  else if (state === 'redeemed') panel = <RedeemedPanel me={data} />;
  else panel = <MessagePanel state={state} participant={participant} />;

  return (
    <WorkspaceShell onSignOut={onSignOut}>
      <section className="bg-(--yd-navy) text-white" aria-labelledby="yd-ws-title">
        <div className="mx-auto max-w-6xl px-5 pt-8 pb-16 sm:pt-14 sm:pb-24">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-(--yd-blue)">Agent workspace</p>
          <h1 id="yd-ws-title" className="mt-3 text-[2rem] leading-[1.1] font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
            {data.event?.name || YOURDAY.name}
          </h1>
          <p className="mt-4 hidden max-w-2xl text-lg leading-relaxed text-white/80 sm:block">
            Your application, your sponsored campaign place and how your sponsored campaign is going, all in one place.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 text-sm">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/[0.06] px-3 py-1 font-semibold text-white" data-testid="state-label">
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${state === 'reserved' || state === 'redeemed' || state === 'approved' ? 'bg-emerald-400' : 'bg-(--yd-gold)'}`} />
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
          <div className="space-y-6 lg:col-span-8">
            {notice && <Notice notice={notice} onDismiss={onDismissNotice} />}
            {panel}
            {campaigns.length > 0 && <CampaignList campaigns={campaigns} sharing={sharing} />}
            <HowItWorks state={state} />
          </div>
          <aside className="grid content-start gap-6 md:grid-cols-2 lg:col-span-4 lg:grid-cols-1" aria-label="About your sponsorship">
            <SponsorshipCard me={data} state={state} />
            <PreparedForYou />
            <KeyDates event={data.event} country={country} />
          </aside>
        </div>
      </main>
    </WorkspaceShell>
  );
}
