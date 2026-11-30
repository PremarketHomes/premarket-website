// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';

// The campaign address step: Google suggestions assist; units, conflicts and manual entry are handled; coordinates are
// kept for the building and only looked up again when the building changes.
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
const MERMAID = { route: 'Gold Coast Highway', locality: 'Mermaid Beach', administrative_area_level_1: 'QLD', postal_code: '4218', country: 'AU' };
const BUILDING = place({ street_number: '2311', ...MERMAID }, '2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia');
const REVERSED = place({ subpremise: '2311', street_number: '7', ...MERMAID }, '2311/7 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia', -28.03, 153.43);
const HOUSE = place({ street_number: '12', route: 'Smith Street', locality: 'Robina', administrative_area_level_1: 'QLD', postal_code: '4226' }, '12 Smith St, Robina QLD 4226, Australia', -28.07, 153.38);
const LOC = { latitude: -28.0447, longitude: 153.4364 };
const JODI = '7/2311 Gold Coast Highway, Mermaid Beach QLD 4218, Australia';

// Geocoder stand-in: answers by address text; records what was asked.
let geocodeCalls; let geocodeAnswer;
function installGeocoder() {
  geocodeCalls = [];
  geocodeAnswer = () => ({ status: 'OK', location: { latitude: -28.0500, longitude: 153.4400 } });
  window.google = { maps: { Geocoder: class { geocode(req, cb) { geocodeCalls.push(req.address); const a = geocodeAnswer(req.address); cb(a.location ? [{ geometry: { location: { lat: () => a.location.latitude, lng: () => a.location.longitude } } }] : [], a.status); } } } };
}

let last;
function Harness({ initial = { valid: false }, original = null }) {
  const [v, setV] = React.useState(initial);
  return h(AddressField, { mapsLoaded: true, value: v, original, onChange: (x) => { last = x; setV(x); } });
}
const typeAndPick = async (text, p) => {
  fireEvent.change(screen.getByPlaceholderText('123 Main Street, Sydney NSW'), { target: { value: text } });
  g.place = p;
  await act(async () => { await g.fire(); });
};

beforeEach(() => { last = null; g.place = null; installGeocoder(); });
afterEach(() => { cleanup(); delete window.google; });

