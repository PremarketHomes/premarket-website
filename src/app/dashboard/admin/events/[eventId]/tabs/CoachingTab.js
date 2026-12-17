'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Video, ExternalLink, Save, X } from 'lucide-react';
import { btn, input, fmtInt, Pill, Panel, Loading, LoadError, Empty, useLoad, useAction, ConfirmAction } from '../../ui';
import { webinarForm, validateWebinar, webinarPayload, validateResources, cleanResources, isHttpsUrl, MAX_RESOURCES, TIME_ZONES } from '../../coaching';
import { PREVIEW_ZONES, formatInZone, zonedTimeToUtc } from '../../timeZones';

const STATUS_PILL = { upcoming: 'pending', live: 'live', past: 'closed' };

/** How a webinar's time reads for agents in Sydney, Brisbane and Auckland (daylight saving applied per date). */
export function ZonePreview({ startsAt, endsAt }) {
  if (!startsAt) return <p className="text-xs text-slate-500">Enter a date and time to preview it for agents.</p>;
  return (
    <ul className="space-y-1.5" aria-label="How agents see the time" data-testid="zone-preview">
      {PREVIEW_ZONES.map((z) => (
        <li key={z.id} className="text-xs">
          <span className="block text-slate-500">{z.who}</span>
          <span className="font-medium text-slate-900 tabular-nums">{formatInZone(startsAt, z.id)}</span>
          {endsAt && <span className="text-slate-500"> to {formatInZone(endsAt, z.id).replace(/^.*?, \d{4}, /, '')}</span>}
        </li>
      ))}
    </ul>
  );
}

function ResourceRows({ idPrefix, resources, onChange, errors, touched }) {
  const set = (i, k, v) => onChange(resources.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="space-y-2">
      {resources.map((r, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] gap-2 items-start">
          <div className="min-w-0">
            <label className="block">
              <span className="sr-only">Resource {i + 1} title</span>
              <input value={r.title} onChange={(e) => set(i, 'title', e.target.value)} placeholder="Title" maxLength={120} className={input} aria-invalid={touched && !!errors[`${idPrefix}.${i}.title`]} />
            </label>
            {touched && errors[`${idPrefix}.${i}.title`] && <span className="mt-1 block text-[11px] text-red-600" role="alert">{errors[`${idPrefix}.${i}.title`]}</span>}
          </div>
          <div className="min-w-0 col-span-1 row-start-2 sm:row-start-auto">
            <label className="block">
              <span className="sr-only">Resource {i + 1} link</span>
              <input type="url" inputMode="url" value={r.url} onChange={(e) => set(i, 'url', e.target.value)} placeholder="https://…" className={input} aria-invalid={touched && !!errors[`${idPrefix}.${i}.url`]} />
            </label>
            {touched && errors[`${idPrefix}.${i}.url`] && <span className="mt-1 block text-[11px] text-red-600" role="alert">{errors[`${idPrefix}.${i}.url`]}</span>}
          </div>
          <button type="button" onClick={() => onChange(resources.filter((_, j) => j !== i))} className="p-2 rounded-md text-slate-500 hover:bg-slate-100" aria-label={`Remove resource ${i + 1}`}><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
      ))}
      {resources.length < MAX_RESOURCES && (
        <button type="button" onClick={() => onChange([...resources, { title: '', url: '' }])} className={btn.small}><Plus className="w-3.5 h-3.5" aria-hidden="true" />Add a resource</button>
      )}
    </div>
  );
}

