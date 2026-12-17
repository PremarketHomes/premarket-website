'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowDown, ImageOff } from 'lucide-react';
import { formatMoney } from '../../../../../../utils/events/yourday';
import { PRICE_OPINION_STEP } from '../../../../../../utils/priceOpinionStep';
import { input, label as labelClass } from '../../../ui';
import { PROPERTY_TYPES, PRICE_BASIS_SOURCES, rangeFor, currencyFor, movePhoto, safeImageUrl } from '../../../submissionReview';
import { TIME_ZONES, formatInZone, zoneForAddress } from '../../../timeZones';

/* The editable review (right-hand side of the review screen). Controlled: `form` / `setForm` live in the screen. */

function Section({ title, description, children }) {
  return (
    <fieldset className="border-t border-slate-100 pt-5 first:border-t-0 first:pt-0 min-w-0">
      <legend className="text-sm font-semibold text-slate-900 float-left w-full">{title}</legend>
      {description && <p className="clear-both pt-0.5 text-xs text-slate-500">{description}</p>}
      <div className="clear-both pt-3 space-y-3">{children}</div>
    </fieldset>
  );
}

function Field({ id, name, hint, error, className = '', children }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className="block text-xs font-medium text-slate-700">{name}</label>
      <div className="mt-1">{children}</div>
      {hint && <p id={`${id}-hint`} className="mt-1 text-[11px] text-slate-500">{hint}</p>}
      {error && <p className="mt-1 text-[11px] text-red-600" role="alert">{error}</p>}
    </div>
  );
}

function Check({ id, checked, onChange, children, hint, strong }) {
  return (
    <div className={`flex items-start gap-2.5 rounded-lg border p-3 ${checked ? 'border-emerald-200 bg-emerald-50/60' : strong ? 'border-amber-200 bg-amber-50/60' : 'border-slate-200'}`}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600" aria-describedby={hint ? `${id}-hint` : undefined} />
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium text-slate-900">{children}</label>
        {hint && <p id={`${id}-hint`} className="mt-0.5 text-[11px] text-slate-500">{hint}</p>}
      </div>
    </div>
  );
}

