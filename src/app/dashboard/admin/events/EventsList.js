'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { ChevronRight, CalendarDays, ArrowRight } from 'lucide-react';
import { EVENTS, formatMoney } from '../../../utils/events/yourday';
import { eventApi, fixtureApi } from './api';
import { card, label, fmtInt, Pill, SyntheticPill, useLoad } from './ui';

function EventCard({ def, fixture }) {
  const api = useMemo(() => (fixture ? fixtureApi(fixture) : eventApi(def.id)), [fixture, def.id]);
  const { data, error, loading } = useLoad(() => api.summary(), [api]);
  const c = data?.counters;
  const href = `/dashboard/admin/events/${def.id}${fixture ? '?fixture=1' : ''}`;
  return (
    <Link href={href} className={`${card} block p-5 sm:p-6 hover:shadow-md hover:border-slate-300 transition-all group`}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-lg bg-[#001f49] text-white flex items-center justify-center shrink-0"><CalendarDays className="w-5 h-5" aria-hidden="true" /></span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">{data?.event?.name || def.name}</h2>
            <p className="text-xs text-slate-500 mt-0.5">Partner: {def.partner?.name} · {(data?.event?.countries || Object.keys(def.countries)).join(' and ')} · <span className="font-mono">{def.id}</span></p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {data?.synthetic && <SyntheticPill />}
          {data?.event?.status ? <Pill value={data.event.status} /> : loading ? <span className="text-xs text-slate-400">Loading…</span> : null}
        </div>
      </div>

      {error && !data ? (
        <p className="mt-5 text-sm text-slate-500">{error === 'Request failed (404)' ? 'Event data is not available here.' : `Could not load event data: ${error}`}</p>
      ) : (
        <dl className="mt-5 grid grid-cols-2 sm:grid-cols-5 gap-4">
          {[
            ['Cap', c?.cap],
            ['Redeemed', c?.redeemed],
            ['Reserved', c?.reserved],
            ['Awaiting decision', data?.applications?.applied],
          ].map(([name, v]) => (
            <div key={name}><dt className={label}>{name}</dt><dd className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{fmtInt(v)}</dd></div>
          ))}
          <div><dt className={label}>Value utilised</dt><dd className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{data?.value?.utilised ? formatMoney(data.value.utilised.amount, data.value.utilised.currency) : '–'}</dd></div>
        </dl>
      )}
      <p className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-orange-600 group-hover:text-orange-700">Open console<ArrowRight className="w-4 h-4" aria-hidden="true" /></p>
    </Link>
  );
}

/** Lists the events defined in utils/events (Your Day 2027 for now). Data is fetched per event from the admin API. */
export default function EventsList({ fixture = null }) {
  return (
    <div className="text-slate-700">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm mb-6">
        <Link href="/dashboard/admin" className="text-slate-400 hover:text-slate-600 transition-colors">Admin</Link>
        <ChevronRight className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
        <span className="font-semibold text-slate-900">Events</span>
      </nav>
      <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Events</h1>
      <p className="mt-1 text-sm text-slate-500 max-w-2xl">Sponsored programmes run on Premarket. Each event has its own applications, places, leadership reporting and audit log.</p>
      <div className="mt-6 grid gap-4 max-w-4xl">
        {Object.values(EVENTS).map((def) => <EventCard key={def.id} def={def} fixture={fixture} />)}
      </div>
    </div>
  );
}
