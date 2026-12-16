'use client';

// The campaign address step (create and edit, every role). Google Places ASSISTS; it never blocks a real address:
//   - pick a suggestion: ordinary addresses are done in one step, exactly as before;
//   - an optional Unit / apartment number can be added to any picked address; a unit typed before picking a
//     building-level suggestion is kept (never silently dropped);
//   - if the suggestion conflicts with what was typed (e.g. Google's "2311/7" for a typed "7/2311"), the person chooses;
//   - "Can't find the correct address? Enter it manually" accepts any valid Australian address;
//   - the building's coordinates are kept separately from the confirmed display address: they come from the picked
//     place, or are looked up again (Google geocoder, falling back to the suburb) only when the building changes.
// `country` ('AU' default, or 'NZ') is the campaign's country, chosen explicitly by the page. Australia: exactly as
// before. New Zealand: suggestions and lookups in New Zealand only, and manual entry with suburb, town / city, region
// (full name) and 4-digit postcode; the value handed to the page then carries `city` and `country: 'NZ'`.
// Rules: src/app/utils/propertyAddress.js. Server-side checks: managedCampaignService / propertyAddressService.
import { useEffect, useRef, useState } from 'react';
import { Autocomplete } from '@react-google-maps/api';
import { MapPin, AlertTriangle, PencilLine, Search } from 'lucide-react';
import {
  AU_STATES, NZ_REGIONS, areaLine, composeAddress, displayAddressFor, partsFromDisplayAddress, reconcileSelection,
  validateAddressParts, addressMateriallyChanged,
} from '../utils/propertyAddress';
import { countryOf, normalizeCountry } from '../utils/campaignCountry';

const EMPTY_PARTS = { unitNumber: '', streetNumber: '', streetName: '', suburb: '', state: '', postcode: '' };
const EMPTY_NZ_PARTS = { ...EMPTY_PARTS, city: '' };

/** The address value for an existing campaign (edit page). */
export function addressFromProperty(p = {}) {
  if (countryOf(p) === 'NZ') return nzAddressFromProperty(p);
  const parsed = partsFromDisplayAddress(p.formattedAddress || '');
  const pick = (k) => (typeof p[k] === 'string' && p[k] ? p[k] : parsed[k] || '');
  const parts = { unitNumber: pick('unitNumber'), streetNumber: pick('streetNumber'), streetName: pick('streetName'), suburb: pick('suburb'), state: pick('state'), postcode: pick('postcode') };
  return {
    formattedAddress: p.formattedAddress || '',
    address: p.address || areaLine(parts),
    location: p.location || null,
    locationSource: p.locationSource || (p.location ? 'existing' : 'none'),
    ...parts,
    addressSource: p.addressSource || 'existing',
    googlePlaceId: p.googlePlaceId || null,
    valid: !!p.formattedAddress,
    needsConfirmation: false,
  };
}

// A New Zealand campaign's saved address: its stored parts, else read from its display address.
function nzAddressFromProperty(p) {
  const parsed = partsFromDisplayAddress(p.formattedAddress || '', { country: 'NZ' });
  const pick = (k) => (typeof p[k] === 'string' && p[k] ? p[k] : parsed[k] || '');
  const parts = {
    unitNumber: pick('unitNumber'), streetNumber: pick('streetNumber'), streetName: pick('streetName'), suburb: pick('suburb'),
    city: pick('city'), state: pick('state'), postcode: pick('postcode'), country: 'NZ',
  };
  return {
    formattedAddress: p.formattedAddress || '',
    address: p.address || areaLine(parts),
    location: p.location || null,
    locationSource: p.locationSource || (p.location ? 'existing' : 'none'),
    ...parts,
    addressSource: p.addressSource || 'existing',
    googlePlaceId: p.googlePlaceId || null,
    valid: !!p.formattedAddress,
    needsConfirmation: false,
  };
}

/**
 * Coordinates for a building with the Maps JS geocoder already loaded for Places: the building, else its suburb.
 * Best effort and never a blocker: if the geocoder is unavailable or refuses (e.g. not enabled for the key), the
 * address is still saved exactly as entered, just without a map pin. Only a definite "no results" for BOTH the
 * building and the suburb asks the person to check the suburb and postcode.
 * New Zealand parts (`country: 'NZ'`) are looked up in New Zealand only.
 */
