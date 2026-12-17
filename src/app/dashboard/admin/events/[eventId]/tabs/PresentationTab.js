'use client';

import { useState } from 'react';
import { Check, ClipboardCopy, ExternalLink, KeyRound, Link2, Lock } from 'lucide-react';
import { EVENTS } from '../../../../../utils/events/yourday';
import {
  btn, input, Panel, Pill, Table, Loading, LoadError, ConfirmAction, fmtDateTime, useLoad, useAction,
} from '../../ui';

const MAX_DAYS = 90;

function CopyButton({ text, label = 'Copy link' }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className={btn.secondary} onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } }}>
      {copied ? <><Check className="w-4 h-4" aria-hidden="true" />Copied</> : <><ClipboardCopy className="w-4 h-4" aria-hidden="true" />{label}</>}
    </button>
  );
}

/**
 * Private presentation links: a personal link per recipient (for example a Harcourts leader). Opening it lets that
 * browser see the Your Day page, the leadership dashboard demonstration (invented data only) and nothing else; nobody
 * can register while the event is a private presentation. The link is shown once (only its hash is stored); nothing is
 * emailed. Revoking a link stops it, and any browser that opened it, immediately.
 */
export default function PresentationTab({ api, eventId, summary }) {
  const def = EVENTS[eventId];
  const status = summary?.event?.status || 'draft';
  const isPrivate = status === 'draft' || status === 'preview';
  const links = useLoad(() => api.presentation(), [api]);
  const { pending, run } = useAction(links.reload);
  const [form, setForm] = useState({ label: '', organisation: '', days: '30' });
  const [created, setCreated] = useState(null);
  const [revoking, setRevoking] = useState(null);
  const days = Number(form.days);
  const valid = form.label.trim().length > 0 && Number.isInteger(days) && days >= 1 && days <= MAX_DAYS;

  const create = async (e) => {
    e.preventDefault();
    if (!valid) return;
    await run('create', () => api.presentationAction({ action: 'create', label: form.label.trim(), organisation: form.organisation.trim(), days }), 'Link created: copy it now, it is shown only once.', (out) => {
      if (out?.url) setCreated({ url: out.url, label: form.label.trim() });
      setForm({ label: '', organisation: '', days: '30' });
    });
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className={`rounded-xl border px-4 py-3 flex gap-3 text-sm ${isPrivate ? 'border-slate-200 bg-slate-50 text-slate-700' : 'border-amber-200 bg-amber-50 text-amber-900'}`} data-testid="presentation-mode">
        <Lock className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        {isPrivate ? (
          <p>
            <span className="font-semibold">Private presentation{status === 'draft' ? ' (not yet started)' : ''}.</span>{' '}
            {status === 'draft'
              ? 'The Your Day page is hidden from everyone. Start the private presentation on the Overview tab, then share personal links from here.'
              : `/${def?.slug || 'yourday'} opens only through a personal link below. Registration, activation and leadership invitations stay closed, and no Your Day email is sent.`}
          </p>
        ) : (
          <p><span className="font-semibold">The event is public.</span> Anyone can open /{def?.slug || 'yourday'} now; presentation links are no longer needed.</p>
        )}
      </div>

      <Panel title="Create a personal link" description={`One link per person. It works for up to ${MAX_DAYS} days and is shown only once. Send it yourself: nothing is emailed.`}>
        <form onSubmit={create} className="grid sm:grid-cols-[1fr_1fr_8rem_auto] gap-3 items-end">
          <label className="block">
            <span className="text-xs font-medium text-slate-600">For (name)</span>
            <input value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} maxLength={80} className={`${input} mt-1`} placeholder="e.g. Harcourts leadership" disabled={pending === 'create'} data-testid="presentation-label" />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Organisation (optional)</span>
            <input value={form.organisation} onChange={(e) => setForm((f) => ({ ...f, organisation: e.target.value }))} maxLength={120} className={`${input} mt-1`} placeholder="e.g. Harcourts Australia" disabled={pending === 'create'} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Days (1 to {MAX_DAYS})</span>
            <input type="number" min={1} max={MAX_DAYS} value={form.days} onChange={(e) => setForm((f) => ({ ...f, days: e.target.value }))} className={`${input} mt-1`} disabled={pending === 'create'} />
          </label>
          <button type="submit" disabled={!valid || pending === 'create' || status === 'draft'} className={btn.primary} data-testid="presentation-create">
            <KeyRound className="w-4 h-4" aria-hidden="true" /> Create link
          </button>
        </form>
        {created && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3" data-testid="presentation-created">
            <p className="text-sm font-medium text-emerald-900">Link for {created.label}: copy it now. It will not be shown again.</p>
            <p className="mt-1 font-mono text-xs break-all text-emerald-950 select-all">{created.url}</p>
            <div className="mt-2 flex gap-2">
              <CopyButton text={created.url} />
              <button type="button" className={btn.secondary} onClick={() => setCreated(null)}>Done</button>
            </div>
          </div>
        )}
      </Panel>

      <Panel
        title="Links"
        description="Who each link is for, when it expires and when it was last opened. Revoke a link to stop it immediately."
        right={<a href={`/${def?.slug || 'yourday'}/demo/leadership`} target="_blank" rel="noopener noreferrer" className={btn.small}><ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />Leadership demo</a>}
      >
        {links.error && !links.data ? <LoadError message={links.error} onRetry={links.reload} /> : !links.data ? <Loading /> : (
          <Table
            rowKey={(r) => r.linkId}
            rows={links.data.links || []}
            empty="No presentation links yet."
            minWidth={680}
            cols={[
              { key: 'who', label: 'For', render: (r) => <div><div className="font-medium text-slate-900">{r.label}</div>{r.organisation && <div className="text-xs text-slate-500">{r.organisation}</div>}</div> },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status === 'revoked' ? 'revoked' : r.status === 'expired' ? 'expired' : 'active'} /> },
              { key: 'expires', label: 'Expires', render: (r) => <span className="text-xs text-slate-600">{fmtDateTime(r.expiresAt)}</span> },
              { key: 'opened', label: 'Last opened', render: (r) => <span className="text-xs text-slate-600">{r.lastOpenedAt ? `${fmtDateTime(r.lastOpenedAt)} (${r.openCount}×)` : 'Not yet'}</span> },
              {
                key: 'actions', label: '', render: (r) => (r.status === 'active' ? (
                  <button type="button" className={btn.smallDanger} onClick={() => setRevoking(r)} disabled={!!pending}>Revoke</button>
                ) : null),
              },
            ]}
          />
        )}
        <p className="mt-3 text-xs text-slate-500 flex items-center gap-1.5"><Link2 className="w-3.5 h-3.5" aria-hidden="true" />A link sets a private cookie in the browser that opens it; only that browser gets access.</p>
      </Panel>

      <ConfirmAction
        open={!!revoking}
        title="Revoke this link?"
        message={revoking ? `${revoking.label}'s link stops working immediately, including in any browser that already opened it.` : ''}
        confirmLabel="Revoke link"
        variant="danger"
        onConfirm={() => run(`revoke-${revoking.linkId}`, () => api.presentationAction({ action: 'revoke', linkId: revoking.linkId }), 'Link revoked.')}
        onClose={() => setRevoking(null)}
      />
    </div>
  );
}
