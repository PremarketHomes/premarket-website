'use client';

import { useCallback, useMemo, useState } from 'react';
import { ShieldCheck, ShieldQuestion, Link2, Link2Off } from 'lucide-react';
import { btn, fmtInt, fmtDateTime, Pill, Panel, Table, CountryChip, Loading, LoadError, useLoad, useAction, ConfirmAction } from '../../ui';

// Agents are no longer waitlisted (properties are, when no place is free): 'waitlisted' is accepted from a link or
// legacy data but is not offered as a filter or an action.
export const PARTICIPANT_STATUSES = ['invited', 'applied', 'approved', 'declined', 'withdrawn', 'removed'];
const LEGACY_STATUSES = ['waitlisted'];
const STATUS_ORDER = { applied: 0, waitlisted: 1, invited: 2, approved: 3, declined: 4, removed: 5, withdrawn: 6 };

const VERIFICATION = {
  'email-domain': 'Email domain',
  office: 'Office match',
  admin: 'Admin',
  roster: 'Harcourts roster',
};

// Which decisions make sense from each status (the server re-checks every one). An invited (roster-prepared) agent
// is approved by activating themselves (accepting the terms), never by an admin.
export const ACTIONS_FOR = {
  invited: ['remove'],
  applied: ['approve', 'decline'],
  waitlisted: ['approve', 'decline'],
  declined: ['approve'],
  approved: ['remove'],
  withdrawn: [],
  removed: [],
};

const ACTION_COPY = {
  approve: { label: 'Approve', title: 'Approve this agent?', body: 'They become a Your Day participant and can submit properties from their workspace. Approval does not reserve a sponsored place: Premarket reserves one for each property it confirms eligible.', variant: 'primary', done: 'Agent approved.' },
  decline: { label: 'Decline', title: 'Decline this application?', body: 'They will not be able to submit properties for Your Day.', variant: 'danger', done: 'Application declined.' },
  remove: { label: 'Remove', title: 'Remove this agent from the event?', body: 'Places held for their properties are released, and an unused activation link stops working for Your Day. Sponsored campaigns already created stay live and sponsored. Their Premarket account is not changed.', variant: 'danger', done: 'Agent removed.' },
};

function Verification({ method }) {
  if (!method) return <span className="inline-flex items-center gap-1 text-xs text-slate-500"><ShieldQuestion className="w-3.5 h-3.5" aria-hidden="true" />Unverified</span>;
  return <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />{VERIFICATION[method] || method}</span>;
}

