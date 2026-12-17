'use client';

import { useState } from 'react';
import { Play, Pause, Square, Presentation, EyeOff } from 'lucide-react';
import { formatMoney, YOURDAY } from '../../../../../utils/events/yourday';
import { card, label, btn, fmtInt, Pill, Panel, Table, CountryChip, COUNTRY_NAME, useAction, useLoad, ConfirmAction } from '../../ui';
import { CLOSED_SUBMISSION_STATUSES } from '../../../../../utils/events/submissions';

// Typed to confirm the official public launch (leaving the private presentation). The server also requires it.
export const PUBLIC_LAUNCH_PHRASE = 'OPEN YOUR DAY';
const PRIVATE = ['draft', 'preview'];
const STATUS_LABEL = { draft: 'Draft (hidden)', preview: 'Presentation (private)', open: 'Open', paused: 'Paused', closed: 'Closed', archived: 'Archived' };

const STATUS_COPY = {
  preview: { verb: 'Start private presentation', title: 'Start the private presentation?', message: 'The event page opens only for people you send a personal link to (Presentation tab). Nobody can register, activate a workspace or be invited as a leader, and no event email or founder alert is sent.', variant: 'primary', icon: Presentation },
  draft: { verb: 'Hide (back to draft)', title: 'Hide the event?', message: 'The event page is hidden from everyone, including people with presentation links. Their links work again if you restart the private presentation.', variant: 'danger', icon: EyeOff },
  launch: { verb: 'Open to the public', title: 'Open the event to the public?', message: 'This is the official launch. The event page becomes public, eligible agents can register and submit properties, and event emails and founder alerts that are switched on start sending. Only do this once Harcourts has approved the partnership and final activation approval has been given.', variant: 'danger', icon: Play },
  open: { verb: 'Open', title: 'Open the event?', message: 'Approved agents will be able to submit properties. Premarket reviews each one, reserves a sponsored place for it and creates its campaign, up to the "available now" limit.', variant: 'primary', icon: Play },
  paused: { verb: 'Pause', title: 'Pause the event?', message: 'No new places are reserved and no sponsored campaigns are created while paused. Existing reservations and campaigns are not affected.', variant: 'primary', icon: Pause },
  closed: { verb: 'Close', title: 'Close the event?', message: 'Closing stops all new applications, property submissions, reservations and sponsored campaigns. Existing sponsored campaigns stay live. You can reopen it later from here.', variant: 'danger', icon: Square },
};

// Submission tiles on the Overview: the open pipeline in order, then everything closed in one tile.
const SUBMISSION_TILES = [
  ['received', 'Received'], ['importing', 'Importing'], ['review', 'In review'], ['needs_info', 'Needs info'],
  ['reserved', 'Place reserved'], ['waitlisted', 'Waitlisted'], ['ready', 'Campaign ready'], ['closed', 'Closed'],
];

// 'launch' = draft/preview → open (typed confirmation). Public statuses never go back to the private presentation.
export function transitions(status) {
  if (status === 'open') return ['paused', 'closed'];
  if (status === 'paused') return ['open', 'closed'];
  if (status === 'closed') return ['open'];
  if (status === 'preview') return ['launch', 'draft'];
  return ['preview']; // draft
}