export default function ReviewForm({ form, setForm, extracted, readOnly = false }) {
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setAddr = (k) => (e) => setForm((f) => ({ ...f, address: { ...f.address, [k]: e.target.value } }));
  const text = (k, extra = {}) => ({ id: `rv-${k}`, value: form[k], onChange: (e) => set({ [k]: e.target.value, ...extra }), className: input });
  // Editing anything the auction confirmation covers clears it: the reviewer confirms what is on screen.
  const setAuction = (patch) => set({ ...patch, auctionConfirmed: false });
  const country = form.country === 'NZ' ? 'NZ' : 'AU';
  const currency = currencyFor(country);
  const range = rangeFor(form.priceAmount);
  const amountError = form.priceAmount !== '' && !(Number(form.priceAmount) > 0) ? 'Enter an amount above zero.' : null;

  // Photo reordering keeps keyboard focus on the button that was pressed, and says where the photo went.
  const [announce, setAnnounce] = useState('');
  const focusAfter = useRef(null);
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    const el = document.getElementById(`rv-photo-${target.key}-${target.dir}`);
    if (el && !el.disabled) el.focus();
    else document.getElementById(`rv-photo-${target.key}-${target.dir === 'up' ? 'down' : 'up'}`)?.focus();
  });
  const move = (index, delta) => {
    const photo = form.photos[index];
    const next = movePhoto(form.photos, index, delta);
    if (next === form.photos) return;
    focusAfter.current = { key: photo.key, dir: delta < 0 ? 'up' : 'down' };
    setAnnounce(`Photo moved to position ${index + delta + 1} of ${next.length}.`);
    set({ photos: next });
  };
  const included = form.photos.filter((p) => p.include).length;
  const coverKey = form.photos.find((p) => p.include)?.key;

  const published = extracted?.price?.display;
  const publishedAuction = extracted?.auction;

  return (
    <fieldset disabled={readOnly} className="space-y-6 min-w-0">
      <legend className="sr-only">Property review</legend>

      <Section title="Address" description="As it will appear on the campaign. The country must match the agent’s participation country.">
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
          <Field id="rv-unitNumber" name="Unit" className="sm:col-span-1"><input id="rv-unitNumber" value={form.address.unitNumber} onChange={setAddr('unitNumber')} className={input} /></Field>
          <Field id="rv-streetNumber" name="Number" className="sm:col-span-1"><input id="rv-streetNumber" value={form.address.streetNumber} onChange={setAddr('streetNumber')} className={input} /></Field>
          <Field id="rv-streetName" name="Street" className="col-span-2 sm:col-span-4"><input id="rv-streetName" value={form.address.streetName} onChange={setAddr('streetName')} className={input} autoComplete="off" /></Field>
          <Field id="rv-suburb" name="Suburb" className="col-span-2 sm:col-span-3"><input id="rv-suburb" value={form.address.suburb} onChange={setAddr('suburb')} className={input} /></Field>
          {country === 'NZ'
            ? <Field id="rv-city" name="City" className="sm:col-span-2"><input id="rv-city" value={form.address.city} onChange={setAddr('city')} className={input} /></Field>
            : <Field id="rv-state" name="State" className="sm:col-span-2"><input id="rv-state" value={form.address.state} onChange={setAddr('state')} className={input} maxLength={3} /></Field>}
          <Field id="rv-postcode" name="Postcode" className="sm:col-span-1"><input id="rv-postcode" value={form.address.postcode} onChange={setAddr('postcode')} className={input} inputMode="numeric" maxLength={4} /></Field>
          <Field id="rv-country" name="Country" className="col-span-2 sm:col-span-3">
            <select id="rv-country" value={form.country} onChange={(e) => setForm((f) => ({ ...f, country: e.target.value, auctionTimeZone: zoneForAddress(e.target.value, f.address.state), auctionConfirmed: false }))} className={input}>
              <option value="">Choose…</option>
              <option value="AU">Australia</option>
              <option value="NZ">New Zealand</option>
            </select>
          </Field>
        </div>
      </Section>

      <Section title="Property">
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
          <Field id="rv-propertyType" name="Property type" className="col-span-2 sm:col-span-3">
            <select id="rv-propertyType" value={form.propertyType} onChange={(e) => set({ propertyType: e.target.value })} className={input}>
              <option value="">Choose…</option>
              {PROPERTY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          {extracted?.propertyType && <p className="col-span-2 sm:col-span-3 self-end pb-2 text-[11px] text-slate-500">Published as “{extracted.propertyType}”</p>}
          <Field id="rv-bedrooms" name="Bedrooms"><input type="number" min={0} max={99} inputMode="numeric" {...text('bedrooms')} /></Field>
          <Field id="rv-bathrooms" name="Bathrooms"><input type="number" min={0} max={99} inputMode="numeric" {...text('bathrooms')} /></Field>
          <Field id="rv-carSpaces" name="Parking"><input type="number" min={0} max={99} inputMode="numeric" {...text('carSpaces')} /></Field>
          <Field id="rv-landSize" name="Land size" className="col-span-2 sm:col-span-2">
            <div className="flex gap-1.5">
              <input type="number" min={0} inputMode="decimal" {...text('landSize')} />
              <select aria-label="Land size unit" value={form.landUnit} onChange={(e) => set({ landUnit: e.target.value })} className={`${input} w-20 shrink-0`}>
                <option value="m²">m²</option>
                <option value="ha">ha</option>
              </select>
            </div>
          </Field>
          <Field id="rv-floorArea" name="Floor area (m²)" className="col-span-2 sm:col-span-1"><input type="number" min={0} inputMode="decimal" {...text('floorArea')} /></Field>
        </div>
      </Section>

      <Section title="Headline and description" description="Plain text only. Imported text is shown exactly as published: edit anything that should not appear on the campaign.">
        <Field id="rv-headline" name="Headline"><input maxLength={140} {...text('headline')} /></Field>
        <Field id="rv-description" name="Description" hint={`${form.description.length.toLocaleString('en-AU')} characters`}>
          <textarea rows={6} maxLength={6000} {...text('description')} className={`${input} resize-y`} aria-describedby="rv-description-hint" />
        </Field>
      </Section>

      <Section title="Photos" description={`${included} of ${form.photos.length} included. The first included photo is the cover. Use the arrows to change the order.`}>
        <p className="sr-only" aria-live="polite">{announce}</p>
        {form.photos.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 p-4 text-xs text-slate-500">No photos. Ask the agent for them with “Request information”.</p>
        ) : (
          <ol className="space-y-2" aria-label="Photos in campaign order">
            {form.photos.map((p, i) => {
              const src = safeImageUrl(p.url);
              const n = i + 1;
              return (
                <li key={p.key || p.url} className={`flex items-center gap-2 sm:gap-3 rounded-lg border p-2 ${p.include ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50'}`} data-testid="review-photo">
                  <span className="w-5 text-center text-xs font-semibold text-slate-500 tabular-nums">{n}</span>
                  {src
                    ? <img src={src} alt={`Photo ${n}`} className={`w-16 h-12 sm:w-20 sm:h-14 shrink-0 rounded object-cover ${p.include ? '' : 'opacity-40 grayscale'}`} loading="lazy" referrerPolicy="no-referrer" />
                    : <span className="w-16 h-12 sm:w-20 sm:h-14 shrink-0 rounded bg-slate-100 flex items-center justify-center" title="This link can’t be shown"><ImageOff className="w-4 h-4 text-slate-400" aria-hidden="true" /></span>}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] text-slate-500" title={p.url}>{p.url}</p>
                    {p.key === coverKey && <span className="mt-0.5 inline-flex rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">Cover</span>}
                    {!p.include && <span className="mt-0.5 inline-flex rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">Excluded</span>}
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 shrink-0">
                    <input type="checkbox" checked={p.include} onChange={(e) => set({ photos: form.photos.map((q) => (q.key === p.key ? { ...q, include: e.target.checked } : q)) })} aria-label={`Include photo ${n}`} className="h-4 w-4 accent-emerald-600" />
                    <span aria-hidden="true">Include</span>
                  </label>
                  <div className="flex shrink-0 flex-col sm:flex-row gap-1">
                    <button id={`rv-photo-${p.key}-up`} type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move photo ${n} up`} className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    <button id={`rv-photo-${p.key}-down`} type="button" onClick={() => move(i, 1)} disabled={i === form.photos.length - 1} aria-label={`Move photo ${n} down`} className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" aria-hidden="true" /></button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </Section>

      <Section title="Auction" description={publishedAuction?.display ? `Published: ${publishedAuction.display}${publishedAuction.at ? ` (${formatInZone(publishedAuction.at, publishedAuction.timeZone || form.auctionTimeZone)})` : ''}` : 'Nothing about an auction was imported.'}>
        <div role="radiogroup" aria-label="Is the property going to auction?" className="flex flex-wrap gap-4 text-sm text-slate-800">
          <label className="inline-flex items-center gap-2"><input type="radio" name="rv-auction" checked={!form.noAuction} onChange={() => setAuction({ noAuction: false })} className="accent-slate-900" />Auction</label>
          <label className="inline-flex items-center gap-2"><input type="radio" name="rv-auction" checked={form.noAuction} onChange={() => setAuction({ noAuction: true })} className="accent-slate-900" />No auction</label>
        </div>
        {!form.noAuction && (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
            <Field id="rv-auctionDate" name="Date" className="sm:col-span-2"><input id="rv-auctionDate" type="date" value={form.auctionDate} onChange={(e) => setAuction({ auctionDate: e.target.value })} className={input} /></Field>
            <Field id="rv-auctionTime" name="Time" className="sm:col-span-1"><input id="rv-auctionTime" type="time" value={form.auctionTime} onChange={(e) => setAuction({ auctionTime: e.target.value })} className={input} /></Field>
            <Field id="rv-auctionTimeZone" name="Time zone" className="col-span-2 sm:col-span-3">
              <select id="rv-auctionTimeZone" value={form.auctionTimeZone} onChange={(e) => setAuction({ auctionTimeZone: e.target.value })} className={input}>
                {TIME_ZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}
              </select>
            </Field>
            <Field id="rv-auctionVenue" name="Venue" className="col-span-2 sm:col-span-6"><input id="rv-auctionVenue" value={form.auctionVenue} onChange={(e) => setAuction({ auctionVenue: e.target.value })} className={input} placeholder="On site, or the auction rooms’ address" /></Field>
          </div>
        )}
        <Check id="rv-auctionConfirmed" checked={form.auctionConfirmed} onChange={(v) => set({ auctionConfirmed: v })} strong>
          {form.noAuction ? 'Confirmed: this property is not going to auction' : 'Auction date, time, time zone and venue confirmed'}
        </Check>
      </Section>

      <Section title="Price basis and opinion range" description="The basis sets the buyer slider (basis ± 25%). It is never shown to buyers. Choose where it came from: it is never inferred from the listing.">
        {published && <p className="text-xs text-slate-600">Published price: <span className="font-medium text-slate-900">“{published}”</span></p>}
        <div className="grid sm:grid-cols-2 gap-3">
          <Field id="rv-priceAmount" name={`Price basis (${currency === 'NZD' ? 'NZ$' : 'A$'})`} error={amountError}>
            <input id="rv-priceAmount" type="number" min={1} step={1000} inputMode="numeric" value={form.priceAmount} onChange={(e) => set({ priceAmount: e.target.value, rulesReviewed: false })} className={input} aria-invalid={!!amountError} />
          </Field>
          <Field id="rv-priceSource" name="Source">
            <select id="rv-priceSource" value={form.priceSource} onChange={(e) => set({ priceSource: e.target.value })} className={input}>
              <option value="">Choose…</option>
              {Object.entries(PRICE_BASIS_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
        <Field id="rv-priceNote" name={form.priceSource === 'other' ? 'Note (required for “Other”)' : 'Note (optional)'}>
          <textarea rows={2} maxLength={500} {...text('priceNote')} className={`${input} resize-y`} placeholder="For example: agent’s written estimate, email of 16 Feb (on file)" />
        </Field>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3" aria-live="polite">
          <p className={labelClass}>Buyer slider range</p>
          {range ? (
            <p className="mt-1 text-lg font-bold tabular-nums text-slate-900" data-testid="range-preview">{formatMoney(range.min, currency)} – {formatMoney(range.max, currency)}</p>
          ) : <p className="mt-1 text-xs text-slate-500">Enter a price basis to see the range.</p>}
          <p className="mt-1 text-[11px] text-slate-500">Basis − 25% to basis + 25%, rounded to {formatMoney(PRICE_OPINION_STEP, currency)} slider steps.</p>
        </div>
        <Check
          id="rv-rulesReviewed"
          checked={form.rulesReviewed}
          onChange={(v) => set({ rulesReviewed: v })}
          strong
          hint="Check the range is consistent with what may be indicated for this property under the price-indication rules where it is sold, and the auction rules if it is going to auction. Changing the basis clears this."
        >
          Range reviewed against the applicable price-indication and auction rules
        </Check>
      </Section>

      <Section title="Content reuse">
        <Check id="rv-contentRightsConfirmed" checked={form.contentRightsConfirmed} onChange={(v) => set({ contentRightsConfirmed: v })} strong>
          Confirmed: the agent or office has authorised Premarket to reuse this listing’s text and photos for the campaign
        </Check>
        <Field id="rv-contentRightsNote" name="How it was confirmed"><input maxLength={300} {...text('contentRightsNote')} placeholder="For example: office principal’s email of 16 Feb (on file)" /></Field>
      </Section>
    </fieldset>
  );
}
