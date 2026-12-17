'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, RefreshCw, Save, CheckCircle2, Circle, AlertTriangle, Copy, Check as CheckIcon, Rocket, Undo2 } from 'lucide-react';
import { formatMoney, YOURDAY } from '../../../../../../utils/events/yourday';
import { btn, input, label, card, fmtDateTime, fmtInt, Pill, Panel, CountryChip, Loading, LoadError, useLoad, useAction, ConfirmAction } from '../../../ui';
import {
  reviewFromSubmission, reviewPayload, checklistFromReview, actionsFor, canRunImport, APPROVABLE, CHECKLIST_ITEMS,
  IMPORT_LABEL, statusLabel, safeLinkUrl, fmtDuration,
} from '../../../submissionReview';
import ReviewForm from './ReviewForm';
import CampaignPreview, { EmailPreview } from './CampaignPreview';

export const ACTION_COPY = {
  'request-info': { label: 'Request information', title: 'Ask the agent for more information?', body: 'The agent sees your message in their Your Day workspace and can reply there (and by email when the “Information requested” notification is on; on staging it is recorded in the outbox only). The property moves to “Needs info”.', confirm: 'Send request', done: 'Information requested.' },
  reserve: { label: 'Reserve sponsorship', title: 'Reserve a sponsored place for this property?', body: 'Holds one of the 100 sponsored places (Australia and New Zealand combined) for this property while the review is finished. If no place is free, the property joins the waitlist instead.', confirm: 'Reserve place', done: 'Place reserved.' },
  release: { label: 'Release place', title: 'Release this property’s place?', body: 'The place goes back to the pool, or to the next property on the waitlist. The property stays open for review.', confirm: 'Release place', variant: 'danger', done: 'Place released.' },
  assign: { label: 'Assign to another agent', title: 'Assign this property to another agent?', body: 'Use this when a colleague is the listing agent. The new agent must be an approved participant in the property’s country; the campaign will be theirs.', confirm: 'Assign', done: 'Property reassigned.' },
  reject: { label: 'Reject', title: 'Reject this property?', body: 'It will not become a sponsored campaign, and any place held for it is released. The agent sees “Not eligible”; your reason is recorded in the audit log.', confirm: 'Reject', variant: 'danger', done: 'Property rejected.' },
  'mark-duplicate': { label: 'Mark duplicate', title: 'Mark as a duplicate?', body: 'Closes this submission in favour of the original, and releases any place held for it. Nothing about the other submission is shown to this agent.', confirm: 'Mark duplicate', variant: 'danger', done: 'Marked as a duplicate.' },
  archive: { label: 'Archive', title: 'Archive this submission?', body: 'Closes it without a campaign and releases any place held for it. You can reopen it later.', confirm: 'Archive', variant: 'danger', done: 'Submission archived.' },
  reopen: { label: 'Reopen', title: 'Reopen this submission?', body: 'It goes back to review. No place is held until you reserve one or approve the property.', confirm: 'Reopen', done: 'Submission reopened.' },
};

// The server's `email.outcome`: 'sent' | 'captured' (staging: recorded, not delivered) | the reason it wasn't sent.
export const EMAIL_OUTCOME = {
  captured: 'Captured on staging: recorded in the outbox, not sent.',
  sent: 'Sent to the agent.',
  'type-off': 'Not sent: the “Campaign ready” notification is switched off (Emails tab).',
  'send-failed': 'Could not be sent: check the audit log before retrying.',
  'in-progress': 'Already being sent (it is sent once per campaign).',
  'max-attempts': 'Not sent: too many failed attempts. Check the audit log.',
  'needs-review': 'Held for review: an earlier attempt’s outcome is uncertain.',
  'outcome-unknown-after-idempotency-window': 'Held for review: an earlier attempt’s outcome is uncertain.',
  unsubscribed: 'Not sent: the agent has unsubscribed from emails.',
  'no-email': 'Not sent: the agent has no email address.',
  'account-disabled': 'Not sent: the agent’s account is disabled.',
  'auth-disabled': 'Not sent: the agent’s account is disabled.',
  'no-auth-account': 'Not sent: the agent has no sign-in account.',
  'no-user-document': 'Not sent: the agent’s profile is missing.',
};
export const emailOutcomeText = (outcome) => EMAIL_OUTCOME[outcome] || `Not sent (${String(outcome || 'unknown').replace(/-/g, ' ')}).`;

