// @vitest-environment jsdom
// The campaign address step for an Australian campaign must stay byte-for-byte identical when New Zealand support is
// added. Recorded from origin/main (a4b027a) BEFORE any New Zealand change; asserted with toEqual (never
// toMatchObject), so an extra key (e.g. `country`) in what the field hands the page fails here. Fictional addresses.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';

const g = vi.hoisted(() => ({ place: null, fire: null, options: null }));
vi.mock('@react-google-maps/api', async () => {
  const R = await import('react');
  return {
    Autocomplete: ({ children, onLoad, onPlaceChanged, options }) => {
      R.useEffect(() => { onLoad?.({ getPlace: () => g.place }); }, []);
      g.fire = onPlaceChanged; g.options = options;
      return children;
    },
  };
});
const { default: AddressField, addressFromProperty } = await import('../../src/app/components/AddressField');

const h = React.createElement;
const comps = (o) => Object.entries(o).map(([type, v]) => ({ types: [type], long_name: v, short_name: v }));
const place = (c, formatted, lat = -28.0447, lng = 153.4364) => ({ address_components: comps(c), formatted_address: formatted, place_id: 'pid', geometry: { location: { lat: () => lat, lng: () => lng } } });
const HOUSE = place({ street_number: '12', route: 'Smith Street', locality: 'Testville', administrative_area_level_1: 'QLD', postal_code: '4226', country: 'AU' }, '12 Smith St, Testville QLD 4226, Australia', -28.07, 153.38);

let requests;
beforeEach(() => {
  requests = [];
  window.google = { maps: { Geocoder: class { geocode(req, cb) { requests.push(req); cb([{ geometry: { location: { lat: () => -28.05, lng: () => 153.44 } } }], 'OK'); } } } };
});
afterEach(() => { cleanup(); delete window.google; });

let last;
function Harness({ initial = { valid: false }, original = null, extra = {} }) {
  const [v, setV] = React.useState(initial);
  return h(AddressField, { mapsLoaded: true, value: v, original, onChange: (x) => { last = x; setV(x); }, ...extra });
}

describe('AU address field: unchanged', () => {
  it('Google suggestions: Australia only, same fields', () => {
    render(h(Harness));
    expect(g.options).toEqual({ componentRestrictions: { country: 'au' }, types: ['address'], fields: ['address_components', 'formatted_address', 'geometry', 'place_id'] });
    expect(screen.getByPlaceholderText('123 Main Street, Sydney NSW')).toBeTruthy();
  });
  it('a picked house: exactly the same value handed to the page (no country key)', async () => {
    last = null;
    render(h(Harness));
    fireEvent.change(screen.getByPlaceholderText('123 Main Street, Sydney NSW'), { target: { value: '7/12 Smith' } });
    g.place = HOUSE;
    await act(async () => { await g.fire(); });
    expect(last).toEqual({
      valid: true, formattedAddress: '7/12 Smith St, Testville QLD 4226, Australia', address: 'Testville QLD Australia',
      location: { latitude: -28.07, longitude: 153.38 }, locationSource: 'google-place',
      unitNumber: '7', streetNumber: '12', streetName: 'Smith Street', suburb: 'Testville', state: 'QLD', postcode: '4226',
      addressSource: 'google', googlePlaceId: 'pid', needsConfirmation: false,
    });
    expect(requests).toEqual([]);
  });
  it('manual entry: same form, same geocoder requests, same value', async () => {
    last = null;
    render(h(Harness));
    fireEvent.click(screen.getByText(/Enter it manually/));
    expect([...screen.getByLabelText('State').querySelectorAll('option')].map((o) => o.value)).toEqual(['', 'ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA']);
    expect(screen.getByLabelText('Postcode').getAttribute('maxLength')).toBe('4');
    expect(screen.getByLabelText('Suburb').getAttribute('placeholder')).toBe('e.g. Mermaid Beach');
    for (const [label, v] of Object.entries({ 'Street number': '1', 'Street name': 'New Estate Road', Suburb: 'Testville', State: 'QLD', Postcode: '4218' })) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
    }
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(requests).toEqual([{ address: '1 New Estate Road, Testville QLD 4218, Australia', componentRestrictions: { country: 'AU' } }]);
    expect(last).toEqual({
      valid: true, formattedAddress: '1 New Estate Road, Testville QLD 4218, Australia', address: 'Testville QLD Australia',
      location: { latitude: -28.05, longitude: 153.44 }, locationSource: 'geocoded',
      unitNumber: '', streetNumber: '1', streetName: 'New Estate Road', suburb: 'Testville', state: 'QLD', postcode: '4218',
      addressSource: 'manual', googlePlaceId: null, needsConfirmation: false,
    });
  });
  it('an existing campaign loads exactly as before', () => {
    expect(addressFromProperty({ formattedAddress: '2311 Example Hwy, Testville QLD 4218, Australia', address: 'Testville QLD Australia', location: { latitude: -28, longitude: 153 } })).toEqual({
      formattedAddress: '2311 Example Hwy, Testville QLD 4218, Australia', address: 'Testville QLD Australia', location: { latitude: -28, longitude: 153 }, locationSource: 'existing',
      unitNumber: '', streetNumber: '2311', streetName: 'Example Hwy', suburb: 'Testville', state: 'QLD', postcode: '4218',
      addressSource: 'existing', googlePlaceId: null, valid: true, needsConfirmation: false,
    });
  });
});