export async function geocodeParts(parts, maps = typeof window !== 'undefined' ? window.google?.maps : null) {
  const geocoder = maps?.Geocoder ? new maps.Geocoder() : null;
  if (!geocoder) return { location: null, source: 'none' };
  const nz = normalizeCountry(parts?.country) === 'NZ';
  const run = (address) => new Promise((resolve) => {
    try {
      geocoder.geocode({ address, componentRestrictions: { country: nz ? 'NZ' : 'AU' } }, (results, status) => {
        const loc = status === 'OK' && results?.[0]?.geometry?.location;
        resolve({ status, location: loc ? { latitude: loc.lat(), longitude: loc.lng() } : null });
      });
    } catch { resolve({ status: 'ERROR', location: null }); }
  });
  const nzArea = () => [parts.suburb && parts.suburb !== parts.city ? parts.suburb : '', [parts.city, parts.postcode].filter(Boolean).join(' '), 'New Zealand'].filter(Boolean).join(', ');
  const building = await run(nz
    ? `${parts.streetNumber} ${parts.streetName}, ${nzArea()}`
    : `${parts.streetNumber} ${parts.streetName}, ${parts.suburb} ${parts.state} ${parts.postcode}, Australia`);
  if (building.location) return { location: building.location, source: 'geocoded' };
  if (building.status !== 'ZERO_RESULTS') return { location: null, source: 'none' };
  const suburb = await run(nz ? nzArea() : `${parts.suburb} ${parts.state} ${parts.postcode}, Australia`);
  if (suburb.location) return { location: suburb.location, source: 'suburb' };
  return { location: null, source: suburb.status === 'ZERO_RESULTS' ? 'not-found' : 'none' };
}

const inputCls = 'w-full px-3 py-3 rounded-md border border-stone-300 bg-white focus:border-[#e38100] focus:ring-1 focus:ring-[#e38100]/30 outline-none transition-colors text-stone-900 text-base';
const linkCls = 'inline-flex items-center gap-1.5 text-sm font-medium text-[#b45f00] hover:text-[#e38100] underline-offset-2 hover:underline';

