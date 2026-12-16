'use client';

import { useState } from 'react';
import { Play, Pause, Square } from 'lucide-react';
import { formatMoney, YOURDAY } from '../../../../../utils/events/yourday';
import { card, label, btn, fmtInt, Pill, Panel, Table, CountryChip, COUNTRY_NAME, useAction, ConfirmAction } from '../../ui';

const STATUS_COPY = {
  open: { verb: 'Open', title: 'Open the event?', message: 'Approved agents will be able to reserve sponsored places and create sponsored campaigns, up to the "available now" limit.', variant: 'primary', icon: Play },
  paused: { verb: 'Pause', title: 'Pause the event?', message: 'No new reservations or sponsored campaigns can be started while paused. Existing reservations and campaigns are not affected.', variant: 'primary', icon: Pause },
  closed: { verb: 'Close', title: 'Close the event?', message: 'Closing stops all new applications, reservations and sponsored campaigns. Existing sponsored campaigns stay live. You can reopen it later from here.', variant: 'danger', icon: Square },
};

function transitions(status) {
  if (status === 'open') return ['paused', 'closed'];
  if (status === 'paused') return ['open', 'closed'];
  if (status === 'closed') return ['open'];
  return ['open', 'closed']; // preview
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
  const { pending, run } = useAction(onChanged);
  const status = event.status || 'preview';
  const cap = counters.cap || 0;
  const usedPct = cap > 0 ? Math.min(100, ((counters.redeemed || 0) / cap) * 100) : 0;
  const reservedPct = cap > 0 ? Math.min(100 - usedPct, ((counters.reserved || 0) / cap) * 100) : 0;
  const availPct = cap > 0 ? Math.min(100, ((counters.availableNow || 0) / cap) * 100) : 0;

  return (
    <div className="space-y-6">
      <section className={`${card} p-5 flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-3">
          <p className={label}>Status</p>
          <Pill value={status} className="text-xs px-2.5 py-1" />
        </div>
        <div className="flex flex-wrap gap-2">
          {transitions(status).map((to) => {
            const c = STATUS_COPY[to];
            const Icon = c.icon;
            return (
              <button key={to} type="button" disabled={!!pending} onClick={() => setConfirming(to)} className={to === 'closed' ? btn.secondary : btn.primary}>
                <Icon className="w-4 h-4" aria-hidden="true" />{c.verb}
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Counter name="Cap" value={counters.cap} hint="Sponsored places in total" />
        <Counter name="Redeemed" value={counters.redeemed} hint="Sponsored campaigns created" strong />
        <Counter name="Reserved" value={counters.reserved} hint="Held, not yet used" />
        <Counter name="Remaining" value={counters.remaining} hint="Not reserved or redeemed" />
        <Counter name="Release limit" value={counters.availableNow} hint="How many of the cap can be booked at the moment (a setting)" />
      </div>

      <section className={`${card} p-5`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">Places</h3>
          <p className="text-xs text-slate-500 tabular-nums">{fmtInt(counters.redeemed)} redeemed + {fmtInt(counters.reserved)} reserved of {fmtInt(cap)}</p>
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

        <Panel title="Applications" right={<button type="button" onClick={() => goTo('applications')} className="text-xs font-medium text-orange-600 hover:text-orange-700">Review applications</button>}>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[['invited', 'Invited (roster)'], ['applied', 'Awaiting decision'], ['approved', 'Approved'], ['waitlisted', 'Waitlisted'], ['declined', 'Declined']].map(([k, name]) => (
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
        message={confirming ? <><p>{STATUS_COPY[confirming].message}</p><p className="mt-2 text-xs text-slate-500">Current status: {status}. This is recorded in the audit log.</p></> : null}
        confirmLabel={confirming ? `${STATUS_COPY[confirming].verb} event` : ''}
        variant={confirming ? STATUS_COPY[confirming].variant : 'primary'}
        onClose={() => setConfirming(null)}
        onConfirm={() => run(`status-${confirming}`, () => api.patch({ status: confirming }), `Event ${confirming === 'open' ? 'opened' : confirming}.`)}
      />
    </div>
  );
}