describe('picking a Google suggestion', () => {
  it('Australian street addresses only, and only the fields needed', () => {
    render(h(Harness));
    expect(g.options).toMatchObject({ componentRestrictions: { country: 'au' }, types: ['address'] });
    expect(g.options.fields).toEqual(expect.arrayContaining(['address_components', 'formatted_address', 'geometry', 'place_id']));
  });
  it('a standard house: one step, Google’s text, Google’s coordinates, postcode filled, no extra lookups', async () => {
    render(h(Harness));
    await typeAndPick('12 Smith', HOUSE);
    expect(screen.getByTestId('address-selected').textContent).toContain('12 Smith St, Robina QLD 4226, Australia');
    expect(last).toMatchObject({ valid: true, needsConfirmation: false, formattedAddress: '12 Smith St, Robina QLD 4226, Australia', address: 'Robina QLD Australia', postcode: '4226', location: { latitude: -28.07, longitude: 153.38 }, locationSource: 'google-place', addressSource: 'google' });
    expect(geocodeCalls).toEqual([]);
  });
  it('Mermaid Beach, building-only suggestion: unit 7 typed first is kept, building coordinates used', async () => {
    render(h(Harness));
    await typeAndPick('7/2311 Gold Coast Highway, Mermaid Beach', BUILDING);
    expect(last).toMatchObject({ valid: true, formattedAddress: '7/2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia', unitNumber: '7', streetNumber: '2311', postcode: '4218', location: LOC });
    expect(screen.getByText(/We kept unit 7 from what you typed/)).toBeTruthy();
    expect(geocodeCalls).toEqual([]);
  });
  it('reversed suggestion ("2311/7"): must be confirmed; choosing what was typed gives 7/2311 and re-finds the building', async () => {
    render(h(Harness));
    await typeAndPick('7/2311 Gold Coast Highway', REVERSED);
    expect(screen.getByText('Please confirm the address')).toBeTruthy();
    expect(last).toMatchObject({ valid: false, needsConfirmation: true });
    await act(async () => { fireEvent.click(screen.getByText('What you typed').closest('button')); });
    await waitFor(() => expect(last.valid).toBe(true));
    expect(last).toMatchObject({ formattedAddress: JODI, unitNumber: '7', streetNumber: '2311', addressSource: 'google-corrected', locationSource: 'geocoded', needsConfirmation: false });
    expect(geocodeCalls[0]).toBe('2311 Gold Coast Highway, Mermaid Beach QLD 4218, Australia'); // the building, not "7 Gold Coast Hwy"
  });
  it('adding an alphanumeric unit to a picked building keeps the coordinates', async () => {
    render(h(Harness));
    await typeAndPick('2311 Gold Coast', BUILDING);
    const unit = screen.getByLabelText(/Unit \/ apartment/);
    fireEvent.change(unit, { target: { value: '3B' } });
    await act(async () => { fireEvent.blur(unit); });
    expect(last).toMatchObject({ formattedAddress: '3B/2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia', unitNumber: '3B', location: LOC });
    expect(geocodeCalls).toEqual([]);
  });
  it('multiple apartments in one building: same coordinates, different addresses', async () => {
    const results = [];
    for (const u of ['1', '2']) {
      render(h(Harness));
      await typeAndPick(`${u}/2311 Gold Coast Hwy`, BUILDING);
      results.push(last);
      cleanup();
    }
    expect(results.map((r) => r.formattedAddress)).toEqual(['1/2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia', '2/2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia']);
    expect(results[0].location).toEqual(results[1].location);
  });
  it('a street-only suggestion opens the manual form, prefilled with what was typed', async () => {
    render(h(Harness));
    await typeAndPick('7/2311 Gold Coast Hwy', place({ ...MERMAID }, 'Gold Coast Hwy, Mermaid Beach QLD, Australia'));
    expect(screen.getByTestId('address-manual')).toBeTruthy();
    expect(screen.getByLabelText('Unit / apt (optional)').value).toBe('7');
    expect(screen.getByLabelText('Street number').value).toBe('2311');
    expect(last.valid).toBe(false);
  });
  it('LIVE Google data (30 Nov 2026): the reversed "2311/7" suggestion has no street number, so the manual form opens, prefilled with the typed 7/2311', async () => {
    // exactly what Google's place details returned for "2311/7 Gold Coast Highway, Mermaid Beach QLD, Australia"
    const live = {
      address_components: [
        { types: ['route'], long_name: 'Gold Coast Highway', short_name: 'Gold Coast Hwy' },
        { types: ['locality', 'political'], long_name: 'Mermaid Beach', short_name: 'Mermaid Beach' },
        { types: ['country', 'political'], long_name: 'Australia', short_name: 'AU' },
      ],
      formatted_address: 'Gold Coast Hwy, Mermaid Beach, Australia', place_id: 'live',
      geometry: { location: { lat: () => -28.0484067, lng: () => 153.4357116 } },
    };
    render(h(Harness));
    await typeAndPick('7/2311 Gold Coast Highway', live);
    expect(screen.getByTestId('address-manual')).toBeTruthy();
    expect(screen.getByLabelText('Unit / apt (optional)').value).toBe('7');
    expect(screen.getByLabelText('Street number').value).toBe('2311');
    expect(screen.getByLabelText('Street name').value).toBe('Gold Coast Highway');
    expect(screen.getByLabelText('Suburb').value).toBe('Mermaid Beach');
    expect(last).toMatchObject({ valid: false }); // the old code saved "Gold Coast Hwy, Mermaid Beach, Australia" here
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'QLD' } });
    fireEvent.change(screen.getByLabelText('Postcode'), { target: { value: '4218' } });
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(last).toMatchObject({ valid: true, formattedAddress: JODI, addressSource: 'manual', locationSource: 'geocoded' });
    expect(geocodeCalls[0]).toBe('2311 Gold Coast Highway, Mermaid Beach QLD 4218, Australia'); // the building, not the street point
  });
  it('Enter without choosing a suggestion does nothing', async () => {
    render(h(Harness));
    await typeAndPick('7/2311 Gold', { name: '7/2311 Gold' });
    expect(last).toBeNull();
  });
});

