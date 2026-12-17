'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { btn, input, fmtDateTime, fmtInt, Pill, Panel, Table, CountryChip, Loading, LoadError, useLoad, useAction } from '../../ui';
import { SUBMISSION_STATUSES, statusLabel, filterRows, IMPORT_LABEL, fmtDuration } from '../../submissionReview';
import SubmissionReview from './submission/SubmissionReview';

const COUNTRIES = [['', 'All countries'], ['AU', 'Australia'], ['NZ', 'New Zealand']];
const isListingUrl = (v) => {
  try {
    const u = new URL(String(v || '').trim());
    return (u.protocol === 'https:' || u.protocol === 'http:') && /\./.test(u.hostname);
  } catch {
    return false;
  }
};

/** "Add a property for an agent": Premarket submits a listing link on an approved agent's behalf. */
function AddForAgent({ api, onCreated, onCancel }) {
  const agents = useLoad(() => api.participants('approved'), [api]);
  const [uid, setUid] = useState('');
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const { pending, run } = useAction(null);
  const errors = { uid: uid ? null : 'Choose the agent.', url: isListingUrl(url) ? null : 'Paste the full link to the listing (https://…).' };
  const submit = async (e) => {
    e.preventDefault();
    setTouched(true);
    if (errors.uid || errors.url) return;
    let created = null;
    const ok = await run('create', () => api.createSubmission({ uid, url: url.trim(), ...(note.trim() ? { note: note.trim() } : {}) }), 'Property added for the agent.', (out) => { created = out; });
    if (ok) onCreated(created?.submission || null);
  };
  return (
    <form onSubmit={submit} className="rounded-xl border border-orange-200 bg-orange-50/40 p-4 sm:p-5 space-y-3" aria-label="Add a property for an agent" noValidate>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Add a property for an agent</h3>
          <p className="mt-0.5 text-xs text-slate-500">The agent sees it in their Your Day workspace. No place is reserved until the property is confirmed eligible.</p>
        </div>
        <button type="button" onClick={onCancel} className="p-1 rounded-md text-slate-500 hover:bg-white" aria-label="Close"><X className="w-4 h-4" aria-hidden="true" /></button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="min-w-0">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Agent</span>
            <select value={uid} onChange={(e) => setUid(e.target.value)} className={`${input} mt-1`} disabled={!agents.data} aria-invalid={touched && !!errors.uid}>
              <option value="">{agents.data ? 'Choose an approved agent…' : agents.error ? 'Could not load agents' : 'Loading agents…'}</option>
              {(agents.data?.participants || []).map((p) => <option key={p.uid} value={p.uid}>{p.name} · {p.declaredOffice?.name} ({p.country})</option>)}
            </select>
          </label>
          {touched && errors.uid && <span className="mt-1 block text-[11px] text-red-600" role="alert">{errors.uid}</span>}
        </div>
        <div className="min-w-0">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Listing link</span>
            <input type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} className={`${input} mt-1`} placeholder="https://…" aria-invalid={touched && !!errors.url} />
          </label>
          {touched && errors.url && <span className="mt-1 block text-[11px] text-red-600" role="alert">{errors.url}</span>}
        </div>
      </div>
      <label className="block">
        <span className="text-xs font-medium text-slate-700">Note (optional, visible to Premarket only)</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className={`${input} mt-1 resize-none`} placeholder="For example: agent emailed the link on 16 Feb" />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={!!pending} className={btn.primary}><Plus className="w-4 h-4" aria-hidden="true" />{pending ? 'Adding…' : 'Add property'}</button>
        <button type="button" onClick={onCancel} className={btn.secondary}>Cancel</button>
      </div>
    </form>
  );
}

/**
 * Property submissions: the queue Premarket works through (Luke / Phil), newest first, with counts per status. Clicking
 * a row opens the review screen. `initialSubmission` opens one directly (?tab=submissions&submission=…).
 */
