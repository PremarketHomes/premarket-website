'use client';

import { useEffect, useState } from 'react';
import { Mail, Loader2, Send, Eye, FileText, RefreshCw, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { authFetch } from '../../../../utils/authFetch';

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const money = (v) => (v ? `$${Math.round(v).toLocaleString('en-AU')}` : '—');
const newRequestId = () => ((typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `t${Date.now()}${Math.random().toString(36).slice(2, 10)}`);
const STATUS_STYLE = {
  sent: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
  'needs-review': 'bg-red-100 text-red-700',
  sending: 'bg-amber-100 text-amber-700',
  skipped: 'bg-slate-100 text-slate-500',
};

/**
 * Super-admin controls for the one-off "Here's your Premarket report for …" email to HPH's top selling agents
 * (services/agentReengagement.js). Prepare a batch from live data, review every agent's email and PDF, send test
 * copies to the approved inbox, then (only after approval) send to each agent with a typed confirmation.
 * Nothing is ever sent automatically.
 */
export default function AgentReengagementPanel() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);
  const [removed, setRemoved] = useState({});
  const [confirmText, setConfirmText] = useState('');
  const [results, setResults] = useState(null);
  const batch = data?.batch || null;
  const sendsByUid = new Map((data?.sends || []).filter((s) => s.batchId === batch?.batchId || s.campaignKey === batch?.campaignKey).map((s) => [s.recipientUid, s]));

  async function load(batchId) {
    const res = await authFetch(`/api/admin/agent-reengagement${batchId ? `?batchId=${encodeURIComponent(batchId)}` : ''}`);
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not load' }); return; }
    setData(out);
  }
  useEffect(() => { load(); }, []);

  async function prepare() {
    if (!confirm('Prepare a fresh list from live data? This reads Premarket data and saves the list for review. Nothing is sent.')) return;
    setBusy('prepare'); setMessage(null); setConfirmText('');
    const res = await authFetch('/api/admin/agent-reengagement', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ removed }) });
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not prepare the list' }); return; }
    setMessage({ tone: 'ok', text: `Prepared ${out.batch.selected.length} agents from live data. Nothing has been sent.` });
    load(out.batch.batchId);
  }

  async function preview(uid, format) {
    setBusy(`${format}-${uid}`); setMessage(null);
    const win = window.open('', '_blank');
    const res = await authFetch(`/api/admin/agent-reengagement/preview?batchId=${encodeURIComponent(batch.batchId)}&uid=${encodeURIComponent(uid)}${format === 'pdf' ? '&format=pdf' : ''}`);
    setBusy(null);
    if (!res.ok) { if (win) win.close(); const out = await res.json().catch(() => ({})); setMessage({ tone: 'error', text: out.error || 'Could not build the preview' }); return; }
    const blob = format === 'pdf' ? await res.blob() : new Blob([(await res.json()).html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    if (win) win.location.href = url; else window.open(url, '_blank');
  }

  async function sendTest(row) {
    if (!confirm(`Send ONE test copy of ${row.agent}'s email to the approved inbox only? It is labelled TEST and its attached report has registered buyers' names and contact details anonymised. Nothing goes to ${row.agent}.`)) return;
    setBusy(`test-${row.uid}`); setMessage(null);
    const res = await authFetch('/api/admin/agent-reengagement/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ batchId: batch.batchId, uid: row.uid, requestId: newRequestId() }) });
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not send the test email' }); return; }
    setMessage({ tone: out.accepted ? 'ok' : 'error', text: out.accepted ? `Test copy of ${row.agent}'s email accepted for ${out.recipient}.` : `Test email not accepted${out.error ? `: ${out.error}` : ''}.` });
    load(batch.batchId);
  }

  async function sendLive(row) {
    if (confirmText !== data.confirmPhrase) { setMessage({ tone: 'error', text: `Type ${data.confirmPhrase} in the box first.` }); return; }
    if (!confirm(`Send the LIVE email to ${row.agent} (${row.email}) now? This cannot be undone.`)) return;
    setBusy(`send-${row.uid}`); setMessage(null);
    const res = await authFetch('/api/admin/agent-reengagement/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ batchId: batch.batchId, uid: row.uid, confirm: confirmText, listHash: batch.listHash }) });
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not send' }); return; }
    setMessage({ tone: out.sent ? 'ok' : 'error', text: out.sent ? `Sent to ${row.agent}.` : `Not sent to ${row.agent}: ${out.reason}.` });
    load(batch.batchId);
  }

  async function loadResults(refreshDelivery) {
    setBusy('results'); setMessage(null);
    const res = await authFetch('/api/admin/agent-reengagement/results', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ batchId: batch.batchId, refreshDelivery }) });
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not load the results' }); return; }
    setResults(out);
  }

  const btn = 'flex items-center gap-1 px-2 py-1 border border-slate-300 text-slate-700 rounded-md text-xs font-medium hover:bg-slate-50 disabled:opacity-50';

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6">
      <h3 className="text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2"><Mail className="w-4 h-4 text-orange-500" /> Top agent report email (one-off)</h3>
      <p className="text-xs text-slate-400 mb-4">
        “Here’s your Premarket report for [address]”: one email to each of HPH’s top 10 selling agents (by genuine buyer price opinions since launch),
        with their strongest active campaign’s report attached. Never sent automatically. Test copies go only to the approved inbox. Only super-admins can see this.
      </p>

      {!data ? (
        <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={prepare} disabled={!!busy}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-600 text-white rounded-lg text-sm font-medium hover:bg-orange-700 disabled:opacity-50">
              {busy === 'prepare' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} {batch ? 'Prepare a fresh list' : 'Prepare the list'}
            </button>
            {batch && <span className="text-xs text-slate-500">List prepared {when(batch.preparedAt)} · {batch.selected.length} agents · campaign {batch.campaignKey}</span>}
          </div>
          {Object.keys(removed).length > 0 && (
            <p className="text-xs text-amber-700">Will be left out of the next list: {Object.values(removed).join(', ')}.{' '}
              <button className="underline" onClick={() => setRemoved({})}>Clear</button></p>
          )}

          {batch && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-slate-500 border-b border-slate-200">
                    <th className="py-1.5 pr-2">#</th><th className="pr-2">Agent</th><th className="pr-2">Campaign</th>
                    <th className="pr-2 text-right">Views</th><th className="pr-2 text-right">Opinions</th><th className="pr-2 text-right">Registered</th><th className="pr-2 text-right">Median</th>
                    <th className="pr-2">Status</th><th />
                  </tr></thead>
                  <tbody>
                    {batch.selected.map((row) => {
                      const s = sendsByUid.get(row.uid);
                      const f = row.campaign.figures;
                      return (
                        <tr key={row.uid} className="border-b border-slate-100 align-top">
                          <td className="py-2 pr-2 text-slate-400">{row.rank}</td>
                          <td className="pr-2"><div className="font-medium text-slate-700">{row.agent}</div><div className="text-slate-400 font-mono">{row.email}</div></td>
                          <td className="pr-2 text-slate-600">{row.campaign.shortAddress}<div className="text-slate-400">{row.campaign.status === 'hidden' ? 'Private' : 'Live'}</div></td>
                          <td className="pr-2 text-right">{f.views}</td>
                          <td className="pr-2 text-right">{f.priceOpinions}</td>
                          <td className="pr-2 text-right">{f.registered}</td>
                          <td className="pr-2 text-right">{f.medianOpinion ? money(f.medianOpinion) : <span className="text-slate-400" title={f.medianWithheld || ''}>not shown</span>}</td>
                          <td className="pr-2">{s ? <span className={`px-1.5 py-0.5 rounded ${STATUS_STYLE[s.status] || 'bg-slate-100 text-slate-500'}`}>{s.status}{s.reason ? ` (${s.reason})` : ''}</span> : <span className="text-slate-400">not sent</span>}</td>
                          <td className="py-1.5">
                            <div className="flex flex-wrap gap-1 justify-end">
                              <button className={btn} disabled={!!busy} onClick={() => preview(row.uid, 'html')}>{busy === `html-${row.uid}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Eye className="w-3 h-3" />} Email</button>
                              <button className={btn} disabled={!!busy} onClick={() => preview(row.uid, 'pdf')}>{busy === `pdf-${row.uid}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileText className="w-3 h-3" />} PDF</button>
                              <button className={btn} disabled={!!busy} onClick={() => sendTest(row)}>{busy === `test-${row.uid}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />} Test</button>
                              {!s && <button className={btn} disabled={!!busy} title="Leave out of the next prepared list" onClick={() => setRemoved((r) => ({ ...r, [row.uid]: row.agent }))}><X className="w-3 h-3" /></button>}
                              {!s && <button className="flex items-center gap-1 px-2 py-1 bg-red-600 text-white rounded-md text-xs font-medium hover:bg-red-700 disabled:opacity-40" disabled={!!busy || confirmText !== data.confirmPhrase} onClick={() => sendLive(row)}>
                                {busy === `send-${row.uid}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />} Send live</button>}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {batch.excluded?.length > 0 && (
                <details className="text-xs text-slate-600">
                  <summary className="cursor-pointer text-slate-500">Left out ({batch.excluded.length})</summary>
                  <ul className="mt-1 space-y-0.5">{batch.excluded.map((e) => <li key={`${e.rank}-${e.agent}`}>#{e.rank} {e.agent} ({e.agentPriceOpinions} opinions): {e.reasonText}</li>)}</ul>
                </details>
              )}
              {batch.reserve?.length > 0 && <p className="text-xs text-slate-500">Next in line if someone is removed: {batch.reserve.map((r) => `#${r.rank} ${r.agent} (${r.address})`).join(', ')}.</p>}
              {batch.lastTest && <p className="text-xs text-slate-500">Last test {when(batch.lastTest.at)}: {batch.lastTest.agent}’s email to {batch.lastTest.recipient}, {batch.lastTest.accepted ? 'accepted' : `failed${batch.lastTest.error ? ` (${batch.lastTest.error})` : ''}`}</p>}

              <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2">
                <p className="text-xs text-red-800 flex items-start gap-1.5"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  Live sending goes to the agents themselves, one at a time, and each agent can only ever receive this email once. Type <strong className="font-mono">{data.confirmPhrase}</strong> to enable the Send live buttons.</p>
                <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder={data.confirmPhrase}
                  className="w-full max-w-xs px-3 py-1.5 border border-red-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-red-500/20" />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button className={btn} disabled={!!busy} onClick={() => loadResults(false)}>{busy === 'results' ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />} Results</button>
                  <button className={btn} disabled={!!busy} onClick={() => loadResults(true)}><RefreshCw className="w-3 h-3" /> Results + delivery check</button>
                </div>
                {results && (
                  <div className="text-xs text-slate-600 space-y-1">
                    <p>Sent {results.summary.sent}/{results.summary.recipients} · delivered {results.summary.delivered} · bounced {results.summary.bounced} · clicked {results.summary.agentsClicked} ·
                      {' '}launched again within 7 days: {results.summary.agentsLaunchedWithin7Days} · within 14 days: {results.summary.agentsLaunchedWithin14Days} · additional campaigns: {results.summary.additionalCampaignsSinceSent}</p>
                    <ul className="space-y-0.5">{results.rows.map((r) => <li key={r.id}>#{r.rank} {r.agent}: {r.status}{r.delivery?.lastEvent ? ` (${r.delivery.lastEvent})` : ''}{r.status === 'sent' ? ` · ${r.clickCount} click${r.clickCount === 1 ? '' : 's'} · ${r.launchedSince || 0} new campaign${r.launchedSince === 1 ? '' : 's'} (baseline ${r.baselineCampaignCount})` : ''}</li>)}</ul>
                  </div>
                )}
              </div>
            </>
          )}

          {message && (
            <p className={`text-xs flex items-center gap-1.5 ${message.tone === 'ok' ? 'text-emerald-700' : 'text-red-600'}`}>
              {message.tone === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />} {message.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
