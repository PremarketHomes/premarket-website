'use client';

import { useEffect, useState } from 'react';
import { Save, BellOff } from 'lucide-react';
import Toggle from '../../../components/Toggle';
import { btn, Panel, Loading, LoadError, useLoad, useAction } from '../../ui';

const KIND_COPY = [
  'The event opening to the public',
  'A new agent application',
  'A property submitted (with the import outcome)',
  'A property that needs more information',
  'A campaign approved and live',
  'Sponsored places in use reaching 50, 75, 90 and 100',
];

/**
 * Founder alerts: internal emails to chosen Premarket super admins (Luke and Phil), each with a direct console link.
 * Off by default; never sent while the event is a private presentation, whatever the switch says.
 */
export default function FounderAlertsPanel({ api }) {
  const load = useLoad(() => api.notifySettings(), [api]);
  const [enabled, setEnabled] = useState(false);
  const [chosen, setChosen] = useState([]);
  useEffect(() => {
    if (!load.data) return;
    setEnabled(!!load.data.enabled);
    setChosen(load.data.recipientUids || []);
  }, [load.data]);
  const { pending, run } = useAction(load.reload);

  if (load.error && !load.data) return <Panel title="Founder alerts"><LoadError message={load.error} onRetry={load.reload} /></Panel>;
  if (!load.data) return <Panel title="Founder alerts"><Loading /></Panel>;

  const d = load.data;
  const isPrivate = d.eventStatus === 'draft' || d.eventStatus === 'preview';
  const dirty = enabled !== !!d.enabled || JSON.stringify([...chosen].sort()) !== JSON.stringify([...(d.recipientUids || [])].sort());
  const toggleUid = (uid) => setChosen((c) => (c.includes(uid) ? c.filter((u) => u !== uid) : [...c, uid]));
  const save = () => run('alerts', () => api.notifyAction({ action: 'save', enabled, recipientUids: chosen }), 'Founder alerts saved.');

  return (
    <Panel
      title="Founder alerts"
      description="Internal emails to the Premarket super admins chosen here, each with a direct link to the right place in this console (sign-in required)."
    >
      {isPrivate && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 flex gap-2 text-sm text-slate-700" data-testid="founder-alerts-private">
          <BellOff className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <p>The event is a private presentation: no alert is sent until it opens, whatever the switch below says.</p>
        </div>
      )}
      <ul className="text-sm text-slate-700 list-disc pl-5 space-y-0.5">
        {KIND_COPY.map((k) => <li key={k}>{k}</li>)}
      </ul>
      <fieldset className="mt-5 pt-4 border-t border-slate-100">
        <legend className="block text-sm font-medium text-slate-900">Who receives them</legend>
        <p className="text-xs text-slate-500 mt-0.5">Only Premarket super admins can be chosen.</p>
        <div className="mt-2 space-y-1.5">
          {d.superAdmins.map((u) => (
            <label key={u.uid} className="flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={chosen.includes(u.uid)} onChange={() => toggleUid(u.uid)} disabled={pending === 'alerts'} className="accent-orange-500" />
              <span>{u.name}</span>
              {u.email && <span className="text-xs text-slate-500">{u.email}</span>}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-5 pt-4 border-t border-slate-100">
        <Toggle
          label="Send founder alerts"
          description={chosen.length ? `To ${chosen.length} ${chosen.length === 1 ? 'person' : 'people'}, once the event is open.` : 'Choose who receives them first.'}
          checked={enabled}
          onChange={(v) => setEnabled(v)}
          disabled={pending === 'alerts' || (!chosen.length && !enabled)}
        />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button type="button" onClick={save} disabled={!dirty || pending === 'alerts' || (enabled && !chosen.length)} className={btn.primary} data-testid="founder-alerts-save">
          <Save className="w-4 h-4" aria-hidden="true" /> Save alerts
        </button>
        <span className="text-xs text-slate-500" data-testid="founder-alerts-state">
          {d.sending ? 'Sending' : d.enabled ? 'On, waiting for the event to open' : 'Off'}
        </span>
      </div>
    </Panel>
  );
}
