'use client';

import { useCallback, useState } from 'react';
import { Send } from 'lucide-react';
import { btn, input, fmtDate, Pill, Panel, Table, CountryChip, Loading, LoadError, useLoad, useAction, ConfirmAction, COUNTRY_NAME } from '../../ui';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Countries({ list }) {
  return <span className="inline-flex flex-wrap gap-1">{(list || []).map((c) => <CountryChip key={c} code={c} />)}</span>;
}

export default function LeadershipAccessTab({ api, eventId }) {
  const { data, error, loading, reload } = useLoad(() => api.leadership(), [api]);
  const done = useCallback(() => reload(), [reload]);
  const { pending, run } = useAction(done);
  const [email, setEmail] = useState('');
  const [countries, setCountries] = useState({ AU: true, NZ: false });
  const [revoking, setRevoking] = useState(null);
  const chosen = Object.keys(countries).filter((c) => countries[c]);
  const valid = EMAIL.test(email.trim()) && chosen.length > 0;

  const invite = async (e) => {
    e.preventDefault();
    if (!valid) return;
    const ok = await run('invite', () => api.leadershipAction({ action: 'invite', email: email.trim().toLowerCase(), countries: chosen }), `Invitation recorded for ${email.trim().toLowerCase()}.`);
    if (ok) { setEmail(''); setCountries({ AU: true, NZ: false }); }
  };

  const grants = data?.grants || [];
  const invitations = data?.invitations || [];

  return (
    <div className="grid xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-6 items-start">
      <div className="space-y-6 min-w-0">
        <Panel title="Leadership access" description={`Who can see the Your Day leadership report (/dashboard/yourday/leadership), and for which countries. Access is checked on the server on every request.`}>
          {error && !data ? <LoadError message={error} onRetry={reload} /> : !data ? <Loading /> : (
            <div className={loading ? 'opacity-60 transition-opacity' : ''}>
              <Table
                minWidth={640}
                rows={grants}
                rowKey={(g) => g.uid}
                empty="Nobody has leadership access yet."
                cols={[
                  { key: 'name', label: 'Leader', className: 'whitespace-nowrap', render: (g) => <div><p className="font-medium text-slate-900">{g.name || 'Unnamed'}</p><p className="text-xs text-slate-500">{g.email}</p></div> },
                  { key: 'countries', label: 'Countries', render: (g) => <Countries list={g.countries} /> },
                  { key: 'named', label: 'Leaderboard', render: (g) => <span className="text-xs text-slate-600" title="Whether this leader sees the “Leading Your Day Agents” leaderboard (on by default, for their countries only)">{g.namedAgentReporting ? 'Shown' : 'Switched off'}</span> },
                  { key: 'grantedAt', label: 'Granted', render: (g) => <span className="text-xs text-slate-600 whitespace-nowrap">{fmtDate(g.grantedAt)}</span> },
                  { key: 'status', label: 'Status', render: (g) => <Pill value={g.status} /> },
                  { key: 'actions', label: '', render: (g) => (g.status === 'revoked' ? null : <button type="button" disabled={!!pending} onClick={() => setRevoking(g)} className={btn.smallDanger}>Revoke</button>) },
                ]}
              />
            </div>
          )}
        </Panel>

        <Panel title="Invitations">
          {!data ? <Loading /> : (
            <Table
              minWidth={600}
              rows={invitations}
              rowKey={(i) => i.id || `${i.email}-${i.invitedAt || i.createdAt || ''}`}
              empty="No outstanding invitations."
              cols={[
                { key: 'email', label: 'Email', render: (i) => <span className="text-slate-900">{i.email}</span> },
                { key: 'countries', label: 'Countries', render: (i) => <Countries list={i.countries} /> },
                { key: 'invitedAt', label: 'Invited', render: (i) => <span className="text-xs text-slate-600 whitespace-nowrap">{fmtDate(i.invitedAt || i.createdAt)}</span> },
                { key: 'expiresAt', label: 'Expires', render: (i) => <span className="text-xs text-slate-600 whitespace-nowrap">{fmtDate(i.expiresAt)}</span> },
                { key: 'status', label: 'Status', render: (i) => <Pill value={i.status} /> },
              ]}
            />
          )}
        </Panel>
      </div>

      <Panel title="Invite a leader" description="They receive an invitation to sign in and see the report for the countries you choose. On staging the email is recorded in the outbox, never sent.">
        <form onSubmit={invite} className="space-y-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" placeholder="name@example.com" className={`${input} mt-1`} disabled={pending === 'invite'} />
          </label>
          <fieldset>
            <legend className="text-xs font-medium text-slate-600">Countries</legend>
            <div className="mt-1.5 flex gap-4">
              {['AU', 'NZ'].map((c) => (
                <label key={c} className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={countries[c]} onChange={(e) => setCountries((s) => ({ ...s, [c]: e.target.checked }))} className="accent-orange-500 w-4 h-4" disabled={pending === 'invite'} />
                  {COUNTRY_NAME[c]}
                </label>
              ))}
            </div>
            {chosen.length === 0 && <p className="mt-1 text-xs text-red-600">Choose at least one country.</p>}
          </fieldset>
          <button type="submit" disabled={!valid || !!pending} className={`${btn.primary} w-full`}><Send className="w-4 h-4" aria-hidden="true" />{pending === 'invite' ? 'Inviting…' : 'Send invitation'}</button>
        </form>
      </Panel>

      <ConfirmAction
        open={!!revoking}
        title="Revoke leadership access?"
        message={revoking && <><p><span className="font-medium text-slate-900">{revoking.name || revoking.email}</span> will lose access to the {eventId} leadership report on their next request.</p><p className="mt-2 text-xs text-slate-500">Countries: {(revoking.countries || []).map((c) => COUNTRY_NAME[c] || c).join(', ')}. Their Premarket account is not changed.</p></>}
        confirmLabel="Revoke access"
        variant="danger"
        onClose={() => setRevoking(null)}
        onConfirm={() => run(`revoke-${revoking.uid}`, () => api.leadershipAction({ action: 'revoke', uid: revoking.uid, countries: revoking.countries || [] }), 'Leadership access revoked.')}
      />
    </div>
  );
}
