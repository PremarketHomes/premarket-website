'use client';

import { useState } from 'react';
import { Check, ClipboardCopy, ExternalLink, Globe, EyeOff } from 'lucide-react';
import { EVENTS } from '../../../../../utils/events/yourday';
import { btn, Panel } from '../../ui';

const PUBLIC_ORIGIN = 'https://premarket.homes';

function CopyButton({ text, label = 'Copy link' }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className={btn.secondary} onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } }}>
      {copied ? <><Check className="w-4 h-4" aria-hidden="true" />Copied</> : <><ClipboardCopy className="w-4 h-4" aria-hidden="true" />{label}</>}
    </button>
  );
}

/**
 * The presentation: one public URL to paste into an email, a text message or the proposal. Anyone who opens it sees the
 * Your Day page and the leadership demonstration (invented data only), without signing in. Nobody can register, and no
 * Your Day email or founder alert is sent, until the event is opened on the Overview tab.
 */
export default function PresentationTab({ eventId, summary }) {
  const def = EVENTS[eventId];
  const slug = def?.slug || 'yourday';
  const url = `${PUBLIC_ORIGIN}/${slug}`;
  const status = summary?.event?.status || 'draft';
  const shown = status === 'preview';
  const isPublic = ['open', 'paused', 'closed'].includes(status);

  return (
    <div className="space-y-6 max-w-4xl">
      <div className={`rounded-xl border px-4 py-3 flex gap-3 text-sm ${shown || isPublic ? 'border-slate-200 bg-slate-50 text-slate-700' : 'border-amber-200 bg-amber-50 text-amber-900'}`} data-testid="presentation-mode">
        {shown || isPublic ? <Globe className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" /> : <EyeOff className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />}
        {shown ? (
          <p><span className="font-semibold">Presentation is showing.</span> Anyone with the link can view the page and the leadership demonstration without signing in. Registration, activation and leadership access stay closed, no Your Day email is sent, and search engines don’t index it.</p>
        ) : isPublic ? (
          <p><span className="font-semibold">The event is open.</span> The page is public and agents can take part.</p>
        ) : (
          <p><span className="font-semibold">Hidden.</span> The page is a 404 for everyone. Show the presentation from the Overview tab.</p>
        )}
      </div>

      <Panel title="Presentation link" description="Copy it into an email, a text message or the proposal. The same link for everyone: no sign-in, no expiry.">
        <p className="font-mono text-sm break-all text-slate-900 select-all" data-testid="presentation-url">{url}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <CopyButton text={url} />
          <a href={`/${slug}`} target="_blank" rel="noopener noreferrer" className={btn.secondary}><ExternalLink className="w-4 h-4" aria-hidden="true" />Open the page</a>
          <a href={`/${slug}/demo/leadership`} target="_blank" rel="noopener noreferrer" className={btn.secondary}><ExternalLink className="w-4 h-4" aria-hidden="true" />Leadership demo</a>
        </div>
        {!shown && !isPublic && <p className="mt-3 text-xs text-amber-800">The link shows a 404 until the presentation is showing.</p>}
      </Panel>
    </div>
  );
}