describe('manual entry (no suggestions)', () => {
  const fill = (vals) => { for (const [label, v] of Object.entries(vals)) fireEvent.change(screen.getByLabelText(label), { target: { value: v } }); };
  it('enters any valid address, composes it with the unit before the street number, finds the building', async () => {
    render(h(Harness));
    fireEvent.click(screen.getByText(/Can’t find the correct address\? Enter it manually/));
    fill({ 'Unit / apt (optional)': '7', 'Street number': '2311', 'Street name': 'Gold Coast Highway', Suburb: 'Mermaid Beach', State: 'QLD', Postcode: '4218' });
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(last).toMatchObject({ valid: true, formattedAddress: JODI, addressSource: 'manual', locationSource: 'geocoded', postcode: '4218' });
    expect(screen.getByTestId('address-selected').textContent).toContain(JODI);
  });
  it('shows what is wrong and saves nothing invalid', async () => {
    render(h(Harness));
    fireEvent.click(screen.getByText(/Enter it manually/));
    fill({ 'Street number': '2311', 'Street name': 'Gold Coast Highway', Suburb: 'Mermaid Beach', Postcode: '42' });
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(screen.getByText('Enter the 4-digit postcode.')).toBeTruthy();
    expect(screen.getByText('Choose the state.')).toBeTruthy();
    expect(last).toBeNull();
  });
  it('the building can’t be pinned: the suburb is used for the map, the address is saved as entered', async () => {
    geocodeAnswer = (a) => (/^\d/.test(a) ? { status: 'ZERO_RESULTS' } : { status: 'OK', location: { latitude: -28.04, longitude: 153.43 } });
    render(h(Harness));
    fireEvent.click(screen.getByText(/Enter it manually/));
    fill({ 'Street number': '1', 'Street name': 'New Estate Road', Suburb: 'Mermaid Beach', State: 'QLD', Postcode: '4218' });
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(last).toMatchObject({ valid: true, formattedAddress: '1 New Estate Road, Mermaid Beach QLD 4218, Australia', locationSource: 'suburb' });
    expect(screen.getByText(/the map shows the suburb/)).toBeTruthy();
  });
  it('neither the building nor the suburb exists: asks to check the suburb and postcode', async () => {
    geocodeAnswer = () => ({ status: 'ZERO_RESULTS' });
    render(h(Harness));
    fireEvent.click(screen.getByText(/Enter it manually/));
    fill({ 'Street number': '1', 'Street name': 'Nowhere Road', Suburb: 'Notasuburb', State: 'QLD', Postcode: '9999' });
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(screen.getByText(/couldn’t find that suburb and postcode/)).toBeTruthy();
    expect(last.valid).toBe(false);
  });
  it.each(['REQUEST_DENIED', 'OVER_QUERY_LIMIT', 'UNKNOWN_ERROR'])('the geocoder refuses (%s): never blocks; address saved as entered, map hidden, no suburb guess', async (status) => {
    geocodeAnswer = () => ({ status });
    render(h(Harness));
    fireEvent.click(screen.getByText(/Enter it manually/));
    fill({ 'Unit / apt (optional)': '7', 'Street number': '2311', 'Street name': 'Gold Coast Highway', Suburb: 'Mermaid Beach', State: 'QLD', Postcode: '4218' });
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(last).toMatchObject({ valid: true, formattedAddress: JODI, location: null, locationSource: 'none' });
    expect(geocodeCalls).toHaveLength(1); // no second (suburb) lookup after a refusal
    expect(screen.getByText(/saved exactly as entered; the map will be hidden/)).toBeTruthy();
  });
  it('the geocoder is unavailable: never blocks; address saved, map hidden', async () => {
    delete window.google;
    render(h(Harness));
    fireEvent.click(screen.getByText(/Enter it manually/));
    fill({ 'Street number': '12', 'Street name': 'Smith Street', Suburb: 'Robina', State: 'QLD', Postcode: '4226' });
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(last).toMatchObject({ valid: true, formattedAddress: '12 Smith Street, Robina QLD 4226, Australia', location: null, locationSource: 'none' });
  });
});