const historyLabel = (h) => (h.status ? statusLabel(h.status) : String(h.action || '').replace(/[-_.]/g, ' ').replace(/^./, (c) => c.toUpperCase()));
const seconds = (ms) => (Number.isFinite(ms) ? `${(ms / 1000).toLocaleString('en-AU', { maximumFractionDigits: 1 })} s` : '–');

function LinkRow({ name, href }) {
  const [copied, setCopied] = useState(false);
  const safe = safeLinkUrl(href);
  if (!safe) return null;
  const copy = async () => {
    try { await navigator.clipboard?.writeText(safe); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard unavailable */ }
  };
  return (
    <li className="flex flex-wrap items-center gap-2 py-1.5">
      <span className="w-24 shrink-0 text-xs font-medium text-slate-600">{name}</span>
      <a href={safe} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-xs font-mono text-blue-700 hover:underline">{safe}</a>
      <button type="button" onClick={copy} className={btn.small} aria-label={`Copy ${name.toLowerCase()}`}>
        {copied ? <CheckIcon className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}
      </button>
    </li>
  );
}

function CampaignLinks({ campaign, email, created }) {
  const links = campaign?.links || {};
  return (
    <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4" role={created ? 'status' : undefined} data-testid="campaign-links">
      <p className="flex items-center gap-2 text-sm font-semibold text-emerald-900"><CheckCircle2 className="w-4 h-4" aria-hidden="true" />{created ? 'Campaign created and live' : 'Campaign live'}</p>
      <p className="mt-0.5 text-[11px] font-mono text-emerald-800">{campaign?.propertyId}</p>
      <ul className="mt-2 divide-y divide-emerald-100">
        <LinkRow name="Buyer page" href={links.buyer || campaign?.buyerUrl} />
        <LinkRow name="Email link" href={links.email} />
        <LinkRow name="SMS link" href={links.sms} />
      </ul>
      {email && (
        <p className="mt-2 text-xs text-emerald-900">
          <span className="font-semibold">Campaign-ready email:</span> {emailOutcomeText(email.outcome)}
        </p>
      )}
    </section>
  );
}

function Checklist({ checklist, blockers, unsaved }) {
  return (
    <Panel title="Approval checklist" description={unsaved ? 'Showing your unsaved changes. Save to have the server recheck.' : 'As checked by the server when the review was last saved.'}>
      <ul className="space-y-1.5" aria-label="Checklist">
        {CHECKLIST_ITEMS.map(([k, name]) => {
          const ok = !!checklist?.[k];
          return (
            <li key={k} className="flex items-start gap-2 text-sm">
              {ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" /> : <Circle className="w-4 h-4 mt-0.5 shrink-0 text-slate-300" aria-hidden="true" />}
              <span className={ok ? 'text-slate-800' : 'text-slate-500'}>{name}<span className="sr-only">{ok ? ': done' : ': not done'}</span></span>
            </li>
          );
        })}
      </ul>
      {blockers?.length > 0 && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3" data-testid="blockers">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900"><AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />Before this can be approved</p>
          <ul className="mt-1.5 list-disc pl-5 space-y-0.5 text-xs text-amber-900">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
        </div>
      )}
    </Panel>
  );
}

function Detail({ name, children }) {
  return (
    <div className="flex gap-3 py-1 text-xs">
      <dt className="w-24 shrink-0 text-slate-500">{name}</dt>
      <dd className="min-w-0 flex-1 text-slate-800 break-words">{children}</dd>
    </div>
  );
}