function WebinarEditor({ initial, pending, onSave, onCancel }) {
  const [form, setForm] = useState(() => webinarForm(initial));
  const [touched, setTouched] = useState(false);
  const errors = validateWebinar(form);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const start = zonedTimeToUtc(form.date, form.time, form.timeZone);
  const mins = Number(form.durationMinutes);
  const preview = start ? { startsAt: start.toISOString(), endsAt: Number.isFinite(mins) && mins > 0 ? new Date(start.getTime() + mins * 60000).toISOString() : null } : {};
  const err = (k) => (touched ? errors[k] : null);
  const submit = async (e) => {
    e.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length) return;
    await onSave(webinarPayload(form));
  };
  const field = (id, name, el, error, hint) => (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-xs font-medium text-slate-700">{name}</label>
      <div className="mt-1">{el}</div>
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
      {error && <p className="mt-1 text-[11px] text-red-600" role="alert">{error}</p>}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="rounded-xl border border-orange-200 bg-orange-50/30 p-4 sm:p-5" aria-label={form.id ? 'Edit webinar' : 'New webinar'}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-3 min-w-0">
          {field('wb-title', 'Title', <input id="wb-title" value={form.title} onChange={set('title')} maxLength={140} className={input} aria-invalid={!!err('title')} />, err('title'))}
          {field('wb-description', 'Description', <textarea id="wb-description" value={form.description} onChange={set('description')} rows={3} maxLength={2000} className={`${input} resize-y`} />, err('description'))}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {field('wb-date', 'Date', <input id="wb-date" type="date" value={form.date} onChange={set('date')} className={input} aria-invalid={!!err('when')} />)}
            {field('wb-time', 'Start time', <input id="wb-time" type="time" value={form.time} onChange={set('time')} className={input} aria-invalid={!!err('when')} />)}
            <div className="col-span-2">
              {field('wb-timeZone', 'Time zone', (
                <select id="wb-timeZone" value={form.timeZone} onChange={set('timeZone')} className={input}>
                  {TIME_ZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}
                </select>
              ), err('timeZone'))}
            </div>
          </div>
          {err('when') && <p className="text-[11px] text-red-600" role="alert">{err('when')}</p>}
          {field('wb-duration', 'Duration (minutes)', <input id="wb-duration" type="number" min={15} max={240} step={5} inputMode="numeric" value={form.durationMinutes} onChange={set('durationMinutes')} className={`${input} max-w-[8rem]`} aria-invalid={!!err('durationMinutes')} />, err('durationMinutes'))}
          {field('wb-joinUrl', 'Joining link', <input id="wb-joinUrl" type="url" inputMode="url" value={form.joinUrl} onChange={set('joinUrl')} placeholder="https://…" className={input} aria-invalid={!!err('joinUrl')} />, err('joinUrl'), 'Shown to signed-in participating agents only, never on public pages.')}
          {field('wb-recordingUrl', 'Recording link (after the session)', <input id="wb-recordingUrl" type="url" inputMode="url" value={form.recordingUrl} onChange={set('recordingUrl')} placeholder="https://…" className={input} aria-invalid={!!err('recordingUrl')} />, err('recordingUrl'))}
          <div>
            <p className="text-xs font-medium text-slate-700">Session resources</p>
            <div className="mt-1"><ResourceRows idPrefix="resources" resources={form.resources} onChange={(resources) => setForm((f) => ({ ...f, resources }))} errors={errors} touched={touched} /></div>
          </div>
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900">How agents see it</p>
          <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3"><ZonePreview {...preview} /></div>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="submit" disabled={!!pending} className={btn.primary}><Save className="w-4 h-4" aria-hidden="true" />{pending ? 'Saving…' : form.id ? 'Save webinar' : 'Add webinar'}</button>
        <button type="button" onClick={onCancel} disabled={!!pending} className={btn.secondary}>Cancel</button>
        {touched && Object.keys(errors).length > 0 && <p className="self-center text-xs text-red-600">Fix the highlighted fields first.</p>}
      </div>
    </form>
  );
}

function EventResources({ resources, pending, onSave }) {
  // Reset only when the saved list really changes (a webinar save reloads the data but must not wipe edits here).
  const savedKey = JSON.stringify((resources || []).map((r) => ({ title: r.title || '', url: r.url || '' })));
  const initial = useMemo(() => JSON.parse(savedKey), [savedKey]);
  const [rows, setRows] = useState(initial);
  const [touched, setTouched] = useState(false);
  useEffect(() => { setRows(initial); setTouched(false); }, [initial]);
  const errors = validateResources(rows, 'event');
  const dirty = JSON.stringify(cleanResources(rows)) !== JSON.stringify(cleanResources(initial));
  return (
    <Panel title="Resources for every agent" description="Guides and links shown on every participating agent’s coaching page. https links only.">
      <ResourceRows idPrefix="event" resources={rows} onChange={setRows} errors={errors} touched={touched} />
      <div className="mt-4 flex gap-2">
        <button type="button" disabled={!dirty || !!pending} className={btn.primary} onClick={() => { setTouched(true); if (!Object.keys(errors).length) onSave(cleanResources(rows)); }}>
          <Save className="w-4 h-4" aria-hidden="true" />{pending === 'resources' ? 'Saving…' : 'Save resources'}
        </button>
        <button type="button" disabled={!dirty || !!pending} className={btn.secondary} onClick={() => { setRows(initial); setTouched(false); }}>Discard</button>
      </div>
    </Panel>
  );
}

