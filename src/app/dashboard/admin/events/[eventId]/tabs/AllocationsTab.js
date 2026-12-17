'use client';

import { useCallback, useMemo, useState } from 'react';
import { input, btn, fmtDateTime, Pill, Panel, Table, CountryChip, Loading, LoadError, useLoad, useAction, ConfirmAction } from '../../ui';

const EXTEND_OPTIONS = [24, 48, 72];

/**
 * Sponsored places. Each allocation belongs to ONE property submission: Premarket reserves it when it confirms the
 * property eligible (Property submissions › Reserve sponsorship, or on approval) and it is redeemed when the campaign is
 * created. Places are never reserved for an agent as such, so there is no "reserve" or "reassign" here: to move a
 * property to another agent, use "Assign to another agent" on the submission.
 */
export default function AllocationsTab({ api, onChanged, goTo }) {
  const { data, error, loading, reload } = useLoad(() => api.allocations(), [api]);
  // The submissions give each place its property address (the allocation rows carry the submission id only).
  const subs = useLoad(() => (api.submissions ? api.submissions({}) : Promise.resolve(null)), [api]);
  const done = useCallback(async () => { await Promise.all([reload(), subs.reload(), onChanged?.()]); }, [reload, subs, onChanged]);
  const { pending, run } = useAction(done);
  const [dialog, setDialog] = useState(null); // { kind, allocation }
  const [hours, setHours] = useState(24);
  const byId = useMemo(() => Object.fromEntries((subs.data?.submissions || []).map((s) => [s.id, s])), [subs.data]);
  // Live reservations first (soonest to expire at the top), then the rest, newest first.
  const rows = useMemo(() => [...(data?.allocations || [])].sort((x, y) => {
    const lx = x.status === 'reserved' ? 0 : 1;
    const ly = y.status === 'reserved' ? 0 : 1;
    if (lx !== ly) return lx - ly;
    return lx === 0 ? String(x.expiresAt || '').localeCompare(String(y.expiresAt || '')) : String(y.reservedAt || '').localeCompare(String(x.reservedAt || ''));
  }), [data]);

  const open = (kind, allocation) => { setHours(24); setDialog({ kind, allocation }); };
  const a = dialog?.allocation;
  const where = (r) => byId[r?.submissionId]?.address || null;

  const DIALOGS = {
    release: {
      title: 'Release this place?',
      message: a && <>The place held for <span className="font-medium text-slate-900">{where(a) || 'this property'}</span> ({a.agentName}) goes back to the pool, or to the next property on the waitlist. The submission stays open for review.</>,
      confirmLabel: 'Release place', variant: 'danger',
      go: () => run(`release-${a.id}`, () => api.allocate({ action: 'release', allocationId: a.id }), 'Place released.'),
    },
    extend: {
      title: 'Extend this reservation',
      message: a && <>Currently expires {fmtDateTime(a.expiresAt)}.</>,
      confirmLabel: `Extend by ${hours} hours`, disabled: !(hours > 0),
      fields: (
        <div>
          <span className="text-xs font-medium text-slate-600">Extend by</span>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {EXTEND_OPTIONS.map((h) => (
              <button key={h} type="button" aria-pressed={hours === h} onClick={() => setHours(h)} className={`px-3 py-1.5 rounded-md text-sm border ${hours === h ? 'border-orange-400 bg-orange-50 text-orange-700' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>{h} hours</button>
            ))}
            <label className="inline-flex items-center gap-2 text-sm text-slate-600">
              <span className="sr-only">Custom hours</span>
              <input type="number" min={1} max={720} value={hours} onChange={(e) => setHours(Math.max(0, Math.min(720, Number(e.target.value) || 0)))} className={`${input} w-24`} />
              hours
            </label>
          </div>
        </div>
      ),
      go: () => run(`extend-${a.id}`, () => api.allocate({ action: 'extend', allocationId: a.id, hours }), 'Reservation extended.'),
    },
  };
  const d = dialog ? DIALOGS[dialog.kind] : null;

  return (
    <Panel
      title="Allocations"
      description="Each allocation is one sponsored place for one property: reserved when Premarket confirms the property eligible, redeemed when its campaign is created. Expired and released places go back to the pool (Australia and New Zealand combined)."
    >
      {error && !data ? <LoadError message={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className={loading ? 'opacity-60 transition-opacity' : ''}>
          <Table
            minWidth={1100}
            rows={rows}
            rowKey={(r) => r.id}
            empty="No places have been reserved yet."
            cols={[
              {
                key: 'property', label: 'Property', className: 'min-w-[15rem]', render: (r) => (
                  <div>
                    <p className="font-medium text-slate-900">{where(r) || (r.submissionId ? <span className="font-normal text-slate-500">Address not set</span> : <span className="font-normal text-slate-500">No submission</span>)}</p>
                    {r.submissionId && goTo
                      ? <button type="button" onClick={() => goTo('submissions', r.submissionId)} className="mt-0.5 text-[11px] font-mono text-blue-700 hover:underline" aria-label={`Open submission ${r.submissionId}`}>{r.submissionId}</button>
                      : r.submissionId && <p className="text-[11px] font-mono text-slate-400">{r.submissionId}</p>}
                  </div>
                ),
              },
              { key: 'agent', label: 'Agent', className: 'whitespace-nowrap', render: (r) => <div><p className="text-slate-800">{r.agentName || r.uid}</p>{r.country && <p className="mt-0.5"><CountryChip code={r.country} /></p>}</div> },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
              { key: 'reservedAt', label: 'Reserved', render: (r) => <span className="text-xs text-slate-600 whitespace-nowrap">{fmtDateTime(r.reservedAt)}</span> },
              { key: 'expiresAt', label: 'Expires', render: (r) => <span className={`text-xs whitespace-nowrap ${r.status === 'reserved' ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>{r.status === 'reserved' || r.status === 'expired' ? fmtDateTime(r.expiresAt) : '–'}</span> },
              { key: 'redeemedAt', label: 'Redeemed', render: (r) => <span className="text-xs text-slate-600 whitespace-nowrap">{fmtDateTime(r.redeemedAt)}</span> },
              { key: 'propertyId', label: 'Campaign', render: (r) => (r.propertyId ? <span className="text-xs font-mono text-slate-600">{r.propertyId}</span> : <span className="text-xs text-slate-400">None yet</span>) },
              {
                key: 'actions', label: 'Actions', render: (r) => (r.status === 'reserved' ? (
                  <div className="flex flex-wrap gap-1.5 max-w-[12rem]">
                    <button type="button" disabled={!!pending} onClick={() => open('extend', r)} className={btn.small}>Extend</button>
                    <button type="button" disabled={!!pending} onClick={() => open('release', r)} className={btn.smallDanger}>Release</button>
                  </div>
                ) : <span className="text-xs text-slate-400">No actions</span>),
              },
            ]}
          />
        </div>
      )}

      <ConfirmAction
        open={!!d}
        title={d?.title || ''}
        message={d?.message}
        confirmLabel={d?.confirmLabel || ''}
        variant={d?.variant || 'primary'}
        confirmDisabled={!!d?.disabled}
        onClose={() => setDialog(null)}
        onConfirm={() => d.go()}
      >
        {d?.fields}
      </ConfirmAction>
    </Panel>
  );
}
