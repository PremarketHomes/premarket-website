'use client';

import { useEffect, useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import Toggle from '../../../components/Toggle';
import { btn, input, fmtInt, Panel, useAction } from '../../ui';

/** Comma/space/newline separated list -> clean lower-case domains (no "@", no duplicates). */
export function parseDomains(text) {
  return [...new Set(String(text || '').split(/[\s,;]+/).map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean))];
}
const DOMAIN = /^(?=.{3,253}$)([a-z0-9-]+\.)+[a-z0-9-]{2,}$/;

function fromEvent(event) {
  const s = event?.sponsorship || {};
  const e = event?.eligibility || {};
  return {
    availableNow: s.availableNow ?? '',
    perAgentLimit: s.perAgentLimit ?? '',
    reservationTtlHours: s.reservationTtlHours ?? '',
    requiresApproval: !!s.requiresApproval,
    emailDomains: (e.emailDomains || []).join(', '),
    autoApproveVerified: !!e.autoApproveVerified,
  };
}

export function validateSettings(form, cap) {
  const errors = {};
  const whole = (v, { min = 0, max = Infinity } = {}) => {
    const n = Number(v);
    if (v === '' || !Number.isInteger(n)) return 'Enter a whole number.';
    if (n < min) return `Must be at least ${min}.`;
    if (n > max) return `Must be at most ${fmtInt(max)}.`;
    return null;
  };
  errors.availableNow = whole(form.availableNow, { min: 0, max: Number.isFinite(cap) ? cap : Infinity });
  errors.perAgentLimit = whole(form.perAgentLimit, { min: 1 });
  errors.reservationTtlHours = whole(form.reservationTtlHours, { min: 1, max: 720 });
  const bad = parseDomains(form.emailDomains).filter((d) => !DOMAIN.test(d));
  errors.emailDomains = bad.length ? `Not a valid domain: ${bad.join(', ')}` : null;
  Object.keys(errors).forEach((k) => { if (!errors[k]) delete errors[k]; });
  return errors;
}

/** The PATCH body: only the keys the contract accepts (sponsorship and eligibility). */
export function settingsPatch(form) {
  return {
    sponsorship: {
      availableNow: Number(form.availableNow),
      perAgentLimit: Number(form.perAgentLimit),
      reservationTtlHours: Number(form.reservationTtlHours),
      requiresApproval: !!form.requiresApproval,
    },
    eligibility: {
      emailDomains: parseDomains(form.emailDomains),
      autoApproveVerified: !!form.autoApproveVerified,
    },
  };
}

function Field({ id, name, hint, error, children }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-900">{name}</label>
      {hint && <p id={`${id}-hint`} className="text-xs text-slate-500 mt-0.5">{hint}</p>}
      <div className="mt-1.5">{children}</div>
      {error && <p className="mt-1 text-xs text-red-600" role="alert">{error}</p>}
    </div>
  );
}

export default function SettingsTab({ api, summary, onChanged }) {
  const event = summary?.event;
  const cap = summary?.counters?.cap ?? event?.sponsorship?.cap;
  const initial = useMemo(() => fromEvent(event), [event]);
  const [form, setForm] = useState(initial);
  const [touched, setTouched] = useState(false);
  useEffect(() => { setForm(initial); setTouched(false); }, [initial]);
  const { pending, run } = useAction(onChanged);
  const errors = validateSettings(form, cap);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));

  const save = async (e) => {
    e.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length) return;
    await run('settings', () => api.patch(settingsPatch(form)), 'Settings saved.');
  };

  const num = (k, extra = {}) => (
    <input id={k} type="number" inputMode="numeric" value={form[k]} onChange={set(k)} disabled={pending === 'settings'} aria-describedby={`${k}-hint`} aria-invalid={touched && !!errors[k]} className={`${input} max-w-[10rem]`} {...extra} />
  );
  const err = (k) => (touched ? errors[k] : null);

  return (
    <form onSubmit={save} className="space-y-6 max-w-3xl">
      <Panel title="Sponsorship" description={`The cap is ${fmtInt(cap)} places. Changes apply to new reservations; existing reservations and campaigns are not changed.`}>
        <div className="grid sm:grid-cols-2 gap-6">
          <Field id="availableNow" name="Available now" hint={`Places released so far (0 to ${fmtInt(cap)}).`} error={err('availableNow')}>{num('availableNow', { min: 0, max: cap })}</Field>
          <Field id="reservationTtlHours" name="Reservation lasts (hours)" hint="An unused reservation expires after this long." error={err('reservationTtlHours')}>{num('reservationTtlHours', { min: 1, max: 720 })}</Field>
          <Field id="perAgentLimit" name="Per-agent limit" hint="Sponsored campaigns each agent may create." error={err('perAgentLimit')}>{num('perAgentLimit', { min: 1 })}</Field>
        </div>
        <div className="mt-6 pt-5 border-t border-slate-100">
          <Toggle label="Applications need approval" description="When off, eligible agents are approved as soon as they apply." checked={form.requiresApproval} onChange={(v) => setForm((f) => ({ ...f, requiresApproval: v }))} disabled={pending === 'settings'} />
        </div>
      </Panel>

      <Panel title="Eligibility" description="How an applicant's Harcourts membership is verified.">
        <Field id="emailDomains" name="Eligible email domains" hint="Comma separated, for example harcourts.com.au, harcourts.co.nz. Applicants with these email domains count as verified." error={err('emailDomains')}>
          <textarea id="emailDomains" rows={2} value={form.emailDomains} onChange={set('emailDomains')} disabled={pending === 'settings'} aria-describedby="emailDomains-hint" className={`${input} resize-y`} />
        </Field>
        {parseDomains(form.emailDomains).length > 0 && (
          <p className="mt-2 flex flex-wrap gap-1">{parseDomains(form.emailDomains).map((d) => <span key={d} className="px-2 py-0.5 rounded bg-slate-100 text-xs text-slate-700 font-mono">{d}</span>)}</p>
        )}
        <div className="mt-6 pt-5 border-t border-slate-100">
          <Toggle label="Auto-approve verified applicants" description="Approve applicants straight away when their email domain or office is verified. Unverified applicants still wait for a decision." checked={form.autoApproveVerified} onChange={(v) => setForm((f) => ({ ...f, autoApproveVerified: v }))} disabled={pending === 'settings'} />
        </div>
      </Panel>

      <div className="flex items-center gap-3">
        <button type="submit" disabled={!dirty || !!pending} className={btn.primary}><Save className="w-4 h-4" aria-hidden="true" />{pending === 'settings' ? 'Saving…' : 'Save settings'}</button>
        <button type="button" disabled={!dirty || !!pending} onClick={() => { setForm(initial); setTouched(false); }} className={btn.secondary}>Discard changes</button>
        {touched && Object.keys(errors).length > 0 && <p className="text-xs text-red-600">Fix the highlighted fields first.</p>}
      </div>
    </form>
  );
}
