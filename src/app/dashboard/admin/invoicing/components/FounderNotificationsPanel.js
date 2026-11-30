'use client';

import { useEffect, useState } from 'react';
import { Bell, Save, Loader2, AlertTriangle, CheckCircle2, Send } from 'lucide-react';
import { authFetch } from '../../../../utils/authFetch';

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const STATUS_STYLE = {
  sent: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
  'needs-review': 'bg-red-100 text-red-700',
  sending: 'bg-amber-100 text-amber-700',
  skipped: 'bg-slate-100 text-slate-500',
};

/**
 * Super-admin settings for the founder "campaign launched" emails: on/off, recipients, and recent delivery problems.
 * Everything comes from the super-admin-only /api/admin/founder-notifications route.
 */
export default function FounderNotificationsPanel() {
  const [data, setData] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [recipientsText, setRecipientsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  async function load() {
    const res = await authFetch('/api/admin/founder-notifications');
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not load settings' }); return; }
    setData(out);
    setEnabled(out.enabled === true);
    setRecipientsText((out.recipients || []).join('\n'));
  }
  useEffect(() => { load(); }, []);

  async function save() {
    setSaving(true); setMessage(null);
    const recipients = recipientsText.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    const res = await authFetch('/api/admin/founder-notifications', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, recipients }),
    });
    const out = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not save' }); return; }
    setMessage({ tone: 'ok', text: out.enabled ? 'Saved. Notifications are ON for campaigns launched from now on.' : 'Saved. Notifications are OFF.' });
    load();
  }

  const [testing, setTesting] = useState(false);
  async function sendTest() {
    if (!confirm('Send ONE test email (fictional details, labelled TEST) to each saved recipient?')) return;
    setTesting(true); setMessage(null);
    const requestId = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `t${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
    const res = await authFetch('/api/admin/founder-notifications/test', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId }),
    });
    const out = await res.json().catch(() => ({}));
    setTesting(false);
    if (!res.ok) { setMessage({ tone: 'error', text: out.error || 'Could not send the test email' }); return; }
    const accepted = (out.results || []).filter((r) => r.accepted).length;
    setMessage({
      tone: accepted === (out.results || []).length ? 'ok' : 'error',
      text: `Test email accepted by the email provider for ${accepted} of ${(out.results || []).length} recipient(s). Check the inboxes (and spam).`,
    });
    load();
  }

  const activity = data?.activity;
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6">
      <h3 className="text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2"><Bell className="w-4 h-4 text-orange-500" /> Founder campaign notifications</h3>
      <p className="text-xs text-slate-400 mb-4">
        An email to these recipients every time a genuine campaign launches (paid or complimentary), with revenue from the recorded wholesale
        charge. Only super-admins can see or change this. Switching on never sends anything for earlier campaigns.
      </p>

      {!data ? (
        <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
      ) : (
        <div className="space-y-4">
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="w-4 h-4 accent-orange-500" />
            Send founder notifications
            {data.enabled && data.enabledFrom && <span className="text-xs text-slate-400">(on since {when(data.enabledFrom)})</span>}
          </label>
          <div>
            <label htmlFor="founder-recipients" className="block text-xs font-medium text-slate-600 mb-1">Recipients (one per line, max {data.maxRecipients})</label>
            <textarea id="founder-recipients" rows={3} value={recipientsText} onChange={(e) => setRecipientsText(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-orange-500/20" />
          </div>
          <button onClick={save} disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-600 text-white rounded-lg text-sm font-medium hover:bg-orange-700 disabled:opacity-50">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save
          </button>
          <button onClick={sendTest} disabled={testing || !(data.recipients || []).length}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 disabled:opacity-50">
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Send test email
          </button>
          {data.lastTest && (
            <p className="text-xs text-slate-500">
              Last test {when(data.lastTest.at)}: {(data.lastTest.results || []).map((r) => `${r.recipient} ${r.accepted ? 'accepted' : `failed${r.error ? ` (${r.error})` : ''}`}`).join(' · ')}
            </p>
          )}
          {message && (
            <p className={`text-xs ${message.tone === 'error' ? 'text-red-600' : 'text-emerald-700'}`}>{message.text}</p>
          )}

          <div className="border-t border-slate-100 pt-4">
            <div className="flex items-center gap-2 text-xs text-slate-500 mb-2">
              {activity?.problemCount
                ? <><AlertTriangle className="w-3.5 h-3.5 text-red-500" /><span className="text-red-600 font-medium">{activity.problemCount} delivery problem{activity.problemCount === 1 ? '' : 's'}</span></>
                : <><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /><span>No delivery problems</span></>}
              <span className="ml-auto">Last sent: {when(activity?.lastSentAt)}</span>
            </div>
            {(activity?.recent || []).length > 0 && (
              <ul className="divide-y divide-slate-100 text-xs">
                {activity.recent.slice(0, 10).map((r, i) => (
                  <li key={`${r.propertyId}-${r.recipient}-${i}`} className="py-1.5 flex items-center gap-2">
                    <span className={`px-1.5 py-0.5 rounded-full font-bold text-[10px] ${STATUS_STYLE[r.status] || 'bg-slate-100 text-slate-500'}`}>{String(r.status).toUpperCase()}</span>
                    <span className="text-slate-600">{r.kind === 'paid' ? 'Paid' : 'Complimentary'} · {r.recipient}</span>
                    <span className="text-slate-400 truncate">{r.lastError || r.reason || ''}</span>
                    <span className="ml-auto text-slate-400 whitespace-nowrap">{when(r.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
