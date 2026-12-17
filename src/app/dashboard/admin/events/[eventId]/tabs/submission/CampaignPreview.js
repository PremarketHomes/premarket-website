'use client';

import { useState } from 'react';
import { BedDouble, Bath, Car, Mail, ImageOff } from 'lucide-react';
import EventBrandLockup from '../../../../../../components/property-page/EventBrandLockup';
import PremarketBadge from '../../../../../../components/property-page/PremarketBadge';
import { YOURDAY_BRANDING, showConceptNotice } from '../../../../../../utils/events/yourdayBranding';
import { formatMoney } from '../../../../../../utils/events/yourday';
import { PRICE_OPINION_STEP } from '../../../../../../utils/priceOpinionStep';
import { btn, Panel, Loading } from '../../../ui';
import { rangeFor, currencyFor, formatAddress, safeImageUrl } from '../../../submissionReview';

/**
 * What buyers will see, from the review form as it stands (saved or not): the Your Day campaign page in the central
 * branding (utils/events/yourdayBranding.js), first photos, headline, address, rooms and the opinion slider's ENDPOINTS.
 * The price basis itself is never shown, exactly as on the buyer page. Imported text is rendered as text only.
 */
export default function CampaignPreview({ form, brand = YOURDAY_BRANDING }) {
  const country = form.country === 'NZ' ? 'NZ' : 'AU';
  const currency = currencyFor(country);
  const c = brand.colors;
  const photos = form.photos.filter((p) => p.include).slice(0, 3);
  const address = formatAddress(form.address, country);
  const range = rangeFor(form.priceAmount);
  const facts = [
    [BedDouble, form.bedrooms, 'bedrooms'],
    [Bath, form.bathrooms, 'bathrooms'],
    [Car, form.carSpaces, 'parking spaces'],
  ].filter(([, v]) => v !== '' && v !== null && v !== undefined);
  const hero = safeImageUrl(photos[0]?.url);

  return (
    <figure className="m-0" data-testid="campaign-preview">
      <div className="rounded-xl border border-slate-200 overflow-hidden bg-white shadow-sm">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
          <EventBrandLockup brand={brand} className="min-w-0" />
          <PremarketBadge variant="subtle" className="shrink-0" />
        </div>
        <p className="px-4 py-1.5 text-[11px] leading-snug text-slate-600 border-b" style={{ backgroundColor: c.mist, borderColor: c.mistBorder }}>
          <span className="font-semibold" style={{ color: c.navy }}>{brand.templates.campaignBadge}</span>
          {showConceptNotice(brand) && <span> · {brand.buyerConceptNotice}</span>}
        </p>

        <div className="relative aspect-[16/10] bg-slate-100">
          {hero
            ? <img src={hero} alt={`Cover photo of ${address || 'the property'}`} className="absolute inset-0 w-full h-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
            : <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs text-slate-500"><ImageOff className="w-5 h-5" aria-hidden="true" />No photo included</span>}
        </div>
        {photos.length > 1 && (
          <div className="grid grid-cols-2 gap-1 p-1 bg-white">
            {photos.slice(1).map((p, i) => {
              const src = safeImageUrl(p.url);
              return src
                ? <img key={p.key || p.url} src={src} alt={`Photo ${i + 2}`} className="w-full h-20 object-cover rounded" loading="lazy" referrerPolicy="no-referrer" />
                : <span key={p.key || p.url} className="h-20 rounded bg-slate-100" />;
            })}
          </div>
        )}

        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: c.blueInk }}>{brand.templates.buyerPageEyebrow}</p>
          <p className="mt-1 text-base font-semibold leading-snug" style={{ color: c.ink }}>{form.headline || <span className="text-slate-400 font-normal">No headline</span>}</p>
          <p className="mt-1 text-sm text-slate-600">{address || <span className="text-slate-400">Address not set</span>}</p>
          {facts.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700" aria-label="Rooms">
              {facts.map(([Icon, v, name]) => (
                <li key={name} className="inline-flex items-center gap-1.5"><Icon className="w-4 h-4 text-slate-400" aria-hidden="true" /><span className="tabular-nums">{v}</span><span className="sr-only">{name}</span></li>
              ))}
            </ul>
          )}

          <div className="mt-4 rounded-lg border p-3" style={{ borderColor: c.mistBorder, backgroundColor: c.mist }}>
            <p className="text-xs font-semibold" style={{ color: c.ink }}>What do you think it’s worth?</p>
            {range ? (
              <>
                <div className="relative mt-3 h-1.5 rounded-full" style={{ backgroundColor: c.navy }} aria-hidden="true">
                  <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-white border-2" style={{ borderColor: c.navy }} />
                </div>
                <p className="mt-2 flex justify-between text-xs font-semibold tabular-nums" style={{ color: c.blueInk }} data-testid="preview-range">
                  <span>{formatMoney(range.min, currency)}</span>
                  <span>{formatMoney(range.max, currency)}</span>
                </p>
              </>
            ) : <p className="mt-2 text-xs text-slate-500">The slider range appears once a price basis is entered.</p>}
            <span className="mt-3 flex justify-center rounded-lg px-3 py-2 text-sm font-semibold" style={{ backgroundColor: c.navy, color: c.white }}>Share your price opinion</span>
          </div>
        </div>
      </div>
      <figcaption className="mt-2 text-[11px] text-slate-500 leading-relaxed">
        Preview only. Buyers see the slider endpoints (basis ± 25%, in {formatMoney(PRICE_OPINION_STEP, currency)} steps), never the price basis itself.
      </figcaption>
    </figure>
  );
}

