'use client';

import { useEffect, useState } from 'react';
import { Trophy, Loader2, Send, Eye, Power, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { authFetch } from '../../../../utils/authFetch';

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const newRequestId = () => ((typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `t${Date.now()}${Math.random().toString(36).slice(2, 10)}`);
const STATUS_STYLE = {
  sent: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
  'needs-review': 'bg-red-100 text-red-700',
  sending: 'bg-amber-100 text-amber-700',
  skipped: 'bg-slate-100 text-slate-500',
};

/**
 * Super-admin controls for the automatic campaign milestone emails (services/campaignMilestones.js): on / off, a
 * preview or test copy of either email for any active campaign (test copies go only to the approved inbox), and the
 * recent milestone records for checking what was sent, skipped and why.
 */
export default function CampaignMilestonesPanel() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);
  const [campaignId, setCampaignId] = useState('');
  const [milestone, setMilestone] = useState('3');
  const config = data?.config;

  async function load() {
    const res = await authFetch('/api/admin/campaign-milestones');
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not load' }); return; }
    setData(out);
    setCampaignId((c) => c || out.campaigns?.[0]?.id || '');
  }
  useEffect(() => { load(); }, []);

  async function toggle() {
    const turnOn = !config?.enabled;
    const question = turnOn
      ? 'Turn ON campaign milestone emails for every eligible selling agent? From now on, each campaign that reaches 3 or 10 genuine buyer price opinions emails its selling agent once. Milestones campaigns have already reached are never emailed.'
      : 'Turn OFF campaign milestone emails? Nothing more will be sent until they are turned on again.';
    if (!confirm(question)) return;
    setBusy('toggle'); setMessage(null);
    const res = await authFetch('/api/admin/campaign-milestones', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: turnOn }) });
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not update' }); return; }
    setMessage({ tone: 'ok', text: turnOn ? 'Milestone emails are ON from now.' : 'Milestone emails are OFF.' });
    load();
  }

  async function preview() {
    setBusy('preview'); setMessage(null);
    const win = window.open('', '_blank');
    const res = await authFetch(`/api/admin/campaign-milestones/preview?campaignId=${encodeURIComponent(campaignId)}&milestone=${milestone}`);
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { if (win) win.close(); setMessage({ tone: 'error', text: out.error || 'Could not build the preview' }); return; }
    const url = URL.createObjectURL(new Blob([out.html], { type: 'text/html' }));
    if (win) win.location.href = url; else window.open(url, '_blank');
    if (out.recipientNote) setMessage({ tone: 'warn', text: `This campaign would not be emailed: ${out.recipientNote}.` });
  }

  async function sendTest() {
    const label = data?.campaigns?.find((c) => c.id === campaignId)?.address || 'this campaign';
    if (!confirm(`Send one TEST copy of the ${milestone}-opinion email for ${label} to the approved inbox? Nothing goes to the agent.`)) return;
    setBusy('test'); setMessage(null);
    const res = await authFetch('/api/admin/campaign-milestones/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignId, milestone: Number(milestone), requestId: newRequestId() }) });
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok || !out.accepted) { setMessage({ tone: 'error', text: out.error || 'The test email was not accepted' }); return; }
    setMessage({ tone: 'ok', text: `Test copy sent to ${out.recipient}.` });
    load();
  }

  const btn = 'flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 disabled:opacity-50';
  const run = config?.lastRun;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6">
      <h3 className="text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2"><Trophy className="w-4 h-4 text-orange-500" /> Campaign milestone emails</h3>
      <p className="text-xs text-slate-400 mb-4">
        One email to a campaign’s selling agent when it reaches 3 genuine buyer price opinions, and one at 10, linking to their report. Platform-wide,
        once per campaign, checked every 15 minutes. Test copies go only to the approved inbox. Only super-admins can see this.
      </p>

      {!data ? (
        <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${config.enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
              {config.enabled ? `ON since ${when(config.enabledFrom)}` : 'OFF'}
            </span>
            <button onClick={toggle} disabled={!!busy}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium disabled:opacity-50 ${config.enabled ? 'border border-slate-300 text-slate-700 hover:bg-slate-50' : 'bg-orange-600 text-white hover:bg-orange-700'}`}>
              {busy === 'toggle' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Power className="w-3.5 h-3.5" />} {config.enabled ? 'Turn off' : 'Turn on'}
            </button>
            {run && <span className="text-xs text-slate-500">Last check {when(run.finishedAt || run.startedAt)}: {run.sent} sent, {run.skipped} skipped{run.failed ? `, ${run.failed} failed` : ''}{run.errors ? `, ${run.errors} errors` : ''}</span>}
            <span className="text-xs text-slate-500">{data.totals.sent} sent in total{data.totals.failed ? ` · ${data.totals.failed} need attention` : ''}</span>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-slate-500">Campaign
              <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className="block mt-1 border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-700 max-w-xs">
                {data.campaigns.map((c) => <option key={c.id} value={c.id}>{c.address}</option>)}
              </select>
            </label>
            <label className="text-xs text-slate-500">Milestone
              <select value={milestone} onChange={(e) => setMilestone(e.target.value)} className="block mt-1 border border-slate-300 rounded-lg px-2 py-1.5 text-sm text-slate-700">
                <option value="3">3 opinions</option><option value="10">10 opinions</option>
              </select>
            </label>
            <button onClick={preview} disabled={!!busy || !campaignId} className={btn}>{busy === 'preview' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />} Preview</button>
            <button onClick={sendTest} disabled={!!busy || !campaignId} className={btn}>{busy === 'test' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Send test to me</button>
          </div>
          {config.lastTest && <p className="text-xs text-slate-500">Last test: {when(config.lastTest.at)} · {config.lastTest.milestone} opinions · {config.lastTest.address} · {config.lastTest.accepted ? 'accepted' : `not accepted${config.lastTest.error ? ` (${config.lastTest.error})` : ''}`}</p>}

          {message && (
            <p className={`text-xs flex items-center gap-1.5 ${message.tone === 'error' ? 'text-red-600' : message.tone === 'warn' ? 'text-amber-700' : 'text-emerald-700'}`}>
              {message.tone === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />} {message.text}
            </p>
          )}

          {data.records.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-1.5 pr-2">When</th><th className="pr-2">Campaign</th><th className="pr-2">Milestone</th><th className="pr-2">To</th><th className="pr-2">Status</th>
                </tr></thead>
                <tbody>
                  {data.records.map((r) => (
                    <tr key={r.id} className="border-b border-slate-100 align-top">
                      <td className="py-1.5 pr-2 text-slate-500 whitespace-nowrap">{when(r.sentAt || r.createdAt)}</td>
                      <td className="pr-2 text-slate-600">{r.address || r.propertyId}</td>
                      <td className="pr-2">{r.milestone}</td>
                      <td className="pr-2 text-slate-500 font-mono">{r.recipient || '—'}</td>
                      <td className="pr-2"><span className={`px-1.5 py-0.5 rounded ${STATUS_STYLE[r.status] || 'bg-slate-100 text-slate-500'}`}>{r.status}</span>
                        {r.reason && <span className="ml-1 text-slate-400">{r.reason}</span>}
                        {r.lastError && r.status !== 'sent' && <div className="text-red-500">{r.lastError}</div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