function SourcePanel({ sub, pending, onImport }) {
  const imp = sub.import || {};
  const link = safeLinkUrl(sub.url);
  const x = sub.extracted;
  const importLabel = imp.status === 'failed' ? 'Retry import' : imp.status === 'done' ? 'Re-run import' : imp.status === 'manual' ? 'Try import again' : imp.status === 'running' ? 'Import running…' : 'Run import';
  return (
    <Panel
      title="Original listing"
      right={canRunImport(sub) || imp.status === 'running' ? (
        <button type="button" onClick={onImport} disabled={!!pending || !canRunImport(sub)} className={btn.small}>
          <RefreshCw className={`w-3.5 h-3.5 ${pending === 'import' ? 'animate-spin' : ''}`} aria-hidden="true" />{pending === 'import' ? 'Importing…' : importLabel}
        </button>
      ) : null}
    >
      {link ? (
        <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline">
          <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" /><span className="truncate">{sub.host || link}</span><span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : <p className="text-sm text-slate-500">{sub.url || 'No link'}</p>}
      <p className="mt-1 text-[11px] text-slate-500 break-all">{sub.url}</p>
      {!sub.authorisedSource && <p className="mt-2 text-xs text-amber-800">Automatic import is not authorised for this website: details are entered by hand from the listing.</p>}

      <dl className="mt-3 border-t border-slate-100 pt-2">
        <Detail name="Import"><Pill value={imp.status}>{IMPORT_LABEL[imp.status] || imp.status || '–'}</Pill></Detail>
        <Detail name="Attempts">{fmtInt(imp.attempts ?? 0)}</Detail>
        <Detail name="Duration">{seconds(imp.durationMs)}</Detail>
        <Detail name="Adapter">{imp.adapter || '–'}</Detail>
        {imp.fetchedAt && <Detail name="Fetched">{fmtDateTime(imp.fetchedAt)}</Detail>}
        {sub.sourceListingId && <Detail name="Listing ID"><span className="font-mono">{sub.sourceListingId}</span></Detail>}
        {imp.error && <Detail name="Error"><span className="text-red-700">{imp.error}</span></Detail>}
        {imp.missing?.length > 0 && (
          <Detail name="Missing">
            <span className="flex flex-wrap gap-1">{imp.missing.map((m) => <span key={m} className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800 ring-1 ring-inset ring-amber-200">{m}</span>)}</span>
          </Detail>
        )}
        {imp.warnings?.length > 0 && <Detail name="Warnings"><ul className="list-disc pl-4 space-y-0.5 text-amber-800">{imp.warnings.map((w) => <li key={w}>{w}</li>)}</ul></Detail>}
        {x?.agents?.length > 0 && <Detail name="Listed by">{x.agents.map((a) => a.name).filter(Boolean).join(', ')}{x.office?.name ? ` · ${x.office.name}` : ''}</Detail>}
        {x?.inspections?.length > 0 && <Detail name="Inspections">{x.inspections.map((i) => i.display).filter(Boolean).join('; ')}</Detail>}
      </dl>
    </Panel>
  );
}

function AgentPanel({ sub }) {
  const a = sub.agent || {};
  return (
    <Panel title="Agent">
      <p className="text-sm font-medium text-slate-900">{a.name || 'Unknown agent'}</p>
      <p className="text-xs text-slate-500 break-all">{a.email}</p>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600"><CountryChip code={a.country} />{a.office}</p>
      {sub.submittedBy && sub.submittedBy.role !== 'agent' && <p className="mt-2 text-xs text-slate-600">Added by Premarket on the agent’s behalf.</p>}
      {sub.note && <div className="mt-3 rounded-lg bg-slate-50 p-3"><p className={label}>Note</p><p className="mt-1 text-sm text-slate-800 whitespace-pre-wrap break-words">{sub.note}</p></div>}
      {sub.infoRequest && (
        <div className="mt-3 rounded-lg bg-amber-50 p-3">
          <p className={label}>Information requested · {fmtDateTime(sub.infoRequest.at)}</p>
          <p className="mt-1 text-sm text-slate-800 whitespace-pre-wrap break-words">{sub.infoRequest.message}</p>
          {sub.reply
            ? <><p className={`${label} mt-3`}>Agent’s reply · {fmtDateTime(sub.reply.at)}</p><p className="mt-1 text-sm text-slate-800 whitespace-pre-wrap break-words">{sub.reply.message}</p></>
            : <p className="mt-2 text-xs text-amber-800">No reply yet.</p>}
        </div>
      )}
    </Panel>
  );
}

/**
 * One submission: the original listing and its import on the left, the editable review on the right, the buyer-page
 * and email previews, and every action. Approve stays disabled until the SERVER says `canApprove` for the saved review.
 */
export default function SubmissionReview({ api, sid, onBack, onChanged }) {
  // When this screen opened: sent with approve (as an ISO time) so the server can record how long the review took.
  const startedAt = useRef(Date.now());
  const { data, error, reload } = useLoad(() => api.submission(sid), [api, sid]);
  const [sub, setSub] = useState(null);
  const [form, setForm] = useState(null);
  const [result, setResult] = useState(null); // approve outcome { campaign, email }
  const [dialog, setDialog] = useState(null);
  const [field, setField] = useState('');
  const baseline = useMemo(() => (sub ? reviewFromSubmission(sub) : null), [sub]);
  const dirty = !!(form && baseline && JSON.stringify(form) !== JSON.stringify(baseline));
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const fromServer = useCallback((next, { keepEdits = true } = {}) => {
    setSub(next);
    if (!keepEdits || !dirtyRef.current) setForm(reviewFromSubmission(next));
  }, []);
  useEffect(() => { if (data?.submission) fromServer(data.submission); }, [data, fromServer]);

  const done = useCallback(async () => { await onChanged?.(); }, [onChanged]);
  const { pending, run } = useAction(done);
  const act = (body, message, { keepEdits = true } = {}) => run(body.action, () => api.submissionAction(sid, body), message, (out) => {
    if (out?.submission) fromServer(out.submission, { keepEdits });
    if (body.action === 'approve' && out && !out.fixture) {
      if (out.campaign) setResult({ campaign: out.campaign, email: out.email || null });
      else if (out.waitlisted) setResult({ waitlisted: true });
    }
  });
  // Reserve and approve can end on the waitlist instead (no place free): say so rather than "done".
  const outcomeMessage = (message) => (out) => (out?.waitlisted ? 'No sponsored place is free: the property is now waitlisted.' : message);

  // Assign needs the approved participants (loaded when the dialog opens).
  const [agents, setAgents] = useState(null);
  useEffect(() => {
    if (dialog !== 'assign' || agents) return;
    api.participants('approved').then((d) => setAgents(d?.participants || [])).catch(() => setAgents([]));
  }, [dialog, agents, api]);

  if (error && !sub) return <div className="space-y-4"><BackButton onBack={onBack} /><LoadError message={error} onRetry={reload} /></div>;
  if (!sub || !form) return <div className="space-y-4"><BackButton onBack={onBack} /><Loading /></div>;

  const closed = ['rejected', 'duplicate', 'withdrawn', 'archived'].includes(sub.status);
  const readOnly = sub.status === 'ready' || closed;
  const local = checklistFromReview(reviewPayload(form, sub), { agentCountry: sub.agent?.country || null, agentEligible: sub.checklist?.agentEligible !== false });
  const approvable = APPROVABLE.includes(sub.status);
  const canApprove = approvable && !dirty && !!sub.canApprove && !pending;
  const actions = actionsFor(sub);
  const address = form && (sub.review?.address?.formatted || sub.address);
  const held = sub.allocation?.status === 'reserved';
  const fieldRequired = { 'request-info': 'message', assign: 'uid', reject: 'reason', 'mark-duplicate': 'of' }[dialog];
  const openDialog = (a) => {
    setField(a === 'mark-duplicate' ? (sub.possibleDuplicates?.find((d) => d.kind === 'submission')?.id || sub.duplicateOf || '') : '');
    setDialog(a);
  };

  return (
    <div className="space-y-5" data-testid="submission-review">
      <BackButton onBack={onBack} />

      <header className={`${card} p-4 sm:p-5 flex flex-wrap items-start justify-between gap-3`}>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 break-words">{address || 'Address not set yet'}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Pill value={sub.status}>{statusLabel(sub.status)}</Pill>
            <span>Agent sees: “{sub.agentStatus?.label}”</span>
            <span>· Submitted {fmtDateTime(sub.submittedAt)}</span>
            {sub.allocation && <span>· Place: <Pill value={sub.allocation.status} />{held && sub.allocation.expiresAt ? ` until ${fmtDateTime(sub.allocation.expiresAt)}` : ''}</span>}
            {Number.isFinite(sub.reviewDurationMs) && <span>· Reviewed in {fmtDuration(sub.reviewDurationMs)}</span>}
          </p>
        </div>
        <span className="text-[11px] font-mono text-slate-400">{sub.id}</span>
      </header>

      {result?.waitlisted && (
        <section role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" data-testid="approve-waitlisted">
          <p className="font-semibold">No campaign was created: every released place is in use.</p>
          <p className="mt-1 text-xs">The property is waitlisted and gets the next place that frees up (or raise “Available now” in Settings). Nothing was billed and no email was sent.</p>
        </section>
      )}
      {(result?.campaign || sub.campaign) && <CampaignLinks campaign={result?.campaign || sub.campaign} email={result?.email} created={!!result?.campaign} />}

      {(sub.duplicateOf || sub.possibleDuplicates?.length > 0) && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="w-4 h-4" aria-hidden="true" />{sub.duplicateOf ? `Duplicate of ${sub.duplicateOf}` : 'Possible duplicate'}</p>
          <ul className="mt-1 list-disc pl-5 text-xs space-y-0.5">{(sub.possibleDuplicates || []).map((d) => <li key={`${d.kind}-${d.id}`}><span className="font-mono">{d.id}</span> ({d.kind}): {d.reason}</li>)}</ul>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start">
        <div className="space-y-5 min-w-0">
          <SourcePanel sub={sub} pending={pending} onImport={() => act({ action: 'import' }, 'Import finished: check the result.')} />
          <AgentPanel sub={sub} />
          <Checklist checklist={dirty ? local.checklist : sub.checklist} blockers={dirty ? local.blockers : sub.blockers} unsaved={dirty} />
          <Panel title="Buyer page preview" description="Updates as you edit.">
            <CampaignPreview form={form} />
          </Panel>
          <EmailPreview api={api} sid={sid} />
          {sub.history?.length > 0 && (
            <Panel title="History">
              <ol className="space-y-1.5">
                {[...sub.history].reverse().map((h, i) => (
                  <li key={`${h.at}-${i}`} className="text-xs text-slate-600 break-words"><span className="text-slate-400 tabular-nums">{fmtDateTime(h.at)}</span> · <span className="font-medium text-slate-800">{historyLabel(h)}</span>{h.by ? ` · ${h.by}` : ''}{h.note ? <span className="block pl-3 text-slate-500">{h.note}</span> : null}</li>
                ))}
              </ol>
            </Panel>
          )}
        </div>

        <div className="space-y-5 min-w-0">
          <Panel title="Review" description={readOnly ? (sub.status === 'ready' ? 'This property is a live campaign: its review is locked.' : 'Closed. Reopen it to edit.') : 'Prefilled from the import. Everything here is what the campaign will show.'}>
            <ReviewForm form={form} setForm={setForm} extracted={sub.extracted} readOnly={readOnly} />
          </Panel>

          {!readOnly && (
            <section className={`${card} p-4 sm:p-5 lg:sticky lg:bottom-4 shadow-sm`}>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => act({ action: 'save', review: reviewPayload(form, sub) }, 'Review saved.', { keepEdits: false })} disabled={!dirty || !!pending} className={btn.secondary}>
                  <Save className="w-4 h-4" aria-hidden="true" />{pending === 'save' ? 'Saving…' : 'Save'}
                </button>
                <button type="button" onClick={() => setForm(baseline)} disabled={!dirty || !!pending} className={btn.secondary}><Undo2 className="w-4 h-4" aria-hidden="true" />Discard</button>
                <button type="button" onClick={() => setDialog('approve')} disabled={!canApprove} className={`${btn.primary} sm:ml-auto`} aria-describedby="approve-hint">
                  <Rocket className="w-4 h-4" aria-hidden="true" />Approve &amp; publish
                </button>
              </div>
              <p id="approve-hint" className="mt-2 text-xs text-slate-500">
                {!approvable ? 'Approval is not available in this status.'
                  : dirty ? 'Save your changes first: the server rechecks the review when you save.'
                    : !sub.canApprove ? `Not ready: ${sub.blockers?.length ? `${sub.blockers.length} ${sub.blockers.length === 1 ? 'item' : 'items'} to resolve` : 'the server has not confirmed this review'}.`
                      : held ? 'Ready: the place reserved for this property will be used.' : 'Ready: a free place will be used (or the property joins the waitlist if none is free).'}
              </p>
            </section>
          )}

          {actions.length > 0 && (
            <Panel title="Other actions" description="Each one is recorded in the audit log.">
              <div className="flex flex-wrap gap-2">
                {actions.map((a) => (
                  <button key={a} type="button" disabled={!!pending} onClick={() => openDialog(a)} className={ACTION_COPY[a].variant === 'danger' ? btn.smallDanger : btn.small}>{ACTION_COPY[a].label}</button>
                ))}
              </div>
            </Panel>
          )}
        </div>
      </div>

      <ConfirmAction
        open={dialog === 'approve'}
        title="Approve and publish this campaign?"
        confirmLabel="Approve & publish"
        onClose={() => setDialog(null)}
        onConfirm={() => act({ action: 'approve', reviewStartedAt: new Date(startedAt.current).toISOString() }, outcomeMessage('Campaign created.'))}
        message={(
          <div data-testid="approve-confirm">
            <p><span className="font-medium text-slate-900">{address}</span> for <span className="font-medium text-slate-900">{sub.agent?.name}</span>. Approving:</p>
            <ul className="mt-2 list-disc pl-5 space-y-1">
              <li>creates the live campaign, visible to buyers straight away in the Your Day branding;</li>
              <li>redeems one sponsored place ({held ? 'the place reserved for this property' : 'a free place now; if none is free, the property joins the waitlist and no campaign is created'});</li>
              <li>creates the billing record, excluded from billing: {formatMoney(YOURDAY.sponsorship.valueAmount, 'AUD')} value, {formatMoney(0, 'AUD')} payable;</li>
              <li>sends the campaign-ready email to the agent (staging: recorded in the outbox only, never sent).</li>
            </ul>
          </div>
        )}
      />

      {dialog && dialog !== 'approve' && ACTION_COPY[dialog] && (
        <ConfirmAction
          open
          title={ACTION_COPY[dialog].title}
          message={<p>{ACTION_COPY[dialog].body}</p>}
          confirmLabel={ACTION_COPY[dialog].confirm}
          variant={ACTION_COPY[dialog].variant || 'primary'}
          confirmDisabled={!!fieldRequired && !field.trim()}
          onClose={() => setDialog(null)}
          onConfirm={() => act({ action: dialog, ...(fieldRequired ? { [fieldRequired]: field.trim() } : {}) }, outcomeMessage(ACTION_COPY[dialog].done))}
        >
          {dialog === 'request-info' && (
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Message to the agent</span>
              <textarea value={field} onChange={(e) => setField(e.target.value)} rows={4} maxLength={1000} className={`${input} mt-1 resize-none`} placeholder="For example: please send your written price estimate and confirm the auction venue." />
            </label>
          )}
          {dialog === 'reject' && (
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Reason (recorded in the audit log)</span>
              <textarea value={field} onChange={(e) => setField(e.target.value)} rows={3} maxLength={500} className={`${input} mt-1 resize-none`} />
            </label>
          )}
          {dialog === 'assign' && (
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Approved agent</span>
              <select value={field} onChange={(e) => setField(e.target.value)} className={`${input} mt-1`} disabled={!agents}>
                <option value="">{agents ? 'Choose an agent…' : 'Loading agents…'}</option>
                {(agents || []).filter((p) => p.uid !== sub.uid).map((p) => <option key={p.uid} value={p.uid}>{p.name} · {p.declaredOffice?.name} ({p.country})</option>)}
              </select>
            </label>
          )}
          {dialog === 'mark-duplicate' && (
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Original submission ID</span>
              <input value={field} onChange={(e) => setField(e.target.value)} className={`${input} mt-1 font-mono`} placeholder="sub_…" />
            </label>
          )}
        </ConfirmAction>
      )}
    </div>
  );
}

function BackButton({ onBack }) {
  return (
    <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
      <ArrowLeft className="w-4 h-4" aria-hidden="true" />All submissions
    </button>
  );
}