export default function SubmissionsTab({ api, onChanged, initialSubmission = '' }) {
  const [status, setStatus] = useState('');
  const [country, setCountry] = useState('');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(initialSubmission || null);
  const { data, error, loading, reload } = useLoad(() => api.submissions({ status, country }), [api, status, country]);
  const refresh = useCallback(async () => { await Promise.all([reload(), onChanged?.()]); }, [reload, onChanged]);
  const rows = useMemo(() => filterRows(data?.submissions || [], search), [data, search]);
  const counts = data?.counts || {};
  const total = Object.values(counts).reduce((t, n) => t + (Number(n) || 0), 0);
  const m = data?.measures;

  // Keep the address bar in step, so a review can be shared with a colleague (same console, same permissions).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (open) url.searchParams.set('submission', open); else url.searchParams.delete('submission');
    window.history.replaceState(null, '', url);
  }, [open]);

  if (open) {
    return <SubmissionReview key={open} api={api} sid={open} onBack={() => { setOpen(null); reload(); }} onChanged={refresh} />;
  }

  const filters = [['', 'All', total], ...SUBMISSION_STATUSES.map((s) => [s, statusLabel(s), counts[s] || 0])];

  return (
    <div className="space-y-5">
      {adding && <AddForAgent api={api} onCancel={() => setAdding(false)} onCreated={(s) => { setAdding(false); refresh(); if (s?.id) setOpen(s.id); }} />}

      <Panel
        title="Property submissions"
        description="Every property agents have submitted (or Premarket added for them), newest first. Open one to check the imported details and approve it into a sponsored campaign."
        right={!adding && <button type="button" onClick={() => setAdding(true)} className={btn.primary}><Plus className="w-4 h-4" aria-hidden="true" />Add a property for an agent</button>}
      >
        <div className="space-y-3">
          <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-1">
            {filters.map(([value, name, n]) => (
              <button key={value || 'all'} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${status === value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
                {name}{' '}<span className={`tabular-nums ${status === value ? 'text-white/70' : 'text-slate-400'}`}><span className="sr-only">(</span>{fmtInt(n)}<span className="sr-only">)</span></span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-0 flex-1 basis-56">
              <span className="sr-only">Search by agent, address or website</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search agent, address or website" className={`${input} pl-9`} />
            </label>
            <label className="shrink-0">
              <span className="sr-only">Country</span>
              <select value={country} onChange={(e) => setCountry(e.target.value)} className={input}>
                {COUNTRIES.map(([v, n]) => <option key={v || 'all'} value={v}>{n}</option>)}
              </select>
            </label>
          </div>
          {m && (
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500" data-testid="queue-measures">
              <span>Median review: <span className="font-medium text-slate-800">{fmtDuration(m.medianReviewMs)}</span> ({fmtInt(m.reviewsTimed)} timed; target 1–2 min)</span>
              <span>Imported automatically: <span className="font-medium text-slate-800">{fmtInt(m.importsAutomatic)} of {fmtInt(m.importsFinished)}</span></span>
              <span>Median import: <span className="font-medium text-slate-800">{fmtDuration(m.medianImportMs)}</span></span>
            </p>
          )}
        </div>

        <div className="mt-4">
          {error && !data ? <LoadError message={error} onRetry={reload} /> : !data ? <Loading /> : (
            <div className={loading ? 'opacity-60 transition-opacity' : ''}>
              <Table
                minWidth={900}
                rows={rows}
                rowKey={(s) => s.id}
                onRowClick={(s) => setOpen(s.id)}
                empty={search ? 'No submissions match your search.' : status ? `No ${statusLabel(status).toLowerCase()} submissions.` : 'No properties submitted yet.'}
                cols={[
                  {
                    key: 'property', label: 'Property', className: 'min-w-[16rem]', render: (s) => (
                      <div>
                        <p className="font-medium text-slate-900">{s.address || <span className="text-slate-500 font-normal">Address not imported yet</span>}</p>
                        <p className="mt-0.5 text-xs text-slate-500 break-all">{s.host}</p>
                        {(s.duplicateOf || s.possibleDuplicates > 0) && <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-amber-800"><AlertTriangle className="w-3 h-3" aria-hidden="true" />{s.duplicateOf ? 'Duplicate' : 'Possible duplicate'}</p>}
                      </div>
                    ),
                  },
                  {
                    key: 'agent', label: 'Agent', render: (s) => (
                      <div>
                        <p className="text-slate-800">{s.agent?.name || 'Unknown agent'}</p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">{s.country && <CountryChip code={s.country} />}{s.agent?.office}</p>
                      </div>
                    ),
                  },
                  {
                    key: 'status', label: 'Status', className: 'whitespace-nowrap', render: (s) => (
                      <div className="space-y-1">
                        <Pill value={s.status}>{statusLabel(s.status)}</Pill>
                        <p className="text-[11px] text-slate-500">
                          Import: {IMPORT_LABEL[s.importStatus] || '–'}
                          {s.reservedUntil ? ` · Place held until ${fmtDateTime(s.reservedUntil)}` : ''}
                          {s.waitlistedAt ? ` · Waiting since ${fmtDateTime(s.waitlistedAt)}` : ''}
                        </p>
                      </div>
                    ),
                  },
                  {
                    key: 'ready', label: 'Review', className: 'whitespace-nowrap', render: (s) => (
                      s.status === 'ready' ? <span className="text-xs text-emerald-700">Campaign live</span>
                        : ['rejected', 'duplicate', 'withdrawn', 'archived'].includes(s.status) ? <span className="text-xs text-slate-400">Closed</span>
                          : s.canApprove ? <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />Ready to approve</span>
                            : <span className="inline-flex items-center gap-1 text-xs text-amber-800"><AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />{s.missing > 0 ? `${fmtInt(s.missing)} not imported` : 'Checks to finish'}</span>
                    ),
                  },
                  {
                    key: 'submitted', label: 'Submitted', render: (s) => (
                      <div className="text-xs text-slate-600 whitespace-nowrap">
                        <p>{fmtDateTime(s.submittedAt)}</p>
                        {s.status === 'needs_info' && <p className="text-amber-700">{s.agentStatus?.label || 'Information requested'}</p>}
                      </div>
                    ),
                  },
                  {
                    key: 'open', label: <span className="sr-only">Open</span>, render: (s) => (
                      <button type="button" onClick={() => setOpen(s.id)} className={btn.small} aria-label={`Review ${s.address || s.host || s.id}`}>Review</button>
                    ),
                  },
                ]}
              />
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
