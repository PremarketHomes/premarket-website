// @vitest-environment jsdom
// The campaign address step for a New Zealand campaign (country="NZ"): New Zealand suggestions and lookups only, a
// New Zealand manual form (suburb, town / city, region, 4-digit postcode), and a value that carries city + country.
// Crafted Google data (see nz-compat-address.test.js: the live mapping is UNVERIFIED). Fictional addresses.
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
const { NZ_REGIONS } = await import('../../src/app/utils/propertyAddress');

const h = React.createElement;
const c = (types, long, short = long) => ({ types, long_name: long, short_name: short });
const PONSONBY = {
  address_components: [
    c(['street_number'], '12'), c(['route'], 'Example Street'), c(['political', 'sublocality', 'sublocality_level_1'], 'Ponsonby'),
    c(['locality', 'political'], 'Auckland'), c(['administrative_area_level_1', 'political'], 'Auckland', 'AUK'),
    c(['country', 'political'], 'New Zealand', 'NZ'), c(['postal_code'], '1011'),
  ],
  formatted_address: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', place_id: 'pid-nz',
  geometry: { location: { lat: () => -36.85, lng: () => 174.75 } },
};

let requests;
beforeEach(() => {
  requests = [];
  window.google = { maps: { Geocoder: class { geocode(req, cb) { requests.push(req); cb([{ geometry: { location: { lat: () => -43.53, lng: () => 172.6 } } }], 'OK'); } } } };
});
afterEach(() => { cleanup(); delete window.google; });

let last;
function Harness({ initial = { valid: false }, original = null }) {
  const [v, setV] = React.useState(initial);
  return h(AddressField, { mapsLoaded: true, value: v, original, country: 'NZ', onChange: (x) => { last = x; setV(x); } });
}

describe('New Zealand address field', () => {
  it('suggestions are restricted to New Zealand', () => {
    render(h(Harness));
    expect(g.options).toEqual({ componentRestrictions: { country: 'nz' }, types: ['address'], fields: ['address_components', 'formatted_address', 'geometry', 'place_id'] });
  });
  it('a picked Auckland address: Google’s text, suburb, town / city, full region name, country NZ', async () => {
    last = null;
    render(h(Harness));
    fireEvent.change(screen.getByPlaceholderText('12 Example Street, Ponsonby, Auckland'), { target: { value: '12 Example' } });
    g.place = PONSONBY;
    await act(async () => { await g.fire(); });
    expect(last).toEqual({
      valid: true, formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', address: 'Ponsonby, Auckland, New Zealand',
      location: { latitude: -36.85, longitude: 174.75 }, locationSource: 'google-place',
      unitNumber: '', streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011', country: 'NZ',
      addressSource: 'google', googlePlaceId: 'pid-nz', needsConfirmation: false,
    });
    expect(requests).toEqual([]);
  });
  it('adding a unit keeps the building and puts the unit before the street number', async () => {
    render(h(Harness));
    fireEvent.change(screen.getByPlaceholderText('12 Example Street, Ponsonby, Auckland'), { target: { value: '12 Example' } });
    g.place = PONSONBY;
    await act(async () => { await g.fire(); });
    const unit = screen.getByLabelText(/Unit \/ apartment/);
    fireEvent.change(unit, { target: { value: '3' } });
    await act(async () => { fireEvent.blur(unit); });
    expect(last).toMatchObject({ formattedAddress: '3/12 Example Street, Ponsonby, Auckland 1011, New Zealand', unitNumber: '3', city: 'Auckland', country: 'NZ', location: { latitude: -36.85, longitude: 174.75 } });
    expect(requests).toEqual([]);
  });
  it('manual entry: Region (16 New Zealand regions), Town / city, 4-digit postcode; looked up in New Zealand', async () => {
    last = null;
    render(h(Harness));
    fireEvent.click(screen.getByText(/Enter it manually/));
    expect(screen.queryByLabelText('State')).toBeNull();
    expect([...screen.getByLabelText('Region').querySelectorAll('option')].map((o) => o.value)).toEqual(['', ...NZ_REGIONS]);
    expect(screen.getByLabelText('Postcode').getAttribute('maxLength')).toBe('4');
    for (const [label, v] of Object.entries({ 'Unit / flat (optional)': '2', 'Street number': '15', 'Street name': 'Example Road', 'Suburb (optional)': 'Riccarton', 'Town / city': 'Christchurch', Region: 'Canterbury', Postcode: '8011' })) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
    }
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(requests).toEqual([{ address: '15 Example Road, Riccarton, Christchurch 8011, New Zealand', componentRestrictions: { country: 'NZ' } }]);
    expect(last).toMatchObject({
      valid: true, formattedAddress: '2/15 Example Road, Riccarton, Christchurch 8011, New Zealand', address: 'Riccarton, Christchurch, New Zealand',
      unitNumber: '2', streetNumber: '15', suburb: 'Riccarton', city: 'Christchurch', state: 'Canterbury', postcode: '8011', country: 'NZ', addressSource: 'manual', locationSource: 'geocoded',
    });
  });
  it('manual entry: an Australian state or postcode shape is refused with New Zealand messages', async () => {
    last = null;
    render(h(Harness));
    fireEvent.click(screen.getByText(/Enter it manually/));
    for (const [label, v] of Object.entries({ 'Street number': '15', 'Street name': 'Example Road', Postcode: '80' })) fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(screen.getByText('Choose the region.')).toBeTruthy();
    expect(screen.getByText('Enter the town or city.')).toBeTruthy();
    expect(screen.getByText('Enter the 4-digit postcode.')).toBeTruthy();
    expect(last).toBeNull();
  });
  it('an existing New Zealand campaign loads with its stored parts and country', () => {
    const v = addressFromProperty({ country: 'NZ', formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', address: 'Ponsonby, Auckland, New Zealand', state: 'Auckland', location: { latitude: -36.85, longitude: 174.75 } });
    expect(v).toMatchObject({ valid: true, streetNumber: '12', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011', country: 'NZ', addressSource: 'existing' });
    render(h(Harness, { initial: v, original: v }));
    expect(screen.getByTestId('address-selected').textContent).toContain('12 Example Street, Ponsonby, Auckland 1011, New Zealand');
  });
});