function Counter({ name, value, hint, strong }) {
  return (
    <div className={`${card} p-4`}>
      <p className={label}>{name}</p>
      <p className={`mt-2 text-2xl font-bold tabular-nums ${strong ? 'text-orange-600' : 'text-slate-900'}`}>{fmtInt(value)}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export default function OverviewTab({ api, summary, onChanged, goTo }) {
  const { event = {}, counters = {}, applications = {}, distribution = {}, value = {} } = summary;
  const [confirming, setConfirming] = useState(null);
  const [phrase, setPhrase] = useState('');
  const { pending, run } = useAction(onChanged);
  const status = event.status || 'draft';
  const isPrivate = PRIVATE.includes(status);
  const ask = (to) => { setPhrase(''); setConfirming(to); };
  const target = (to) => (to === 'launch' ? 'open' : to);
  const done = (to) => ({ launch: 'Event opened to the public.', open: 'Event opened.', preview: 'Private presentation started.', draft: 'Event hidden.' }[to] || `Event ${to}.`);
  const cap = counters.cap || 0;
  const usedPct = cap > 0 ? Math.min(100, ((counters.redeemed || 0) / cap) * 100) : 0;
  const reservedPct = cap > 0 ? Math.min(100 - usedPct, ((counters.reserved || 0) / cap) * 100) : 0;
  const availPct = cap > 0 ? Math.min(100, ((counters.availableNow || 0) / cap) * 100) : 0;
  // Submission counts: from the summary (`submissions.byStatus`) when the server includes them, otherwise from the queue.
  const subs = useLoad(() => (summary.submissions?.byStatus ? Promise.resolve({ counts: summary.submissions.byStatus })
    : api?.submissions ? api.submissions({}) : Promise.resolve(null)), [api, summary]);
  const subCounts = subs.data?.counts || null;
  const tileCount = (k) => (k === 'closed'
    ? CLOSED_SUBMISSION_STATUSES.filter((s) => s !== 'ready').reduce((t, s) => t + (subCounts?.[s] || 0), 0)
    : subCounts?.[k] || 0);
  const appTiles = [['invited', 'Invited (roster)'], ['applied', 'Awaiting decision'], ['approved', 'Approved'], ['declined', 'Declined'],
    // Agents are no longer waitlisted (properties are); legacy entries still show if there are any.
    ...(applications.waitlisted > 0 ? [['waitlisted', 'Waitlisted (legacy)']] : [])];

  return (
    <div className="space-y-6">
      <section className={`${card} p-5 flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-3">
          <p className={label}>Status</p>
          <Pill value={status} className="text-xs px-2.5 py-1">{STATUS_LABEL[status]}</Pill>
        </div>
        <div className="flex flex-wrap gap-2">
          {transitions(status).map((to) => {
            const c = STATUS_COPY[to];
            const Icon = c.icon;
            return (
              <button key={to} type="button" disabled={!!pending} onClick={() => ask(to)} className={to === 'closed' || to === 'launch' || to === 'draft' ? btn.secondary : btn.primary} data-testid={`status-${to}`}>
                <Icon className="w-4 h-4" aria-hidden="true" />{c.verb}
              </button>
            );
          })}
        </div>
        {isPrivate && (
          <p className="basis-full text-xs text-slate-500" data-testid="status-private-note">
            {status === 'draft'
              ? 'Hidden: nobody can see the event page.'
              : 'Private presentation: the event page opens only through personal links (Presentation tab). Registration, activation, leadership invitations, event emails and founder alerts stay off until the event is opened to the public.'}
          </p>
        )}
      </section>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Counter name="Cap" value={counters.cap} hint="Sponsored places, Australia and New Zealand combined" />
        <Counter name="Redeemed" value={counters.redeemed} hint="Sponsored campaigns created" strong />
        <Counter name="Reserved" value={counters.reserved} hint="Held for properties being prepared" />
        <Counter name="Remaining" value={counters.remaining} hint="Not reserved or redeemed" />
        <Counter name="Release limit" value={counters.availableNow} hint="How many of the cap can be used at the moment (a setting)" />
      </div>

      <section className={`${card} p-5`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">Places <span className="font-normal text-slate-500">(Australia and New Zealand combined)</span></h3>
          <p className="text-xs text-slate-500 tabular-nums">
            {fmtInt(counters.redeemed)} redeemed + {fmtInt(counters.reserved)} reserved of {fmtInt(cap)} · {fmtInt(counters.remaining)} remaining
            {summary.availability && Number.isFinite(summary.availability.openNow) ? ` · ${fmtInt(summary.availability.openNow)} open now` : ''}
          </p>
        </div>
        <div className="relative mt-3 h-3 rounded-full bg-slate-100 overflow-hidden flex gap-[2px]" role="img" aria-label={`${fmtInt(counters.redeemed)} redeemed, ${fmtInt(counters.reserved)} reserved, ${fmtInt(counters.remaining)} remaining of ${fmtInt(cap)}; ${fmtInt(counters.availableNow)} available now`}>
          {usedPct > 0 && <span className="h-full bg-orange-500" style={{ width: `${usedPct}%` }} />}
          {reservedPct > 0 && <span className="h-full bg-orange-300" style={{ width: `${reservedPct}%` }} />}
          {availPct > 0 && availPct < 100 && <span aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-slate-500" style={{ left: `${availPct}%` }} />}
        </div>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-orange-500" />Redeemed</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-orange-300" />Reserved</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-100 ring-1 ring-inset ring-slate-200" />Remaining</span>
          {availPct > 0 && availPct < 100 && <span className="inline-flex items-center gap-1.5"><span className="w-0.5 h-3 bg-slate-500" />Available now limit</span>}
        </p>
      </section>

      <Panel
        title="Property submissions"
        description="Every property an agent submits is reviewed by Premarket before it becomes a sponsored campaign. Agents may submit as many properties as they like; the 100 places are the only limit."
        right={<button type="button" onClick={() => goTo('submissions')} className="text-xs font-medium text-orange-600 hover:text-orange-700">Open the queue</button>}
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="submission-tiles">
          {SUBMISSION_TILES.map(([k, name]) => (
            <button key={k} type="button" onClick={() => goTo('submissions')} className="text-left rounded-lg border border-slate-100 hover:border-slate-300 p-3 transition-colors">
              <p className="text-[11px] text-slate-500">{name}</p>
              <p className={`mt-1 text-xl font-bold tabular-nums ${(k === 'review' || k === 'needs_info') && tileCount(k) > 0 ? 'text-blue-700' : 'text-slate-900'}`}>{subCounts ? fmtInt(tileCount(k)) : '–'}</p>
            </button>
          ))}
        </div>
      </Panel>

      <div className="grid lg:grid-cols-2 gap-6">
        <Panel title="Sponsorship value" description="Value is always counted in Australian dollars. Sponsored campaigns are excluded from billing.">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className={label}>Value utilised</p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">{value.utilised ? formatMoney(value.utilised.amount, value.utilised.currency) : '–'}</p>
              <p className="mt-1 text-xs text-slate-500">{formatMoney(event.sponsorship?.valueAmount ?? YOURDAY.sponsorship.valueAmount, event.sponsorship?.valueCurrency || 'AUD')} per sponsored campaign · {fmtInt(event.sponsorship?.cap ?? YOURDAY.sponsorship.cap)} × {formatMoney(event.sponsorship?.valueAmount ?? YOURDAY.sponsorship.valueAmount, 'AUD')} = {formatMoney((event.sponsorship?.cap ?? YOURDAY.sponsorship.cap) * (event.sponsorship?.valueAmount ?? YOURDAY.sponsorship.valueAmount), 'AUD')} in total</p>
            </div>
            <div>
              <p className={label}>Payable by agents</p>
              <p className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">{value.payable ? formatMoney(value.payable.amount, value.payable.currency) : '–'}</p>
              <p className="mt-1 text-xs text-slate-500">Nothing is charged for sponsored campaigns</p>
            </div>
          </div>
        </Panel>

        <Panel title="Agents" description="Approval lets an agent submit properties. It never reserves a place." right={<button type="button" onClick={() => goTo('applications')} className="text-xs font-medium text-orange-600 hover:text-orange-700">Review applications</button>}>
          <div className={`grid grid-cols-2 gap-3 ${appTiles.length > 4 ? 'sm:grid-cols-5' : 'sm:grid-cols-4'}`}>
            {appTiles.map(([k, name]) => (
              <button key={k} type="button" onClick={() => goTo('applications', k)} className="text-left rounded-lg border border-slate-100 hover:border-slate-300 p-3 transition-colors">
                <p className="text-[11px] text-slate-500">{name}</p>
                <p className={`mt-1 text-xl font-bold tabular-nums ${k === 'applied' && applications.applied > 0 ? 'text-blue-700' : 'text-slate-900'}`}>{fmtInt(applications[k] ?? 0)}</p>
              </button>
            ))}
          </div>
        </Panel>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-6">
        <Panel title="By country">
          <Table
            minWidth={280}
            rows={distribution.byCountry || []}
            rowKey={(r) => r.country}
            empty="No participants yet."
            cols={[
              { key: 'country', label: 'Country', render: (r) => <span className="inline-flex items-center gap-2"><CountryChip code={r.country} />{COUNTRY_NAME[r.country] || r.country}</span> },
              { key: 'agents', label: 'Agents', align: 'right', render: (r) => fmtInt(r.agents) },
              { key: 'campaigns', label: 'Campaigns', align: 'right', render: (r) => fmtInt(r.campaigns) },
            ]}
          />
        </Panel>
        <Panel title="By office">
          <Table
            minWidth={460}
            rows={distribution.byOffice || []}
            rowKey={(r) => `${r.country}-${r.office}`}
            empty="No offices yet."
            cols={[
              { key: 'office', label: 'Office', render: (r) => <span className="text-slate-900">{r.office}</span> },
              { key: 'country', label: 'Country', render: (r) => <CountryChip code={r.country} /> },
              { key: 'agents', label: 'Agents', align: 'right', render: (r) => fmtInt(r.agents) },
              { key: 'campaigns', label: 'Campaigns', align: 'right', render: (r) => fmtInt(r.campaigns) },
            ]}
          />
        </Panel>
      </div>

      <ConfirmAction
        open={!!confirming}
        title={confirming ? STATUS_COPY[confirming].title : ''}
        message={confirming ? <><p>{STATUS_COPY[confirming].message}</p><p className="mt-2 text-xs text-slate-500">Current status: {STATUS_LABEL[status] || status}. This is recorded in the audit log.</p></> : null}
        confirmLabel={confirming ? (confirming === 'launch' ? 'Open to the public' : ['preview', 'draft'].includes(confirming) ? STATUS_COPY[confirming].verb : `${STATUS_COPY[confirming].verb} event`) : ''}
        variant={confirming ? STATUS_COPY[confirming].variant : 'primary'}
        confirmDisabled={confirming === 'launch' && phrase.trim() !== PUBLIC_LAUNCH_PHRASE}
        onClose={() => setConfirming(null)}
        onConfirm={() => run(`status-${confirming}`, () => api.patch({ status: target(confirming), ...(confirming === 'launch' ? { confirmPublicLaunch: true } : {}) }), done(confirming))}
      >
        {confirming === 'launch' && (
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Type <span className="font-mono font-semibold text-slate-900">{PUBLIC_LAUNCH_PHRASE}</span> to confirm</span>
            <input value={phrase} onChange={(e) => setPhrase(e.target.value)} autoComplete="off" spellCheck={false} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-400" data-testid="launch-phrase" />
          </label>
        )}
      </ConfirmAction>
    </div>
  );
}
