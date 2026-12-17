'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, FlaskConical } from 'lucide-react';
import AdminModal from '../components/AdminModal';
import { useToast } from '../components/ToastProvider';

/* Shared pieces for the event console. Matches the admin look: slate, white rounded-xl cards, orange accents. */

export const card = 'bg-white rounded-xl border border-slate-200';
export const label = 'text-[11px] font-semibold uppercase tracking-wider text-slate-500';
export const input = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 disabled:bg-slate-50';
export const btn = {
  primary: 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold text-white bg-orange-500 hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors',
  secondary: 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors',
  danger: 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors',
  small: 'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors',
  smallDanger: 'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border border-red-200 bg-white text-red-700 hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors',
};

export const fmtInt = (n) => (Number.isFinite(n) ? n.toLocaleString('en-AU') : '–');

const TZ = 'Australia/Brisbane';
export function fmtDateTime(iso) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return new Intl.DateTimeFormat('en-AU', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
}
export function fmtDate(iso) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return new Intl.DateTimeFormat('en-AU', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

export const COUNTRY_NAME = { AU: 'Australia', NZ: 'New Zealand' };

const PILL = {
  // event status
  draft: 'bg-slate-100 text-slate-600', preview: 'bg-violet-50 text-violet-700', open: 'bg-emerald-50 text-emerald-700 ring-emerald-200', paused: 'bg-amber-50 text-amber-700 ring-amber-200', closed: 'bg-slate-100 text-slate-600',
  // participant status
  invited: 'bg-violet-50 text-violet-700', applied: 'bg-blue-50 text-blue-700', approved: 'bg-emerald-50 text-emerald-700', waitlisted: 'bg-amber-50 text-amber-700',
  declined: 'bg-red-50 text-red-700', withdrawn: 'bg-slate-100 text-slate-500', removed: 'bg-slate-100 text-slate-500',
  // allocation status
  reserved: 'bg-blue-50 text-blue-700', redeemed: 'bg-emerald-50 text-emerald-700', expired: 'bg-slate-100 text-slate-500', released: 'bg-slate-100 text-slate-500', revoked: 'bg-red-50 text-red-700',
  // campaign status
  live: 'bg-emerald-50 text-emerald-700', hidden: 'bg-slate-100 text-slate-600', archived: 'bg-slate-100 text-slate-500', sold: 'bg-orange-50 text-orange-700',
  // grants / invitations
  active: 'bg-emerald-50 text-emerald-700', pending: 'bg-amber-50 text-amber-700', used: 'bg-emerald-50 text-emerald-700',
  // property submissions (reserved, waitlisted, withdrawn and archived as above)
  received: 'bg-slate-100 text-slate-700', importing: 'bg-sky-50 text-sky-700', review: 'bg-blue-50 text-blue-700', needs_info: 'bg-amber-50 text-amber-800',
  ready: 'bg-emerald-50 text-emerald-700', rejected: 'bg-red-50 text-red-700', duplicate: 'bg-slate-100 text-slate-600',
  // import status
  running: 'bg-sky-50 text-sky-700', done: 'bg-emerald-50 text-emerald-700', failed: 'bg-red-50 text-red-700', manual: 'bg-amber-50 text-amber-800',
};

export function Pill({ value, children, className = '' }) {
  if (!value && !children) return null;
  const text = children ?? (String(value).charAt(0).toUpperCase() + String(value).slice(1));
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ring-1 ring-inset ring-black/5 ${PILL[value] || 'bg-slate-100 text-slate-600'} ${className}`}>{text}</span>;
}

export function CountryChip({ code }) {
  return <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[11px] font-semibold tracking-wide text-slate-600" title={COUNTRY_NAME[code] || code}>{code}</span>;
}

export function SyntheticPill() {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#c9a227] text-[#1f1600]">
      <FlaskConical className="w-3 h-3" aria-hidden="true" />Synthetic data
    </span>
  );
}

export function Panel({ title, description, right, children, className = '' }) {
  return (
    <section className={`${card} ${className}`}>
      {(title || right) && (
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
          <div>
            {title && <h3 className="text-sm font-semibold text-slate-900">{title}</h3>}
            {description && <p className="mt-0.5 text-xs text-slate-500 max-w-2xl">{description}</p>}
          </div>
          {right}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Loading() {
  return <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-slate-400" aria-label="Loading" /></div>;
}

export function LoadError({ message, onRetry }) {
  return (
    <div className={`${card} p-8 text-center`}>
      <p className="text-sm text-slate-700">{message || 'Could not load this section.'}</p>
      {onRetry && <button type="button" onClick={onRetry} className={`${btn.secondary} mt-4`}>Retry</button>}
    </div>
  );
}

export function Empty({ children }) {
  return <p className="py-10 text-center text-sm text-slate-500">{children}</p>;
}

/** Load data from an api function; `reload` re-runs it (keeping the previous data on screen while it runs). */
export function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fn();
      if (n === seq.current) setState({ data, error: null, loading: false });
    } catch (err) {
      if (n === seq.current) setState((s) => ({ ...s, error: err?.message || 'Could not load', loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

/**
 * Runs a write: tracks which action is pending (so its buttons can be disabled), toasts the outcome with the server's own
 * error message, and re-fetches on success. In fixture mode the write resolves with { fixture: true } and nothing changes.
 */
export function useAction(onDone) {
  const toast = useToast();
  const [pending, setPending] = useState(null);
  // `onResult(out)` (optional) receives the server's response before the refresh; `successMessage` may be a function of
  // it (for outcomes that depend on the server, such as "reserved" or "waitlisted").
  const run = useCallback(async (key, fn, successMessage, onResult) => {
    setPending(key);
    try {
      const out = await fn();
      if (out?.fixture) toast.info('Fixture preview: nothing was saved.');
      else toast.success((typeof successMessage === 'function' ? successMessage(out) : successMessage) || 'Saved.');
      onResult?.(out);
      await onDone?.(out);
      return true;
    } catch (err) {
      toast.error(err?.message || 'Something went wrong.');
      return false;
    } finally {
      setPending(null);
    }
  }, [toast, onDone]);
  return { pending, run };
}

/**
 * Confirmation dialog for a write, with an optional note and extra fields. `onConfirm(note)` returns a promise that
 * resolves true when the dialog may close; buttons are disabled while it runs.
 */
export function ConfirmAction({ open, title, message, confirmLabel = 'Confirm', variant = 'primary', withNote = false, noteLabel = 'Note (optional)', children, onConfirm, onClose, confirmDisabled = false }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setNote(''); setBusy(false); } }, [open]);
  const close = () => { if (!busy) onClose(); };
  const go = async () => {
    setBusy(true);
    const ok = await onConfirm(note.trim());
    setBusy(false);
    if (ok !== false) onClose();
  };
  return (
    <AdminModal
      isOpen={open}
      onClose={close}
      title={title}
      size="sm"
      footer={(
        <>
          <button type="button" onClick={close} disabled={busy} className={btn.secondary}>Cancel</button>
          <button type="button" onClick={go} disabled={busy || confirmDisabled} className={variant === 'danger' ? btn.danger : btn.primary}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </>
      )}
    >
      {message && <div className="text-sm text-slate-600 leading-relaxed">{message}</div>}
      {children && <div className="mt-4 space-y-3">{children}</div>}
      {withNote && (
        <label className="block mt-4">
          <span className="text-xs font-medium text-slate-600">{noteLabel}</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} disabled={busy} className={`${input} mt-1 resize-none`} placeholder="Recorded in the audit log" />
        </label>
      )}
    </AdminModal>
  );
}

/**
 * Small table helper with the admin look. `onRowClick` makes the whole row clickable for pointer users; keyboard and
 * screen-reader users use the row's own button (each clickable table renders one), so the row itself takes no focus.
 */
export function Table({ cols, rows, rowKey, empty = 'Nothing to show.', minWidth = 720, rowClass, onRowClick, footer }) {
  if (!rows?.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto -mx-5">
      <table className="w-full text-sm text-slate-700" style={{ minWidth }}>
        <thead>
          <tr className="border-y border-slate-100 bg-slate-50/70">
            {cols.map((c) => (
              <th key={c.key} scope="col" className={`${label} font-semibold px-3 first:pl-5 last:pr-5 py-2.5 whitespace-nowrap ${c.align === 'right' ? 'text-right' : 'text-left'}`}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              onClick={onRowClick ? (e) => { if (!e.target.closest('button, a, input, select, textarea, label')) onRowClick(r); } : undefined}
              className={`border-b border-slate-100 last:border-b-0 align-top ${onRowClick ? 'cursor-pointer hover:bg-slate-50/80' : ''} ${rowClass ? rowClass(r) : ''}`}
            >
              {cols.map((c) => (
                <td key={c.key} className={`px-3 first:pl-5 last:pr-5 py-3 ${c.align === 'right' ? 'text-right tabular-nums' : ''} ${c.className || ''}`}>{c.render ? c.render(r) : r[c.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer && (
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50/70 font-semibold text-slate-900">
              {cols.map((c) => (
                <td key={c.key} className={`px-3 first:pl-5 last:pr-5 py-3 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>{footer[c.key] ?? ''}</td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
