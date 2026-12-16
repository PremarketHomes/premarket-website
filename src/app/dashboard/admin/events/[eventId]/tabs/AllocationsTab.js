'use client';

import { useCallback, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { btn, input, fmtInt, fmtDateTime, Pill, Panel, Table, Loading, LoadError, useLoad, useAction, ConfirmAction } from '../../ui';

const EXTEND_OPTIONS = [24, 48, 72];

function AgentSelect({ agents, value, onChange, exclude, id }) {
  const options = agents.filter((a) => a.uid !== exclude);
  return (
    <label className="block" htmlFor={id}>
      <span className="text-xs font-medium text-slate-600">Approved agent</span>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={`${input} mt-1`}>
        <option value="">Choose an agent…</option>
        {options.map((a) => (
          <option key={a.uid} value={a.uid}>{a.name} · {a.declaredOffice?.name || a.country} ({fmtInt(a.allocations)} place{a.allocations === 1 ? '' : 's'})</option>
        ))}
      </select>
      {options.length === 0 && <span className="mt-1 block text-xs text-slate-500">There are no approved agents to choose from.</span>}
    </label>
  );
}

export default function AllocationsTab({ api, onChanged }) {
  const { data, error, loading, reload } = useLoad(() => api.allocations(), [api]);
  const approved = useLoad(() => api.participants('approved'), [api]);
  const done = useCallback(async () => { await Promise.all([reload(), approved.reload(), onChanged?.()]); }, [reload, approved, onChanged]);
  const { pending, run } = useAction(done);
  const [dialog, setDialog] = useState(null); // { kind, allocation? }
  const [uid, setUid] = useState('');
  const [hours, setHours] = useState(24);
  const agents = useMemo(() => approved.data?.participants || [], [approved.data]);
  // Live reservations first (soonest to expire at the top), then the rest, newest first.
  const rows = useMemo(() => [...(data?.allocations || [])].sort((x, y) => {
    const lx = x.status === 'reserved' ? 0 : 1;
    const ly = y.status === 'reserved' ? 0 : 1;
    if (lx !== ly) return lx - ly;
    return lx === 0 ? String(x.expiresAt || '').localeCompare(String(y.expiresAt || '')) : String(y.reservedAt || '').localeCompare(String(x.reservedAt || ''));
  }), [data]);

  const open = (kind, allocation = null) => { setUid(''); setHours(24); setDialog({ kind, allocation }); };
  const a = dialog?.allocation;

  const DIALOGS = {
    reserve: {
      title: 'Reserve a place for an agent',
      message: 'Holds one sponsored place for this agent. It counts against the cap and expires like any other reservation unless they create their campaign.',
      confirmLabel: 'Reserve place',
      disabled: !uid,
      fields: <AgentSelect id="reserve-agent" agents={agents} value={uid} onChange={setUid} />,
      go: () => run('reserve', () => api.allocate({ action: 'reserve', uid }), 'Place reserved.'),
    },
    release: {
      title: 'Release this reservation?',
      message: a && <>The place held for <span className="font-medium text-slate-900">{a.agentName}</span> goes back to the pool. They can reserve again if they are still approved and under their limit.</>,
      confirmLabel: 'Release place', variant: 'danger',
      go: () => run(`release-${a.id}`, () => api.allocate({ action: 'release', allocationId: a.id }), 'Reservation released.'),
    },
    reassign: {
      title: 'Reassign this reservation',
      message: a && <>Moves the place held for <span className="font-medium text-slate-900">{a.agentName}</span> to another approved agent.</>,
      confirmLabel: 'Reassign', disabled: !uid,
      fields: <AgentSelect id="reassign-agent" agents={agents} value={uid} onChange={setUid} exclude={a?.uid} />,
      go: () => run(`reassign-${a.id}`, () => api.allocate({ action: 'reassign', allocationId: a.id, toUid: uid }), 'Reservation reassigned.'),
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
      description="Each allocation is one sponsored place: reserved, then redeemed when the agent creates their campaign. Expired and released places go back to the pool."
      right={<button type="button" onClick={() => open('reserve')} disabled={!!pending || approved.loading} className={btn.primary}><Plus className="w-4 h-4" aria-hidden="true" />Reserve for agent</button>}
    >
      {error && !data ? <LoadError message={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className={loading ? 'opacity-60 transition-opacity' : ''}>
          <Table
            minWidth={1100}
            rows={rows}
            rowKey={(r) => r.id}
            empty="No places have been reserved yet."
            cols={[
              { key: 'agent', label: 'Agent', className: 'whitespace-nowrap', render: (r) => <div><p className="font-medium text-slate-900">{r.agentName || r.uid}</p><p className="text-[11px] text-slate-400 font-mono">{r.id}</p></div> },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
              { key: 'reservedAt', label: 'Reserved', render: (r) => <span className="text-xs text-slate-600 whitespace-nowrap">{fmtDateTime(r.reservedAt)}</span> },
              { key: 'expiresAt', label: 'Expires', render: (r) => <span className={`text-xs whitespace-nowrap ${r.status === 'reserved' ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>{r.status === 'reserved' || r.status === 'expired' ? fmtDateTime(r.expiresAt) : '–'}</span> },
              { key: 'redeemedAt', label: 'Redeemed', render: (r) => <span className="text-xs text-slate-600 whitespace-nowrap">{fmtDateTime(r.redeemedAt)}</span> },
              { key: 'propertyId', label: 'Campaign', render: (r) => (r.propertyId ? <span className="text-xs font-mono text-slate-600">{r.propertyId}</span> : <span className="text-xs text-slate-400">None yet</span>) },
              {
                key: 'actions', label: 'Actions', className: 'whitespace-nowrap', render: (r) => (r.status === 'reserved' ? (
                  <div className="flex gap-1.5">
                    <button type="button" disabled={!!pending} onClick={() => open('extend', r)} className={btn.small}>Extend</button>
                    <button type="button" disabled={!!pending} onClick={() => open('reassign', r)} className={btn.small}>Reassign</button>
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
