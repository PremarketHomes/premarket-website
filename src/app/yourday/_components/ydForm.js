'use client';

/**
 * Shared form pieces for the Your Day registration, sign-in, recovery and activation screens, so every branded
 * screen looks and behaves the same (labels, errors, focus, alerts).
 */
import { useEffect, useRef } from 'react';
import { CircleAlert, Info, LoaderCircle } from 'lucide-react';

export const INPUT =
  'w-full rounded-xl border bg-white px-4 py-3 text-[15px] text-slate-900 placeholder:text-slate-500 outline-none transition focus:border-(--yd-navy) focus:ring-4 focus:ring-(--yd-blue)/25';
export const inputClass = (invalid) => `${INPUT} ${invalid ? 'border-red-600' : 'border-slate-300'}`;
export const LABEL = 'block text-sm font-semibold text-slate-800';

export function Busy({ label }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-slate-600" role="status" aria-live="polite">
      <LoaderCircle className="h-5 w-5 animate-spin motion-reduce:animate-none text-(--yd-navy)" aria-hidden="true" />
      {label}…
    </div>
  );
}

export function ErrorText({ id, children }) {
  if (!children) return null;
  return <p id={id} className="mt-1.5 text-sm font-medium text-red-700">{children}</p>;
}

export function Alert({ tone = 'error', children }) {
  const styles = tone === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-sky-200 bg-sky-50 text-slate-800';
  const Icon = tone === 'error' ? CircleAlert : Info;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex gap-3 rounded-xl border p-4 text-sm leading-relaxed ${styles}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

/** Focus a screen's heading when it appears, so keyboard and screen-reader users land on the new content. */
export function useFocusOnMount() {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return ref;
}

export function Field({ id, label, error, hint, children }) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      {hint && <p id={`${id}-hint`} className="mt-1 text-sm text-slate-600">{hint}</p>}
      <div className="mt-2">{children}</div>
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </div>
  );
}

export const describedBy = (id, { error, hint } = {}) => [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;

export const LoadingLabel = ({ children }) => (
  <><LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> {children}</>
);