/** The campaign-ready email, as the server would render it, in a sandboxed frame (no scripts, no same-origin access). */
export function EmailPreview({ api, sid }) {
  const [state, setState] = useState({ loading: false, data: null, error: null });
  const [showText, setShowText] = useState(false);
  const load = async () => {
    setState({ loading: true, data: null, error: null });
    try {
      setState({ loading: false, data: await api.submissionEmailPreview(sid), error: null });
    } catch (err) {
      setState({ loading: false, data: null, error: err?.message || 'Could not load the preview.' });
    }
  };
  const { data } = state;
  return (
    <Panel
      title="Campaign-ready email"
      description="Sent to the agent once, when the campaign is created. On staging it is recorded in the outbox only, never sent."
      right={<button type="button" onClick={load} disabled={state.loading} className={btn.small}><Mail className="w-3.5 h-3.5" aria-hidden="true" />{data ? 'Refresh preview' : 'Preview email'}</button>}
    >
      {state.loading ? <Loading /> : state.error ? <p className="text-sm text-red-700" role="alert">{state.error}</p> : !data ? (
        <p className="text-xs text-slate-500">Preview the email the agent will receive, with their links, QR code and sharing instructions.</p>
      ) : (
        <div>
          <p className="text-xs text-slate-500">Subject</p>
          <p className="text-sm font-medium text-slate-900 break-words">{data.subject}</p>
          <div className="mt-3 flex gap-1" role="group" aria-label="Email version">
            <button type="button" aria-pressed={!showText} onClick={() => setShowText(false)} className={`px-2.5 py-1 rounded-md text-xs font-medium ${!showText ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>HTML</button>
            <button type="button" aria-pressed={showText} onClick={() => setShowText(true)} className={`px-2.5 py-1 rounded-md text-xs font-medium ${showText ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>Plain text</button>
          </div>
          {showText
            ? <pre className="mt-3 max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800">{data.text}</pre>
            : <iframe title="Campaign-ready email preview" sandbox="" srcDoc={data.html || ''} className="mt-3 w-full h-[32rem] rounded-lg border border-slate-200 bg-white" />}
        </div>
      )}
    </Panel>
  );
}
