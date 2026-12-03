'use client';

import { useEffect, useState } from 'react';
import { Trophy, Save, Loader2, Send, Eye, CheckCircle2, AlertTriangle, Copy } from 'lucide-react';
import { authFetch } from '../../../../utils/authFetch';

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const STATUS_STYLE = {
  sent: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
  'needs-review': 'bg-red-100 text-red-700',
  sending: 'bg-amber-100 text-amber-700',
  skipped: 'bg-slate-100 text-slate-500',
};
const editionDate = (dateKey) => new Date(`${dateKey}T12:00:00+10:00`).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'long', year: 'numeric' });
const COPY_MODES = {
  original: { label: 'Original edition', help: 'The exact email that was delivered, resent unchanged.' },
  updated: {
    label: 'Updated design',
    help: 'The same edition (its reporting cutoff, figures and case studies, in its order) in the latest design, with serious buyers counted up to that cutoff only. Nothing from later weeks is added.',
  },
};
const newRequestId = () => ((typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `t${Date.now()}${Math.random().toString(36).slice(2, 10)}`);

/**
 * Super-admin controls for the weekly "THE POWER OF PREMARKET | HPH Weekly Update" email: on/off, the single approved
 * recipient, a live preview, a test send, recent deliveries and copies of delivered editions. Everything comes from the super-admin-only
 * /api/admin/hph-weekly-report routes.
 */
export default function HphWeeklyReportPanel() {
  const [data, setData] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);
  const [copyDate, setCopyDate] = useState('');
  const [copyMode, setCopyMode] = useState('updated');
  const [copyMessage, setCopyMessage] = useState(null);
  const sentEditions = (data?.deliveries || []).filter((d) => d.status === 'sent');
  const copyEdition = sentEditions.find((d) => d.dateKey === copyDate) || sentEditions[0] || null;

  async function load() {
    const res = await authFetch('/api/admin/hph-weekly-report');
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not load settings' }); return; }
    setData(out);
    setEnabled(out.enabled === true);
  }
  useEffect(() => { load(); }, []);

  async function save() {
    setBusy('save'); setMessage(null);
    const body = { enabled };
    if (recipient.trim()) body.recipient = recipient.trim();
    const res = await authFetch('/api/admin/hph-weekly-report', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not save' }); return; }
    setRecipient('');
    setMessage({ tone: 'ok', text: out.enabled ? 'Saved. The report is ON and will send every Thursday at 8:00am Brisbane time.' : 'Saved. The weekly report is OFF.' });
    load();
  }

  async function preview() {
    setBusy('preview'); setMessage(null);
    const win = window.open('', '_blank');
    const res = await authFetch('/api/admin/hph-weekly-report/preview');
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { if (win) win.close(); setMessage({ tone: 'error', text: out.error || 'Could not build the preview' }); return; }
    const url = URL.createObjectURL(new Blob([out.html], { type: 'text/html' }));
    if (win) win.location.href = url; else window.open(url, '_blank');
    const flags = (out.flags || []).map((f) => f.message);
    setMessage({ tone: flags.length ? 'error' : 'ok', text: `Preview of “${out.subject}” opened in a new tab (live figures, nothing sent).${flags.length ? ` Check: ${flags.join(' ')}` : ''}` });
  }

  async function sendTest() {
    if (!confirm('Send ONE test copy of the next edition (subject starts with [TEST]) to the approved recipient? It is built from live data right now, so after a Thursday delivery it previews the following week and never repeats case studies already sent. The weekly delivery is not affected.')) return;
    setBusy('test'); setMessage(null);
    const requestId = newRequestId();
    const res = await authFetch('/api/admin/hph-weekly-report/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId }) });
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not send the test email' }); return; }
    setMessage({ tone: out.accepted ? 'ok' : 'error', text: out.accepted ? `Test email accepted for ${out.recipient}. Check the inbox (and spam).` : `Test email not accepted${out.error ? `: ${out.error}` : ''}.` });
    load();
  }

  // Copies of delivered editions: preview (reads only) and send (one copy, approved recipient only, after confirmation).
  async function previewCopy() {
    if (!copyEdition) return;
    setBusy('copy-preview'); setCopyMessage(null);
    const win = window.open('', '_blank');
    const res = await authFetch(`/api/admin/hph-weekly-report/copy?dateKey=${encodeURIComponent(copyEdition.dateKey)}&mode=${encodeURIComponent(copyMode)}`);
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { if (win) win.close(); setCopyMessage({ tone: 'error', text: out.error || 'Could not build the copy' }); return; }
    const url = URL.createObjectURL(new Blob([out.html], { type: 'text/html' }));
    if (win) win.location.href = url; else window.open(url, '_blank');
    setCopyMessage({ tone: 'ok', text: `Preview of “${out.subject}” (${COPY_MODES[copyMode].label.toLowerCase()}) opened in a new tab. Nothing was sent.` });
  }

  async function sendCopy() {
    if (!copyEdition) return;
    const m = COPY_MODES[copyMode];
    if (!confirm(`Send ONE copy of the ${editionDate(copyEdition.dateKey)} edition to ${data.recipient}?\n\n${m.label}: ${m.help}\n\nThe subject has no [TEST] prefix, so it is ready to forward. The edition's delivery record, the weekly schedule and the case-study history are not changed, and the copy is logged separately.`)) return;
    setBusy('copy-send'); setCopyMessage(null);
    const res = await authFetch('/api/admin/hph-weekly-report/copy', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: newRequestId(), dateKey: copyEdition.dateKey, mode: copyMode, confirmed: true }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) { setCopyMessage({ tone: 'error', text: out.error || 'Could not send the copy' }); return; }
    setCopyMessage({ tone: out.accepted ? 'ok' : 'error', text: out.accepted ? `Copy (${m.label.toLowerCase()}) accepted for ${out.recipient}: “${out.subject}”. Check the inbox.` : `Copy not accepted${out.error ? `: ${out.error}` : ''}.` });
    load();
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6">
      <h3 className="text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2"><Trophy className="w-4 h-4 text-orange-500" /> Weekly HPH report</h3>
      <p className="text-xs text-slate-400 mb-4">
        “THE POWER OF PREMARKET | HPH Weekly Update”: live figures, the Top 6 leaderboard and this week’s two strongest campaigns, emailed every
        Thursday at 8:00am Brisbane time to ONE approved address only. It is never sent to agents or other HPH staff. Only super-admins can see or change this.
      </p>

      {!data ? (
        <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
      ) : (
        <div className="space-y-4">
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="w-4 h-4 accent-orange-500" />
            Send the weekly report automatically
            {data.enabled && data.enabledFrom && <span className="text-xs text-slate-400">(on since {when(data.enabledFrom)})</span>}
          </label>
          <div>
            <label htmlFor="hph-weekly-recipient" className="block text-xs font-medium text-slate-600 mb-1">
              Recipient {data.recipient ? <span className="font-normal text-slate-400">(saved: {data.recipient}{data.recipientApproved ? ', approved' : ', NOT approved'})</span> : <span className="font-normal text-slate-400">(none saved)</span>}
            </label>
            <input id="hph-weekly-recipient" type="email" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder={data.recipient ? 'Leave blank to keep the saved address' : 'The approved address'}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-500/20" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={save} disabled={!!busy}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-600 text-white rounded-lg text-sm font-medium hover:bg-orange-700 disabled:opacity-50">
              {busy === 'save' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save
            </button>
            <button onClick={preview} disabled={!!busy}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 disabled:opacity-50">
              {busy === 'preview' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />} Preview this week
            </button>
            <button onClick={sendTest} disabled={!!busy || !data.recipientApproved}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 disabled:opacity-50">
              {busy === 'test' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Send test email
            </button>
          </div>
          <p className="text-xs text-slate-500">Next delivery: {data.enabled ? when(data.nextDeliveryAt) : 'none (switched off)'}</p>
          {data.lastTest && (
            <p className="text-xs text-slate-500">Last test {when(data.lastTest.at)}: {data.lastTest.recipient} {data.lastTest.accepted ? 'accepted' : `failed${data.lastTest.error ? ` (${data.lastTest.error})` : ''}`}</p>
          )}
          {message && <p className={`text-xs ${message.tone === 'error' ? 'text-red-600' : 'text-emerald-700'}`}>{message.text}</p>}

          <div className="border-t border-slate-100 pt-4">
            <div className="flex items-center gap-2 text-xs text-slate-500 mb-2">
              {(data.deliveries || []).some((d) => d.status === 'failed' || d.status === 'needs-review')
                ? <><AlertTriangle className="w-3.5 h-3.5 text-red-500" /><span className="text-red-600 font-medium">A delivery needs attention</span></>
                : <><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /><span>No delivery problems</span></>}
              {data.lastRun && <span className="ml-auto">Last run: {when(data.lastRun.at)} ({data.lastRun.outcome}{data.lastRun.reason ? `, ${data.lastRun.reason}` : ''})</span>}
            </div>
            {(data.deliveries || []).length > 0 && (
              <ul className="divide-y divide-slate-100 text-xs">
                {data.deliveries.map((d) => (
                  <li key={d.dateKey} className="py-1.5 flex items-center gap-2">
                    <span className={`px-1.5 py-0.5 rounded-full font-bold text-[10px] ${STATUS_STYLE[d.status] || 'bg-slate-100 text-slate-500'}`}>{String(d.status || 'pending').toUpperCase()}</span>
                    <span className="text-slate-600">{d.dateKey}</span>
                    <span className="text-slate-400 truncate">{d.lastError || d.reason || (d.featured || []).join(' · ')}</span>
                    <span className="ml-auto text-slate-400 whitespace-nowrap">{d.sentAt ? when(d.sentAt) : `${d.attempts} attempt${d.attempts === 1 ? '' : 's'}`}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-slate-100 pt-4">
            <h4 className="text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5"><Copy className="w-3.5 h-3.5 text-orange-500" /> Send copy of previous edition</h4>
            <p className="text-xs text-slate-400 mb-3">
              Email yourself a fresh copy of an edition that was already delivered, ready to forward (no [TEST] in the subject). It goes to the approved
              recipient only, is logged separately, and doesn’t change the weekly delivery or which campaigns are featured next.
            </p>
            {!copyEdition ? (
              <p className="text-xs text-slate-400">No delivered editions yet.</p>
            ) : (
              <div className="space-y-3">
                <div>
                  <label htmlFor="hph-copy-edition" className="block text-xs font-medium text-slate-600 mb-1">Edition</label>
                  <select id="hph-copy-edition" value={copyEdition.dateKey} onChange={(e) => { setCopyDate(e.target.value); setCopyMessage(null); }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/20">
                    {sentEditions.map((d) => (
                      <option key={d.dateKey} value={d.dateKey}>{editionDate(d.dateKey)} edition{d.sentAt ? ` (delivered ${when(d.sentAt)})` : ''}{(d.featured || []).length ? ` · ${d.featured.join(' · ')}` : ''}</option>
                    ))}
                  </select>
                </div>
                <fieldset className="space-y-2">
                  <legend className="block text-xs font-medium text-slate-600 mb-1">Version</legend>
                  {Object.entries(COPY_MODES).map(([key, m]) => (
                    <label key={key} className="flex items-start gap-2 text-sm text-slate-700">
                      <input type="radio" name="hph-copy-mode" value={key} checked={copyMode === key} onChange={() => { setCopyMode(key); setCopyMessage(null); }} className="mt-1 accent-orange-500" />
                      <span><span className="font-medium">{m.label}</span><span className="block text-xs text-slate-400">{m.help}</span></span>
                    </label>
                  ))}
                </fieldset>
                <div className="flex flex-wrap gap-2">
                  <button onClick={previewCopy} disabled={!!busy}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 disabled:opacity-50">
                    {busy === 'copy-preview' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />} Preview copy
                  </button>
                  <button onClick={sendCopy} disabled={!!busy || !data.recipientApproved}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 disabled:opacity-50">
                    {busy === 'copy-send' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Send copy to me
                  </button>
                </div>
                {copyMessage && <p className={`text-xs ${copyMessage.tone === 'error' ? 'text-red-600' : 'text-emerald-700'}`}>{copyMessage.text}</p>}
                {(data.copies || []).length > 0 && (
                  <ul className="divide-y divide-slate-100 text-xs">
                    {data.copies.map((c) => (
                      <li key={`${c.at}-${c.dateKey}-${c.mode}`} className="py-1.5 flex items-center gap-2">
                        <span className={`px-1.5 py-0.5 rounded-full font-bold text-[10px] ${STATUS_STYLE[c.status] || 'bg-slate-100 text-slate-500'}`}>{String(c.status || 'pending').toUpperCase()}</span>
                        <span className="text-slate-600">Copy of {c.dateKey}</span>
                        <span className="text-slate-400 truncate">{COPY_MODES[c.mode]?.label || c.mode}{c.error ? ` · ${c.error}` : ''}</span>
                        <span className="ml-auto text-slate-400 whitespace-nowrap">{when(c.at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
