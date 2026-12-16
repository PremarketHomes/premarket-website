'use client';

import { formatMoney } from '../../../../../utils/events/yourday';
import { fmtInt, fmtDate, Pill, Panel, Table, CountryChip, Loading, LoadError, useLoad } from '../../ui';

/** "Sponsored · A$200 value · A$0 payable": each amount in its own currency, never combined. */
export function billingLabel(billing) {
  if (!billing) return '–';
  if (!billing.sponsored) return billing.status || '–';
  const parts = ['Sponsored'];
  if (billing.value) parts.push(`${formatMoney(billing.value.amount, billing.value.currency)} value`);
  if (billing.payable) parts.push(`${formatMoney(billing.payable.amount, billing.payable.currency)} payable`);
  return parts.join(' · ');
}

export default function CampaignsTab({ api }) {
  const { data, error, loading, reload } = useLoad(() => api.campaigns(), [api]);
  const rows = data?.campaigns || [];
  return (
    <Panel title="Sponsored campaigns" description="Campaigns created with a Your Day place. They are excluded from billing: the agent pays nothing and the value is counted against the sponsorship.">
      {error && !data ? <LoadError message={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className={loading ? 'opacity-60 transition-opacity' : ''}>
          <Table
            minWidth={1000}
            rows={rows}
            rowKey={(c) => c.propertyId}
            empty="No sponsored campaigns yet."
            cols={[
              {
                key: 'address', label: 'Campaign', className: 'min-w-[18rem]', render: (c) => (
                  <div>
                    <p className="font-medium text-slate-900">{c.address || 'Address not set'}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{c.agentName}{c.office ? ` · ${c.office}` : ''}</p>
                    <p className="text-[11px] font-mono text-slate-400">{c.propertyId}</p>
                  </div>
                ),
              },
              { key: 'country', label: 'Country', render: (c) => <CountryChip code={c.country} /> },
              { key: 'status', label: 'Status', render: (c) => <Pill value={c.status} /> },
              { key: 'createdAt', label: 'Created', render: (c) => <span className="text-xs text-slate-600 whitespace-nowrap">{fmtDate(c.createdAt)}</span> },
              { key: 'views', label: 'Views', align: 'right', render: (c) => fmtInt(c.metrics?.views) },
              { key: 'opinions', label: 'Opinions', align: 'right', render: (c) => fmtInt(c.metrics?.priceOpinions) },
              { key: 'registrations', label: 'Registered', align: 'right', render: (c) => fmtInt(c.metrics?.registrations) },
              {
                key: 'billing', label: 'Billing', className: 'whitespace-nowrap', render: (c) => (
                  <span className="inline-flex px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-xs font-medium" title={c.billing?.status ? `Billing status: ${c.billing.status}` : undefined}>{billingLabel(c.billing)}</span>
                ),
              },
            ]}
          />
        </div>
      )}
    </Panel>
  );
}
