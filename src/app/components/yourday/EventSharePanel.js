'use client';

import { useMemo, useState } from 'react';
import { Check, Copy, Download, LoaderCircle, MessageSquareText } from 'lucide-react';
import { useCampaignLink, campaignLink, displayLink, copyText } from '../../utils/useShortLinks';
import { YOURDAY_BRANDING, sharingMessage, brandAppliesTo } from '../../utils/events/yourdayBranding';
import { buildEventQrSvg, qrFileName } from '../../utils/events/eventQrAsset';

/**
 * Sharing assets for one Your Day campaign, prepared by Premarket from the central brand (agents choose nothing): the
 * branded QR card (download as SVG for window cards, A-frames and flyers), the campaign link and a ready-to-send
 * message. Always the campaign's prop link (premarket.homes/prop…), never the full link (utils/useShortLinks.js).
 *
 *   tone="light"  on a white card (workspace, campaign report)
 *
 * `link` (optional): the campaign's buyer link when the caller already has it (the Your Day workspace gets it from
 * /me). It is then used as is and nothing is fetched; without it the prop link is looked up from `propertyId`.
 */
export default function EventSharePanel({ propertyId, address = '', brand = YOURDAY_BRANDING, className = '', link: knownLink = null }) {
  const number = useCampaignLink(knownLink ? null : propertyId);
  const link = knownLink || campaignLink(propertyId, number);
  const [status, setStatus] = useState(null); // null | 'link' | 'message' | 'downloaded' | 'blocked'

  const svg = useMemo(() => (link ? buildEventQrSvg({ url: link, address, brand }) : null), [link, address, brand]);
  const src = svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null;

  if (!brandAppliesTo(brand, 'qrCodes')) return null;

  const copy = async (what) => {
    if (!link) return;
    const text = what === 'message' ? sharingMessage({ address, link }, brand) : link;
    setStatus((await copyText(text)) ? what : 'blocked');
  };

  const download = () => {
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = qrFileName(address);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus('downloaded');
  };

  const c = brand.colors;
  const btnClass = 'inline-flex items-center justify-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

  return (
    <div className={`grid gap-5 sm:grid-cols-[minmax(0,13rem)_1fr] sm:items-start ${className}`} data-testid="event-share-panel">
      <div className="mx-auto w-full max-w-[13rem] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {src ? (
          // An <img> of our own SVG: identical to the download, and it can't run anything.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={`QR code for ${displayLink(link)}`} width={600} height={840} className="h-auto w-full" data-testid="event-qr-card" />
        ) : (
          <div className="flex aspect-[5/7] items-center justify-center text-sm text-slate-500" role="status">
            <LoaderCircle className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Preparing…
          </div>
        )}
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold" style={{ color: c.navy }}>Ready to share</p>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">
          Your branded Your Day QR code and link are prepared for you. Print the QR code on a window card or sign, or send the
          link by SMS or email.
        </p>
        <p className="mt-3 break-all rounded-xl bg-slate-50 px-3 py-2 text-sm font-medium" style={{ color: c.blueInk }} data-testid="event-share-link">
          {link ? displayLink(link) : 'Getting your campaign link…'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={download} disabled={!svg} className={`${btnClass} border-transparent text-white`} style={{ backgroundColor: c.navy, outlineColor: c.navy }}>
            <Download className="h-4 w-4" aria-hidden="true" /> Download QR code
          </button>
          <button type="button" onClick={() => copy('link')} disabled={!link} className={`${btnClass} border-slate-300 bg-white`} style={{ color: c.navy, outlineColor: c.navy }}>
            {status === 'link' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />} Copy link
          </button>
          <button type="button" onClick={() => copy('message')} disabled={!link} className={`${btnClass} border-slate-300 bg-white`} style={{ color: c.navy, outlineColor: c.navy }}>
            {status === 'message' ? <Check className="h-4 w-4" aria-hidden="true" /> : <MessageSquareText className="h-4 w-4" aria-hidden="true" />} Copy message
          </button>
        </div>
        <p className="mt-2 min-h-[1.25rem] text-xs text-slate-600" role="status" aria-live="polite">
          {status === 'link' && 'Link copied.'}
          {status === 'message' && 'Message copied, ready to paste into an SMS or email.'}
          {status === 'downloaded' && 'QR code downloaded.'}
          {status === 'blocked' && link && `Your browser blocked copying. The link is ${displayLink(link)}.`}
        </p>
      </div>
    </div>
  );
}
