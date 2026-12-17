'use client';

import { useCallback, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import Toggle from '../../../components/Toggle';
import { fmtDateTime, Panel, Table, Pill, Loading, LoadError, Empty, useLoad, useAction, ConfirmAction } from '../../ui';

const NOTIFICATION_COPY = {
  activationInvitation: ['Activation invitation', 'To each agent prepared from the Harcourts roster, with their personal activation link. While off, copy links from the Roster tab instead.'],
  applicationReceived: ['Application received', 'To the agent, confirming their application.'],
  applicationApproved: ['Application approved', 'To the agent, when a superadmin approves them: they can now submit properties.'],
  applicationDeclined: ['Application declined', 'To the agent, when their application is declined.'],
  applicationWaitlisted: ['Application waitlisted', 'Not used in the managed model: agents are no longer waitlisted (properties are).'],
  // Keys as the server names them (EVENT_EMAIL_TYPES in api/services/events/eventStore.js).
  infoRequested: ['Information requested', 'To the agent, when Premarket needs more information about a property they submitted. They reply from their Your Day workspace.'],
  allocationConfirmed: ['Place reserved for a property', 'To the agent, when a sponsored place is held for one of their submitted properties (including from the waitlist).'],
  reservationExpiring: ['Reservation expiring', 'Not used in the managed model: Premarket holds each property’s place, so agents are not asked to act before it expires.'],
  campaignActivated: ['Campaign ready', 'To the agent, once, when Premarket approves a property: its address, buyer, email and SMS links, QR code download, dashboard link, CRM sharing instructions, coaching and support details.'],
  campaignReady: ['Campaign ready', 'To the agent, once, when Premarket approves a property: its links, QR code, dashboard link and sharing instructions.'],
  leadershipInvitation: ['Leadership invitation', 'To a Harcourts leader invited to the leadership report.'],
};

export const humanise = (key) => String(key).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());

export default function EmailsTab({ api, summary, onChanged }) {
  const notifications = summary?.event?.notifications || {};
  const types = Object.keys(notifications);
  const outbox = useLoad(() => api.outbox(), [api]);
  const done = useCallback(async () => { await Promise.all([onChanged?.(), outbox.reload()]); }, [onChanged, outbox]);
  const { pending, run } = useAction(done);
  const [turningOn, setTurningOn] = useState(null);

  const set = (type, on) => run(`notify-${type}`, () => api.patch({ notifications: { [type]: on } }), `${(NOTIFICATION_COPY[type] || [humanise(type)])[0]} ${on ? 'switched on' : 'switched off'}.`);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex gap-3 text-sm text-amber-900">
        <FlaskConical className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        <p><span className="font-semibold">Staging: emails are recorded, never sent.</span> Every email the event would send appears in the outbox below instead.</p>
      </div>

      <Panel title="Notifications" description="Every notification starts switched off. Switching one on is recorded in the audit log.">
        {types.length === 0 ? <Empty>No notification types are configured for this event.</Empty> : (
          <ul className="divide-y divide-slate-100 -my-2">
            {types.map((type) => {
              const [name, desc] = NOTIFICATION_COPY[type] || [humanise(type), null];
              return (
                <li key={type} className="py-3">
                  <Toggle
                    label={name}
                    description={desc || type}
                    checked={!!notifications[type]}
                    loading={pending === `notify-${type}`}
                    disabled={!!pending}
                    onChange={(on) => (on ? setTurningOn(type) : set(type, false))}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel title="Outbox" description="Emails recorded by the event, newest first. Nothing here was delivered.">
        {outbox.error && !outbox.data ? <LoadError message={outbox.error} onRetry={outbox.reload} /> : !outbox.data ? <Loading /> : (
          <Table
            minWidth={760}
            rows={outbox.data.emails || []}
            rowKey={(e) => e.id}
            empty="No emails recorded yet."
            cols={[
              { key: 'at', label: 'Recorded', render: (e) => <span className="text-xs text-slate-600 whitespace-nowrap">{fmtDateTime(e.at)}</span> },
              { key: 'to', label: 'To', render: (e) => <span className="text-slate-800">{e.to}</span> },
              { key: 'subject', label: 'Subject', render: (e) => <div><p className="text-slate-900">{e.subject}</p><p className="text-[11px] text-slate-400">{(NOTIFICATION_COPY[e.type] || [humanise(e.type)])[0]}</p></div> },
              { key: 'suppressed', label: 'Delivery', render: (e) => (e.suppressed ? <Pill value="closed">Not sent</Pill> : <Pill value="pending">Unexpected: not suppressed</Pill>) },
            ]}
          />
        )}
      </Panel>

      <ConfirmAction
        open={!!turningOn}
        title="Switch this notification on?"
        message={turningOn && <p><span className="font-medium text-slate-900">{(NOTIFICATION_COPY[turningOn] || [humanise(turningOn)])[0]}</span> emails will be generated from now on. On staging they are recorded in the outbox and never sent.</p>}
        confirmLabel="Switch on"
        onClose={() => setTurningOn(null)}
        onConfirm={() => set(turningOn, true)}
      />
    </div>
  );
}
