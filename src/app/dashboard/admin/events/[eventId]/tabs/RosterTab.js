'use client';

import { useCallback, useMemo, useState } from 'react';
import { Check, ClipboardCopy, ExternalLink, FileUp, Users } from 'lucide-react';
import { parseRoster, SAMPLE_ROSTER_CSV, MAX_ROSTER_ROWS } from '../../../../../utils/events/roster';
import { btn, input, label, fmtInt, fmtDateTime, Pill, Panel, Table, CountryChip, Loading, LoadError, useLoad, ConfirmAction } from '../../ui';

const OUTCOME = {
  'new-account': ['New account prepared', 'bg-violet-50 text-violet-700'],
  'existing-agent': ['Existing Premarket agent', 'bg-emerald-50 text-emerald-700'],
  'already-participating': ['Already taking part', 'bg-slate-100 text-slate-600'],
  error: ['Needs attention', 'bg-red-50 text-red-700'],
};
const PREVIEW_OUTCOME = { 'new-account': 'Will prepare a new account', 'existing-agent': 'Existing agent: no new account', 'already-participating': 'Already taking part: unchanged', error: 'Needs attention' };

function Outcome({ value, preview }) {
  const [text, cls] = OUTCOME[value] || [value, 'bg-slate-100 text-slate-600'];
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ring-1 ring-inset ring-black/5 ${cls}`}>{preview ? PREVIEW_OUTCOME[value] || text : text}</span>;
}

function CopyLink({ url }) {
  const [copied, setCopied] = useState(false);
  if (!url) return <span className="text-xs text-slate-400">–</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <button type="button" className={btn.small} onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } }}>
        {copied ? <><Check className="w-3.5 h-3.5" aria-hidden="true" />Copied</> : <><ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />Copy activation link</>}
      </button>
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900" title="Open in a new tab (use a private window to act as the agent)">
        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />Open
      </a>
    </span>
  );
}

const errorsText = (errors) => Object.values(errors || {}).join(' ');

/**
 * Roster import: Premarket prepares Your Day agents from an authorised Harcourts roster (name, email, office, country,
 * entitlement). New emails get a prepared account (no password until the agent sets one); existing Premarket agents
 * keep their account exactly as it is. Nobody gets a place until they activate.
 */
export default function RosterTab({ api, onChanged }) {
  const [text, setText] = useState('');
  const [check, setCheck] = useState(null); // server preview
  const [result, setResult] = useState(null); // server import result
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [reissued, setReissued] = useState({}); // uid -> url
  const invited = useLoad(() => api.participants('invited'), [api]);

  const parsed = useMemo(() => (text.trim() ? parseRoster(text) : null), [text]);
  const validRows = useMemo(() => (parsed?.rows || []).filter((r) => !Object.keys(r.errors).length), [parsed]);
  const rowsForServer = useMemo(() => validRows.map((r) => ({ ...r.value, line: r.line })), [validRows]);

  const onFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => { setText(String(reader.result || '')); setCheck(null); setResult(null); };
    reader.readAsText(f);
  };

  const run = useCallback(async (action) => {
    setBusy(action); setError(null);
    try {
      const r = await api.roster({ action, rows: rowsForServer });
      if (action === 'preview') setCheck(r); else { setResult(r); setCheck(null); await Promise.all([invited.reload(), onChanged?.()]); }
    } catch (e) {
      setError(e?.message || 'Something went wrong.');
    } finally {
      setBusy(null);
    }
  }, [api, rowsForServer, invited, onChanged]);

  const reissue = useCallback(async (uid) => {
    setBusy(`reissue-${uid}`); setError(null);
    try {
      const r = await api.roster({ action: 'reissue', uid });
      setReissued((m) => ({ ...m, [uid]: r.activationUrl }));
    } catch (e) {
      setError(e?.message || 'Something went wrong.');
    } finally {
      setBusy(null);
    }
  }, [api]);

  const shown = result || check;
  return (
    <div className="space-y-6">
      <Panel
        title="Prepare agents from a Harcourts roster"
        description="Premarket sets up each agent’s name, email, office, country, eligibility and sponsored campaign entitlement, so agents only set a password, add a photo and accept the terms. Existing Premarket agents keep their account and password; nobody is given a second account. A place is reserved when the agent activates, never at import."
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <label className={`${btn.small} cursor-pointer`}>
              <FileUp className="w-3.5 h-3.5" aria-hidden="true" />Choose a CSV file
              <input type="file" accept=".csv,text/csv,text/plain" onChange={onFile} className="sr-only" />
            </label>
            <button type="button" className={btn.small} onClick={() => { setText(SAMPLE_ROSTER_CSV); setCheck(null); setResult(null); }}>
              <Users className="w-3.5 h-3.5" aria-hidden="true" />Use the synthetic sample roster
            </button>
            <span className="text-xs text-slate-500">Columns: First name, Last name, Email, Office, Office city, Country (AU/NZ), Mobile, Entitlement (1–5, optional). Up to {fmtInt(MAX_ROSTER_ROWS)} agents.</span>
          </div>
          <div>
            <label htmlFor="roster-csv" className={label}>Roster (CSV)</label>
            <textarea id="roster-csv" rows={6} value={text} onChange={(e) => { setText(e.target.value); setCheck(null); setResult(null); }} className={`${input} mt-1.5 font-mono text-xs`} placeholder="First name,Last name,Email,Office,Office city,Country,Mobile,Entitlement" spellCheck={false} />
          </div>
          {parsed?.fileError && <p role="alert" className="text-sm font-medium text-red-700">{parsed.fileError}</p>}
          {parsed && !parsed.fileError && (
            <p className="text-sm text-slate-600" data-testid="roster-parse-summary">
              {fmtInt(parsed.rows.length)} {parsed.rows.length === 1 ? 'agent' : 'agents'} read · {fmtInt(validRows.length)} ready · {fmtInt(parsed.rows.length - validRows.length)} with problems
            </p>
          )}
          {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn.secondary} disabled={!validRows.length || !!busy} onClick={() => run('preview')}>{busy === 'preview' ? 'Checking…' : 'Check against Premarket'}</button>
            <button type="button" className={btn.primary} disabled={!validRows.length || !!busy || !check} onClick={() => setConfirm(true)} data-testid="roster-import">{busy === 'import' ? 'Importing…' : `Import ${fmtInt(validRows.length)} ${validRows.length === 1 ? 'agent' : 'agents'}`}</button>
            {!check && validRows.length > 0 && <span className="self-center text-xs text-slate-500">Check first: it shows exactly what the import will do, and changes nothing.</span>}
          </div>
        </div>
      </Panel>

      {parsed && !parsed.fileError && parsed.rows.some((r) => Object.keys(r.errors).length) && (
        <Panel title="Rows with problems" description="These rows are left out. Fix them in the file and paste it again.">
          <Table minWidth={640} rows={parsed.rows.filter((r) => Object.keys(r.errors).length)} rowKey={(r) => r.line} cols={[
            { key: 'line', label: 'Line', render: (r) => <span className="tabular-nums text-slate-500">{r.line}</span> },
            { key: 'agent', label: 'Agent', render: (r) => <div><p className="font-medium text-slate-900">{`${r.value.firstName} ${r.value.lastName}`.trim() || '–'}</p><p className="text-xs text-slate-500">{r.value.email || '–'}</p></div> },
            { key: 'problem', label: 'Problem', render: (r) => <span className="text-sm text-red-700">{errorsText(r.errors)}</span> },
          ]} />
        </Panel>
      )}

      {shown && (
        <Panel
          title={result ? 'Import complete' : 'Check result (nothing changed yet)'}
          description={result
            ? `${fmtInt(result.summary.newAccounts)} new accounts prepared, ${fmtInt(result.summary.existingAgents)} existing agents invited, ${fmtInt(result.summary.alreadyParticipating)} already taking part, ${fmtInt(result.summary.errors)} needing attention. Each activation link is shown once here and never stored. Invitation emails go out only if “Activation invitation” is switched on in Emails (on staging they are recorded, never sent).`
            : `${fmtInt(shown.summary.newAccounts)} new accounts, ${fmtInt(shown.summary.existingAgents)} existing agents, ${fmtInt(shown.summary.alreadyParticipating)} already taking part, ${fmtInt(shown.summary.errors)} needing attention.`}
        >
          <div data-testid={result ? 'roster-result' : 'roster-check'}>
            <Table minWidth={900} rows={shown.results} rowKey={(r) => `${r.line}-${r.email}`} cols={[
              { key: 'agent', label: 'Agent', className: 'whitespace-nowrap', render: (r) => <div><p className="font-medium text-slate-900">{r.name || '–'}</p><p className="text-xs text-slate-500">{r.email}</p></div> },
              { key: 'office', label: 'Office', render: (r) => <div className="flex items-center gap-1.5 text-sm text-slate-700">{r.country && <CountryChip code={r.country} />}{r.office || '–'}</div> },
              { key: 'outcome', label: 'Outcome', render: (r) => <div><Outcome value={r.outcome} preview={!result} />{r.errors && <p className="mt-1 text-xs text-red-700">{errorsText(r.errors)}</p>}{r.status && r.outcome === 'already-participating' && <p className="mt-1 text-xs text-slate-500">Status: {r.status}</p>}</div> },
              { key: 'link', label: 'Activation', render: (r) => (result ? <CopyLink url={r.activationUrl} /> : <span className="text-xs text-slate-400">After import</span>) },
            ]} />
          </div>
        </Panel>
      )}

      <Panel title="Invited, not yet activated" description="Prepared agents who haven’t accepted the terms yet. A new link replaces the previous one.">
        {invited.error && !invited.data ? <LoadError message={invited.error} onRetry={invited.reload} /> : !invited.data ? <Loading /> : (
          <Table minWidth={820} rows={invited.data.participants || []} rowKey={(p) => p.uid} empty="Nobody is waiting to activate." cols={[
            { key: 'agent', label: 'Agent', className: 'whitespace-nowrap', render: (p) => <div><p className="font-medium text-slate-900">{p.name || 'Unnamed agent'}</p><p className="text-xs text-slate-500">{p.email}</p></div> },
            { key: 'office', label: 'Office', render: (p) => <div className="flex items-center gap-1.5 text-sm text-slate-700"><CountryChip code={p.country} />{p.declaredOffice?.name || '–'}</div> },
            { key: 'status', label: 'Status', render: (p) => <Pill value={p.status} /> },
            { key: 'invited', label: 'Prepared', render: (p) => <span className="text-xs text-slate-600 whitespace-nowrap">{fmtDateTime(p.appliedAt)}</span> },
            { key: 'link', label: 'Activation link', render: (p) => (reissued[p.uid]
              ? <CopyLink url={reissued[p.uid]} />
              : <button type="button" className={btn.small} disabled={!!busy} onClick={() => reissue(p.uid)}>{busy === `reissue-${p.uid}` ? 'Creating…' : 'New activation link'}</button>) },
          ]} />
        )}
      </Panel>

      <ConfirmAction
        open={confirm}
        title={`Import ${fmtInt(validRows.length)} ${validRows.length === 1 ? 'agent' : 'agents'}?`}
        message={<p>New emails get a prepared Premarket agent account (no password until the agent sets one). Existing agents’ accounts are not changed. Everyone is recorded as invited; places are reserved only when they activate.</p>}
        confirmLabel="Import"
        onClose={() => setConfirm(false)}
        onConfirm={() => { setConfirm(false); return run('import'); }}
      />
    </div>
  );
}
