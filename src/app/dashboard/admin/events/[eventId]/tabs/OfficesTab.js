'use client';

import { useMemo, useState } from 'react';
import { fmtInt, Panel, Table, CountryChip, Loading, LoadError, useLoad } from '../../ui';

const COUNTRIES = [['', 'All'], ['AU', 'Australia'], ['NZ', 'New Zealand']];
const METRICS = ['agents', 'activatedAgents', 'submissions', 'campaigns', 'views', 'priceOpinions', 'registrations'];

/**
 * Your Day as one event-level "office": every participating Harcourts office in one table, with the event totals.
 * Counts only (no buyer identities, no individual price opinions).
 */
export default function OfficesTab({ api }) {
  const { data, error, loading, reload } = useLoad(() => api.offices(), [api]);
  const [country, setCountry] = useState('');
  const rows = useMemo(() => (data?.offices || []).filter((o) => !country || o.country === country), [data, country]);
  // The server's totals for the whole event; a country view adds up its own rows.
  const totals = useMemo(() => {
    if (!country) return data?.totals || {};
    return Object.fromEntries(METRICS.map((k) => [k, rows.reduce((t, o) => t + (Number(o[k]) || 0), 0)]));
  }, [country, data, rows]);

  const footer = {
    name: <span>{country ? `${COUNTRIES.find(([c]) => c === country)[1]} total` : 'Your Day total'} <span className="font-normal text-slate-500">({fmtInt(rows.length)} {rows.length === 1 ? 'office' : 'offices'})</span></span>,
    ...Object.fromEntries(METRICS.map((k) => [k, fmtInt(totals[k] ?? 0)])),
  };

  return (
    <Panel
      title="Participating offices"
      description="Your Day as a single office across Australia and New Zealand: every participating office, its agents and its campaign results."
      right={(
        <div role="group" aria-label="Filter by country" className="flex flex-wrap gap-1">
          {COUNTRIES.map(([value, name]) => (
            <button key={value || 'all'} type="button" aria-pressed={country === value} onClick={() => setCountry(value)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${country === value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
              {name}
            </button>
          ))}
        </div>
      )}
    >
      {error && !data ? <LoadError message={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className={loading ? 'opacity-60 transition-opacity' : ''} data-testid="offices-table">
          <Table
            minWidth={940}
            rows={rows}
            rowKey={(o) => o.officeKey}
            empty="No participating offices yet."
            footer={rows.length ? footer : null}
            cols={[
              { key: 'name', label: 'Office', className: 'min-w-[15rem]', render: (o) => <div><p className="font-medium text-slate-900">{o.name}</p><p className="text-xs text-slate-500">{o.city}</p></div> },
              { key: 'country', label: 'Country', render: (o) => <CountryChip code={o.country} /> },
              { key: 'agents', label: 'Agents', align: 'right', render: (o) => fmtInt(o.agents) },
              { key: 'activatedAgents', label: 'Activated', align: 'right', render: (o) => fmtInt(o.activatedAgents) },
              { key: 'submissions', label: 'Submissions', align: 'right', render: (o) => fmtInt(o.submissions) },
              { key: 'campaigns', label: 'Campaigns', align: 'right', render: (o) => fmtInt(o.campaigns) },
              { key: 'views', label: 'Views', align: 'right', render: (o) => fmtInt(o.views) },
              { key: 'priceOpinions', label: 'Price opinions', align: 'right', render: (o) => fmtInt(o.priceOpinions) },
              { key: 'registrations', label: 'Registrations', align: 'right', render: (o) => fmtInt(o.registrations) },
            ]}
          />
        </div>
      )}
    </Panel>
  );
}