export default function ApplicationsTab({ api, onChanged, initialStatus = '' }) {
  const [status, setStatus] = useState(PARTICIPANT_STATUSES.includes(initialStatus) || LEGACY_STATUSES.includes(initialStatus) ? initialStatus : '');
  const { data, error, loading, reload } = useLoad(() => api.participants(status), [api, status]);
  const done = useCallback(async () => { await Promise.all([reload(), onChanged?.()]); }, [reload, onChanged]);
  const { pending, run } = useAction(done);
  const [confirm, setConfirm] = useState(null); // { participant, action }
  // Those waiting for a decision first (oldest first), then the rest.
  const rows = useMemo(() => [...(data?.participants || [])].sort((a, b) => (
    (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || String(a.appliedAt || '').localeCompare(String(b.appliedAt || ''))
  )), [data]);

  const filters = [['', 'All'], ...[...PARTICIPANT_STATUSES, ...(LEGACY_STATUSES.includes(status) ? [status] : [])].map((s) => [s, s.charAt(0).toUpperCase() + s.slice(1)])];

  return (
    <Panel
      title="Applications"
      description="Approving an agent lets them submit properties; it does not reserve a place. Every decision is recorded in the audit log with your optional note. Verification shows how the agent's Harcourts membership was checked."
      right={(
        <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-1">
          {filters.map(([value, name]) => (
            <button key={value || 'all'} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${status === value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
              {name}
            </button>
          ))}
        </div>
      )}
    >
      {error && !data ? <LoadError message={error} onRetry={reload} /> : !data ? <Loading /> : (
        <div className={loading ? 'opacity-60 transition-opacity' : ''}>
          <Table
            minWidth={980}
            rows={rows}
            rowKey={(p) => p.uid}
            empty={status ? `No ${status} applications.` : 'No applications yet.'}
            cols={[
              { key: 'name', label: 'Agent', className: 'whitespace-nowrap', render: (p) => <div><p className="font-medium text-slate-900">{p.name || 'Unnamed agent'}</p><p className="text-xs text-slate-500">{p.email}</p></div> },
              {
                key: 'office', label: 'Declared office', className: 'min-w-[13rem]', render: (p) => (
                  <div>
                    <p className="text-slate-800">{p.declaredOffice?.name || '–'}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                      <CountryChip code={p.country} />
                      {p.declaredOffice?.city}
                      {p.officeId
                        ? <span className="inline-flex items-center gap-0.5 text-emerald-700" title={`Office ${p.officeId}`}><Link2 className="w-3 h-3" aria-hidden="true" />Linked</span>
                        : <span className="inline-flex items-center gap-0.5 text-slate-400"><Link2Off className="w-3 h-3" aria-hidden="true" />Not linked</span>}
                    </p>
                  </div>
                ),
              },
              { key: 'verification', label: 'Verification', className: 'whitespace-nowrap', render: (p) => <Verification method={p.verification?.method} /> },
              {
                key: 'status', label: 'Status', className: 'whitespace-nowrap', render: (p) => (
                  <div>
                    <Pill value={p.status} />
                    {(p.allocations > 0 || p.campaigns > 0) && (
                      <p className="mt-1 text-xs text-slate-500 tabular-nums">
                        {fmtInt(p.allocations)} {p.allocations === 1 ? 'place' : 'places'} · {fmtInt(p.campaigns)} {p.campaigns === 1 ? 'campaign' : 'campaigns'}
                      </p>
                    )}
                  </div>
                ),
              },
              { key: 'dates', label: 'Applied / decided', render: (p) => <div className="text-xs text-slate-600 whitespace-nowrap"><p>{fmtDateTime(p.appliedAt)}</p><p className="text-slate-400">{p.decidedAt ? fmtDateTime(p.decidedAt) : 'Not decided'}</p></div> },
              {
                key: 'actions', label: 'Actions', render: (p) => (
                  <div className="flex flex-wrap gap-1.5 max-w-[11.5rem]">
                    {(ACTIONS_FOR[p.status] || []).map((a) => (
                      <button key={a} type="button" disabled={!!pending} onClick={() => setConfirm({ participant: p, action: a })}
                        className={ACTION_COPY[a].variant === 'danger' ? btn.smallDanger : btn.small}>
                        {ACTION_COPY[a].label}
                      </button>
                    ))}
                    {!(ACTIONS_FOR[p.status] || []).length && <span className="text-xs text-slate-400">No actions</span>}
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      <ConfirmAction
        open={!!confirm}
        title={confirm ? ACTION_COPY[confirm.action].title : ''}
        message={confirm ? <><p><span className="font-medium text-slate-900">{confirm.participant.name}</span> · {confirm.participant.declaredOffice?.name}</p><p className="mt-2">{ACTION_COPY[confirm.action].body}</p></> : null}
        confirmLabel={confirm ? ACTION_COPY[confirm.action].label : ''}
        variant={confirm ? ACTION_COPY[confirm.action].variant : 'primary'}
        withNote
        onClose={() => setConfirm(null)}
        onConfirm={(note) => run(`${confirm.action}-${confirm.participant.uid}`, () => api.decide(confirm.participant.uid, confirm.action, note), ACTION_COPY[confirm.action].done)}
      />
    </Panel>
  );
}