describe('editing an existing campaign (agent, BSO, office admin, team manager all use this)', () => {
  const existing = () => addressFromProperty({ formattedAddress: '2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia', address: 'Mermaid Beach QLD Australia', location: LOC });
  it('loads as selected, with the parts read from the saved address', () => {
    const v = existing();
    expect(v).toMatchObject({ valid: true, streetNumber: '2311', suburb: 'Mermaid Beach', postcode: '4218', addressSource: 'existing', location: LOC });
    render(h(Harness, { initial: v, original: v }));
    expect(screen.getByTestId('address-selected').textContent).toContain('2311 Gold Coast Hwy');
  });
  it('Jodi’s correction: add unit 7, keep the coordinates, no lookups', async () => {
    const v = existing();
    render(h(Harness, { initial: v, original: v }));
    const unit = screen.getByLabelText(/Unit \/ apartment/);
    fireEvent.change(unit, { target: { value: '7' } });
    await act(async () => { fireEvent.blur(unit); });
    expect(last).toMatchObject({ formattedAddress: '7/2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia', unitNumber: '7', location: LOC, addressSource: 'existing-edited' });
    expect(geocodeCalls).toEqual([]);
  });
  it('a manual edit of the unit only keeps the coordinates; a new street number finds the new building', async () => {
    const v = existing();
    render(h(Harness, { initial: v, original: v }));
    fireEvent.click(screen.getByText('Edit address manually'));
    expect(screen.getByLabelText('Street number').value).toBe('2311');
    fireEvent.change(screen.getByLabelText('Unit / apt (optional)'), { target: { value: '7' } });
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(last).toMatchObject({ formattedAddress: '7/2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia', location: LOC });
    expect(geocodeCalls).toEqual([]);

    fireEvent.click(screen.getByText('Edit address manually'));
    fireEvent.change(screen.getByLabelText('Street number'), { target: { value: '2313' } });
    await act(async () => { fireEvent.click(screen.getByText('Use this address')); });
    expect(geocodeCalls).toEqual(['2313 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia']);
    expect(last.location).toEqual({ latitude: -28.05, longitude: 153.44 });
  });
  it('an older saved address that can’t be fully read: adding a unit opens the manual form to finish it', async () => {
    const v = addressFromProperty({ formattedAddress: '110/9-13 Dianella Dr', address: 'Casuarina NSW Australia', location: LOC });
    render(h(Harness, { initial: v, original: v }));
    const unit = screen.getByLabelText(/Unit \/ apartment/);
    fireEvent.change(unit, { target: { value: '111' } });
    await act(async () => { fireEvent.blur(unit); });
    expect(screen.getByTestId('address-manual')).toBeTruthy();
    expect(screen.getByLabelText('Unit / apt (optional)').value).toBe('111');
    expect(screen.getByLabelText('Street number').value).toBe('9-13');
    expect(screen.getByText('Enter the suburb.')).toBeTruthy();
    expect(last).toBeNull(); // nothing changed until it is complete
  });
  it('"Change address" keeps the current address until a new one is chosen', async () => {
    const v = existing();
    render(h(Harness, { initial: v, original: v }));
    fireEvent.click(screen.getByText('Change address'));
    expect(screen.getByText(/Current address:/)).toBeTruthy();
    fireEvent.click(screen.getByText('Keep it'));
    expect(screen.getByTestId('address-selected')).toBeTruthy();
  });
});