export default function AddressField({ mapsLoaded, value, onChange, idPrefix = 'address', original = null, country = 'AU' }) {
  const nz = normalizeCountry(country) === 'NZ';
  const countryOpt = { country: nz ? 'NZ' : 'AU' };
  const emptyParts = nz ? EMPTY_NZ_PARTS : EMPTY_PARTS;
  // New Zealand parts carry their town / city and country; Australian parts are exactly as before.
  const nzExtra = (src) => (nz ? { city: src?.city || '', country: 'NZ' } : {});
  const autocompleteRef = useRef(null);
  // An existing campaign's saved address (edit page): its coordinates are reused while the building stays the same.
  const baseline = useRef(original || (value && value.addressSource === 'existing' ? value : null));
  const valueRef = useRef(value); valueRef.current = value;   // latest value, also after an await
  const [typed, setTyped] = useState('');
  const typedRef = useRef(''); typedRef.current = typed;
  const [mode, setMode] = useState(value?.formattedAddress ? 'selected' : 'search');
  const [google, setGoogle] = useState(null);      // the parsed place last picked
  const [conflict, setConflict] = useState(null);
  const [keptUnit, setKeptUnit] = useState(null);
  const [manual, setManual] = useState({ ...emptyParts });
  const [manualErrors, setManualErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const emit = (next) => {
    const merged = { ...valueRef.current, ...next };
    valueRef.current = merged;
    onChange?.(merged);
  };

  // An address set from outside (an imported listing; an existing campaign loading on the edit page) shows as selected.
  useEffect(() => {
    if (!baseline.current && value?.addressSource === 'existing' && value.formattedAddress) baseline.current = value;
    if (value?.valid && value.formattedAddress) setMode((m) => (m === 'search' ? 'selected' : m));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.formattedAddress]);

  // Coordinates for `parts`: kept when the building is unchanged (only the unit differs), otherwise looked up again.
  const locationFor = async (parts, { pickedLocation = null, pickedStreetNumber = null } = {}) => {
    if (pickedLocation && parts.streetNumber === pickedStreetNumber) return { location: pickedLocation, source: 'google-place' };
    const base = baseline.current;
    if (base?.location && base.streetNumber && !addressMateriallyChanged(base, parts)) return { location: base.location, source: base.locationSource || 'existing' };
    const cur = valueRef.current;
    if (cur?.valid && cur.location && cur.streetNumber && !addressMateriallyChanged(cur, parts)) return { location: cur.location, source: cur.locationSource || 'existing' };
    return geocodeParts(parts);
  };

  const commit = async (parts, { source, googleRef = null, pickedLocation = null }) => {
    setBusy(true);
    const loc = await locationFor(parts, { pickedLocation, pickedStreetNumber: googleRef?.streetNumber ?? null });
    setBusy(false);
    if (loc.source === 'not-found') {
      setNotice({ tone: 'error', text: 'We couldn’t find that suburb and postcode. Please check them.' });
      emit({ valid: false });
      return false;
    }
    setNotice(loc.source === 'suburb'
      ? { tone: 'info', text: 'We couldn’t pin the exact building, so the map shows the suburb. The address itself is saved exactly as entered.' }
      : loc.source === 'none'
        ? { tone: 'info', text: 'We couldn’t check the map location just now. The address is saved exactly as entered; the map will be hidden.' }
        : null);
    emit({
      formattedAddress: googleRef ? displayAddressFor(parts, googleRef) : composeAddress(parts),
      address: areaLine(parts),
      location: loc.location,
      locationSource: loc.source,
      ...parts,
      addressSource: source,
      googlePlaceId: googleRef?.placeId || null,
      valid: true,
      needsConfirmation: false,
    });
    return true;
  };

  const handlePlaceChanged = async () => {
    const place = autocompleteRef.current?.getPlace?.();
    if (!place || !place.address_components) return; // Enter pressed without choosing a suggestion
    const r = reconcileSelection({ typed: typedRef.current, place, ...countryOpt });
    setGoogle(r.google);
    setKeptUnit(r.keptUnit);
    if (r.incomplete) {
      // A street or suburb, not a street address: carry over what we know and let them finish it.
      setManual({ ...emptyParts, ...r.parts });
      setMode('manual');
      setNotice({ tone: 'info', text: 'That suggestion isn’t a full street address. Please complete it below.' });
      emit({ valid: false, needsConfirmation: false });
      return;
    }
    if (r.conflict) {
      setMode('selected');
      setConflict(r.conflict);
      emit({ formattedAddress: '', valid: false, needsConfirmation: true });
      return;
    }
    setConflict(null);
    const check = validateAddressParts(r.parts, countryOpt);
    if (!check.ok) {
      // Rare: Google left something out (e.g. no postcode). Finish it in the manual form, prefilled.
      setManual({ ...emptyParts, ...r.parts });
      setManualErrors(check.errors);
      setMode('manual');
      setNotice({ tone: 'info', text: 'Google’s suggestion is missing part of the address. Please complete it below.' });
      emit({ valid: false, needsConfirmation: false });
      return;
    }
    setMode('selected');
    await commit(check.parts, { source: 'google', googleRef: r.google, pickedLocation: r.google.location });
  };

  const chooseConflict = async (which) => {
    const c = conflict; const g = google;
    if (!c || !g) return;
    const chosen = which === 'typed' ? c.typed : c.google;
    setConflict(null);
    await commit({ unitNumber: chosen.unitNumber, streetNumber: chosen.streetNumber, streetName: g.streetName, suburb: g.suburb, state: g.state, postcode: g.postcode, ...nzExtra(g) },
      { source: which === 'typed' ? 'google-corrected' : 'google', googleRef: g, pickedLocation: g.location });
  };

  const setUnit = (unit) => {
    const cur = valueRef.current;
    const parts = { unitNumber: unit.trim(), streetNumber: cur.streetNumber, streetName: cur.streetName, suburb: cur.suburb, state: cur.state, postcode: cur.postcode, ...nzExtra(cur) };
    const check = validateAddressParts(parts, countryOpt);
    if (check.errors.unitNumber) { setNotice({ tone: 'error', text: check.errors.unitNumber }); return; }
    if (!check.ok) {
      // An older saved address we can't fully read (e.g. no suburb or postcode): finish it in the manual form.
      setManual({ ...emptyParts, ...check.parts });
      setManualErrors(check.errors);
      setMode('manual');
      setNotice({ tone: 'info', text: 'Please check the rest of the address below.' });
      return;
    }
    setNotice(null);
    setKeptUnit(null);
    // A unit never moves the building: same coordinates, new display address.
    emit({
      unitNumber: check.parts.unitNumber,
      formattedAddress: google && cur.addressSource?.startsWith('google') ? displayAddressFor(check.parts, google) : composeAddress(check.parts),
      addressSource: cur.addressSource === 'existing' ? 'existing-edited' : cur.addressSource,
    });
  };

  const openManual = () => {
    if (valueRef.current?.needsConfirmation) emit({ needsConfirmation: false });
    const value = valueRef.current;
    setManual({ ...emptyParts, ...(value?.streetNumber || value?.suburb ? {
      unitNumber: value.unitNumber || '', streetNumber: value.streetNumber || '', streetName: value.streetName || '',
      suburb: value.suburb || '', state: value.state || '', postcode: value.postcode || '', ...(nz ? { city: value.city || '' } : {}),
    } : (() => { const t = partsFromDisplayAddress(typed, countryOpt); return { ...t, streetName: t.streetName.split(',')[0] }; })()) });
    setManualErrors({});
    setConflict(null);
    setMode('manual');
  };

  const confirmManual = async (e) => {
    e?.preventDefault?.();
    const check = validateAddressParts(manual, countryOpt);
    setManualErrors(check.errors);
    if (!check.ok) return;
    const ok = await commit(check.parts, { source: 'manual' });
    if (ok) setMode('selected');
  };

  useEffect(() => { if (mode === 'search') setNotice(null); }, [mode]);

  return (
    <div data-testid="address-field">
      {mode === 'search' && (
        <>
          {mapsLoaded ? (
            <Autocomplete
              onLoad={(ref) => (autocompleteRef.current = ref)}
              onPlaceChanged={handlePlaceChanged}
              options={nz
                ? { componentRestrictions: { country: 'nz' }, types: ['address'], fields: ['address_components', 'formatted_address', 'geometry', 'place_id'] }
                : { componentRestrictions: { country: 'au' }, types: ['address'], fields: ['address_components', 'formatted_address', 'geometry', 'place_id'] }}
            >
              <div className="relative">
                <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
                <input
                  id={`${idPrefix}-search`}
                  type="text"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={nz ? '12 Example Street, Ponsonby, Auckland' : '123 Main Street, Sydney NSW'}
                  autoComplete="off"
                  className="w-full pl-12 pr-4 py-4 rounded-md border border-stone-300 bg-white focus:border-[#e38100] focus:ring-1 focus:ring-[#e38100]/30 outline-none transition-colors text-stone-900 text-base"
                />
              </div>
            </Autocomplete>
          ) : (
            <div className="relative">
              <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-300" />
              <input type="text" placeholder="Loading address search..." disabled className="w-full pl-12 pr-4 py-4 rounded-md border border-stone-200 bg-stone-50 text-stone-400 text-lg" />
            </div>
          )}
          <button type="button" onClick={openManual} className={`${linkCls} mt-3`}>
            <PencilLine className="w-4 h-4" /> Can’t find the correct address? Enter it manually
          </button>
          {value?.valid && value.formattedAddress && (
            <p className="mt-3 text-sm text-stone-600">
              Current address: <span className="text-stone-800">{value.formattedAddress}</span>{' '}
              <button type="button" onClick={() => setMode('selected')} className={linkCls}>Keep it</button>
            </p>
          )}
        </>
      )}

      {mode === 'selected' && conflict && (
        <div role="alert" className="p-4 rounded-md border border-amber-300 bg-amber-50">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertTriangle className="w-4 h-4" /> Please confirm the address</p>
          <p className="mt-1 text-sm text-amber-900">
            Google’s suggestion doesn’t match what you typed. Which is correct?
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {['typed', 'google'].map((which) => {
              const v = conflict[which];
              const label = composeAddress({ ...v, streetName: google?.streetName, suburb: google?.suburb, state: google?.state, postcode: google?.postcode, ...nzExtra(google) });
              return (
                <button key={which} type="button" onClick={() => chooseConflict(which)} disabled={busy}
                  className="text-left p-3 rounded-md border border-stone-300 bg-white hover:border-[#e38100] disabled:opacity-50">
                  <span className="block text-xs font-semibold uppercase tracking-wide text-stone-500">{which === 'typed' ? 'What you typed' : 'Google’s suggestion'}</span>
                  <span className="block text-sm text-stone-900 mt-0.5">{label}</span>
                </button>
              );
            })}
          </div>
          <button type="button" onClick={openManual} className={`${linkCls} mt-3`}><PencilLine className="w-4 h-4" /> Neither: enter it manually</button>
        </div>
      )}

      {mode === 'selected' && !conflict && value?.formattedAddress && (
        <div className="p-4 bg-stone-100/60 rounded-md border border-stone-200">
          <p className="text-sm text-stone-800" data-testid="address-selected"><strong>Selected:</strong> {value.formattedAddress}</p>
          {keptUnit && <p className="mt-1 text-xs text-stone-600">We kept unit {keptUnit} from what you typed. Google’s suggestion didn’t include it.</p>}
          {value.streetNumber && (
            <div className="mt-3 flex items-center gap-3">
              <label htmlFor={`${idPrefix}-unit`} className="text-sm text-stone-600 whitespace-nowrap">Unit / apartment <span className="text-stone-400">(optional)</span></label>
              <input id={`${idPrefix}-unit`} type="text" inputMode="text" maxLength={8} defaultValue={value.unitNumber || ''} key={`${value.streetNumber}-${value.unitNumber || ''}`}
                onBlur={(e) => { if (e.target.value.trim() !== (value.unitNumber || '')) setUnit(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                placeholder="e.g. 7"
                className="w-24 px-3 py-2 rounded-md border border-stone-300 bg-white focus:border-[#e38100] focus:ring-1 focus:ring-[#e38100]/30 outline-none text-stone-900 text-base" />
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
            <button type="button" onClick={() => { setTyped(''); setMode('search'); }} className={linkCls}><Search className="w-4 h-4" /> Change address</button>
            <button type="button" onClick={openManual} className={linkCls}><PencilLine className="w-4 h-4" /> Edit address manually</button>
          </div>
        </div>
      )}

      {mode === 'manual' && (
        <form onSubmit={confirmManual} noValidate className="p-4 rounded-md border border-stone-200 bg-white" data-testid="address-manual">
          <p className="text-sm font-medium text-stone-800 mb-3">Enter the property address</p>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
            {(nz ? [
              ['unitNumber', 'Unit / flat (optional)', 'sm:col-span-2', 'e.g. 2'],
              ['streetNumber', 'Street number', 'sm:col-span-2', 'e.g. 15'],
              ['streetName', 'Street name', 'col-span-2 sm:col-span-6', 'e.g. Ponsonby Road'],
              ['suburb', 'Suburb (optional)', 'col-span-2 sm:col-span-3', 'e.g. Ponsonby'],
              ['city', 'Town / city', 'col-span-2 sm:col-span-3', 'e.g. Auckland'],
            ] : [
              ['unitNumber', 'Unit / apt (optional)', 'sm:col-span-2', 'e.g. 7'],
              ['streetNumber', 'Street number', 'sm:col-span-2', 'e.g. 2311'],
              ['streetName', 'Street name', 'col-span-2 sm:col-span-6', 'e.g. Gold Coast Highway'],
              ['suburb', 'Suburb', 'col-span-2 sm:col-span-3', 'e.g. Mermaid Beach'],
            ]).map(([key, label, span, ph]) => (
              <div key={key} className={span}>
                <label htmlFor={`${idPrefix}-${key}`} className="block text-xs font-medium text-stone-600 mb-1">{label}</label>
                <input id={`${idPrefix}-${key}`} type="text" value={manual[key]} placeholder={ph}
                  onChange={(e) => setManual((m) => ({ ...m, [key]: e.target.value }))}
                  aria-invalid={!!manualErrors[key]} className={inputCls} />
                {manualErrors[key] && <p className="mt-1 text-xs text-red-600">{manualErrors[key]}</p>}
              </div>
            ))}
            <div className={nz ? 'col-span-2 sm:col-span-4' : 'sm:col-span-1'}>
              <label htmlFor={`${idPrefix}-state`} className="block text-xs font-medium text-stone-600 mb-1">{nz ? 'Region' : 'State'}</label>
              <select id={`${idPrefix}-state`} value={manual.state} onChange={(e) => setManual((m) => ({ ...m, state: e.target.value }))} aria-invalid={!!manualErrors.state} className={inputCls}>
                <option value="">—</option>
                {(nz ? NZ_REGIONS : AU_STATES).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {manualErrors.state && <p className="mt-1 text-xs text-red-600">{manualErrors.state}</p>}
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`${idPrefix}-postcode`} className="block text-xs font-medium text-stone-600 mb-1">Postcode</label>
              <input id={`${idPrefix}-postcode`} type="text" inputMode="numeric" maxLength={4} value={manual.postcode} placeholder={nz ? 'e.g. 1011' : 'e.g. 4218'}
                onChange={(e) => setManual((m) => ({ ...m, postcode: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                aria-invalid={!!manualErrors.postcode} className={inputCls} />
              {manualErrors.postcode && <p className="mt-1 text-xs text-red-600">{manualErrors.postcode}</p>}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-md bg-stone-900 text-white text-sm font-medium hover:bg-stone-800 disabled:opacity-50">
              {busy ? 'Checking…' : 'Use this address'}
            </button>
            {mapsLoaded && <button type="button" onClick={() => { setMode('search'); setTyped(''); }} className={linkCls}><Search className="w-4 h-4" /> Back to address search</button>}
          </div>
        </form>
      )}

      {notice && (
        <p className={`mt-3 text-sm ${notice.tone === 'error' ? 'text-red-600' : 'text-stone-600'}`} role={notice.tone === 'error' ? 'alert' : 'status'}>{notice.text}</p>
      )}
    </div>
  );
}