/** Weekly coaching webinars for participating agents (Premarket-run), and the event-wide resources list. */
export default function CoachingTab({ api }) {
  const { data, error, reload } = useLoad(() => api.coaching(), [api]);
  const { pending, run } = useAction(reload);
  const [editing, setEditing] = useState(null); // null | 'new' | webinar
  const [deleting, setDeleting] = useState(null);
  const webinars = useMemo(() => [...(data?.webinars || [])].sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt))), [data]);
  const save = useCallback(async (webinar) => {
    const ok = await run('webinar', () => api.coachingAction({ action: 'upsert', webinar }), webinar.id ? 'Webinar saved.' : 'Webinar added.');
    if (ok) setEditing(null);
  }, [api, run]);

  if (error && !data) return <LoadError message={error} onRetry={reload} />;
  if (!data) return <Loading />;

  return (
    <div className="space-y-6">
      <Panel
        title="Coaching webinars"
        description="Weekly sessions for participating agents. Times are entered in the host’s time zone; each agent sees them in their own."
        right={!editing && <button type="button" onClick={() => setEditing('new')} className={btn.primary}><Plus className="w-4 h-4" aria-hidden="true" />Add webinar</button>}
      >
        {editing === 'new' && <div className="mb-5"><WebinarEditor initial={null} pending={pending} onSave={save} onCancel={() => setEditing(null)} /></div>}
        {webinars.length === 0 && editing !== 'new' ? <Empty>No webinars scheduled yet.</Empty> : (
          <ul className="divide-y divide-slate-100 -my-3">
            {webinars.map((w) => (editing && editing !== 'new' && editing.id === w.id ? (
              <li key={w.id} className="py-4"><WebinarEditor initial={w} pending={pending} onSave={save} onCancel={() => setEditing(null)} /></li>
            ) : (
              <li key={w.id} className="py-4 grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_auto]">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900"><Video className="w-4 h-4 text-slate-400" aria-hidden="true" />{w.title}<Pill value={STATUS_PILL[w.status] || 'closed'}>{w.status ? w.status.charAt(0).toUpperCase() + w.status.slice(1) : '–'}</Pill></p>
                  {w.description && <p className="mt-1 text-xs text-slate-600 whitespace-pre-wrap">{w.description}</p>}
                  <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {isHttpsUrl(w.joinUrl) && <a href={w.joinUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-700 hover:underline"><ExternalLink className="w-3 h-3" aria-hidden="true" />Joining link</a>}
                    {isHttpsUrl(w.recordingUrl) && <a href={w.recordingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-700 hover:underline"><ExternalLink className="w-3 h-3" aria-hidden="true" />Recording</a>}
                    {(w.resources || []).length > 0 && <span className="text-slate-500">{fmtInt(w.resources.length)} {w.resources.length === 1 ? 'resource' : 'resources'}</span>}
                  </p>
                </div>
                <ZonePreview startsAt={w.startsAt} endsAt={w.endsAt} />
                <div className="flex md:flex-col gap-1.5 items-start">
                  <button type="button" onClick={() => setEditing(w)} disabled={!!pending} className={btn.small} aria-label={`Edit ${w.title}`}><Pencil className="w-3.5 h-3.5" aria-hidden="true" />Edit</button>
                  <button type="button" onClick={() => setDeleting(w)} disabled={!!pending} className={btn.smallDanger} aria-label={`Delete ${w.title}`}><Trash2 className="w-3.5 h-3.5" aria-hidden="true" />Delete</button>
                </div>
              </li>
            )))}
          </ul>
        )}
      </Panel>

      <EventResources resources={data.resources} pending={pending} onSave={(resources) => run('resources', () => api.coachingAction({ action: 'resources', resources }), 'Resources saved.')} />

      <ConfirmAction
        open={!!deleting}
        title="Delete this webinar?"
        message={deleting && <p><span className="font-medium text-slate-900">{deleting.title}</span> is removed from every agent’s coaching page.</p>}
        confirmLabel="Delete webinar"
        variant="danger"
        onClose={() => setDeleting(null)}
        onConfirm={() => run('delete', () => api.coachingAction({ action: 'delete', id: deleting.id }), 'Webinar deleted.')}
      />
    </div>
  );
}
