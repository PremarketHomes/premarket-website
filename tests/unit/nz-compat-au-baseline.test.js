// Australian behaviour must stay byte-for-byte identical when New Zealand support is added.
// These expectations were recorded from origin/main (a4b027a) BEFORE any New Zealand change, and are asserted with
// toEqual / toBe (never toMatchObject), so an extra key or a changed character in any AU output fails here.
// Fictional addresses, people and numbers only.
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: {} }));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS' } }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({}) }));

const addr = await import('../../src/app/utils/propertyAddress');
const phone = await import('../../src/app/utils/phone');
const { normalizePhone, contactKey } = await import('../../src/app/api/v1/contactComputation');
const { separateOpinions, brisbaneDay } = await import('../../src/app/api/services/opinionPrivacy');
const { toPublicCampaign, suburbLine } = await import('../../src/app/api/services/publicCampaign');
const { publicAddress } = await import('../../src/app/api/services/openHomePilot');
const { sanitizePropertyInput, editFormView } = await import('../../src/app/api/services/managedCampaignService');
const { formatCurrency, formatPrice, formatPriceShort } = await import('../../src/app/utils/formatters');

const comps = (o) => Object.entries(o).map(([type, v]) => ({ types: [type], long_name: v, short_name: v }));
const place = (c, formatted, lat = -28.0447, lng = 153.4364) => ({
  address_components: comps(c), formatted_address: formatted, place_id: `pid-${formatted.length}`,
  geometry: { location: { lat: () => lat, lng: () => lng } },
});
// Realistic Google shape: long and short names differ for the state and country.
const realistic = {
  address_components: [
    { types: ['subpremise'], long_name: '12', short_name: '12' },
    { types: ['street_number'], long_name: '45', short_name: '45' },
    { types: ['route'], long_name: 'Example Parade', short_name: 'Example Pde' },
    { types: ['locality', 'political'], long_name: 'Testville', short_name: 'Testville' },
    { types: ['administrative_area_level_2', 'political'], long_name: 'Gold Coast City', short_name: 'Gold Coast' },
    { types: ['administrative_area_level_1', 'political'], long_name: 'Queensland', short_name: 'QLD' },
    { types: ['country', 'political'], long_name: 'Australia', short_name: 'AU' },
    { types: ['postal_code'], long_name: '4218', short_name: '4218' },
  ],
  formatted_address: '12/45 Example Pde, Testville QLD 4218, Australia', place_id: 'pid-real',
  geometry: { location: { lat: () => -28.01, lng: () => 153.42 } },
};
const TESTVILLE = { route: 'Example Highway', locality: 'Testville', administrative_area_level_1: 'QLD', postal_code: '4218', country: 'AU' };
const building = place({ street_number: '2311', ...TESTVILLE }, '2311 Example Hwy, Testville QLD 4218, Australia');
const omitCountry = ({ country, ...rest }) => rest; // reconcileSelection parts gain `country` (documented); nothing else may change

describe('AU addresses: unchanged', () => {
  it('parseGooglePlace', () => {
    expect(addr.parseGooglePlace(realistic)).toEqual({
      unitNumber: '12', streetNumber: '45', streetName: 'Example Parade', suburb: 'Testville', state: 'QLD', postcode: '4218',
      country: 'AU', formatted: '12/45 Example Pde, Testville QLD 4218, Australia', placeId: 'pid-real', location: { latitude: -28.01, longitude: 153.42 },
    });
    // sublocality / postal_town fallbacks, state truncated to 3 characters
    expect(addr.parseGooglePlace(place({ street_number: '9', route: 'Lane Street', sublocality: 'Inner Testville', administrative_area_level_1: 'Victoria', postal_code: '3000' }, '9 Lane St, Inner Testville VIC 3000, Australia')))
      .toEqual({ unitNumber: '', streetNumber: '9', streetName: 'Lane Street', suburb: 'Inner Testville', state: 'VIC', postcode: '3000', country: '', formatted: '9 Lane St, Inner Testville VIC 3000, Australia', placeId: 'pid-46', location: { latitude: -28.0447, longitude: 153.4364 } });
  });
  it('reconcileSelection (parts compared without the new country key)', () => {
    const kept = addr.reconcileSelection({ typed: '7/2311 Example Highway, Testville', place: building });
    expect(omitCountry(kept.parts)).toEqual({ unitNumber: '7', streetNumber: '2311', streetName: 'Example Highway', suburb: 'Testville', state: 'QLD', postcode: '4218' });
    expect([kept.conflict, kept.keptUnit, kept.incomplete]).toEqual([null, '7', false]);
    expect(addr.displayAddressFor(kept.parts, kept.google)).toBe('7/2311 Example Hwy, Testville QLD 4218, Australia');

    const reversed = addr.reconcileSelection({ typed: '7/2311 Example Highway', place: place({ subpremise: '2311', street_number: '7', ...TESTVILLE }, '2311/7 Example Hwy, Testville QLD 4218, Australia') });
    expect(reversed.conflict).toEqual({ kind: 'reversed', typed: { unitNumber: '7', streetNumber: '2311' }, google: { unitNumber: '2311', streetNumber: '7' } });

    const street = addr.reconcileSelection({ typed: '7/2311 Example Hwy', place: place({ ...TESTVILLE }, 'Example Hwy, Testville QLD, Australia') });
    expect(street.incomplete).toBe(true);
    expect(omitCountry(street.parts)).toEqual({ unitNumber: '7', streetNumber: '2311', streetName: 'Example Highway', suburb: 'Testville', state: 'QLD', postcode: '4218' });
  });
  it('composeAddress, areaLine, displayAddressFor', () => {
    expect(addr.composeAddress({ unitNumber: '7', streetNumber: '2311', streetName: 'Example Highway', suburb: 'Testville', state: 'QLD', postcode: '4218' }))
      .toBe('7/2311 Example Highway, Testville QLD 4218, Australia');
    expect(addr.composeAddress({ streetNumber: '12', streetName: 'Smith Street', suburb: 'Robina', state: 'QLD', postcode: '4226' })).toBe('12 Smith Street, Robina QLD 4226, Australia');
    expect(addr.composeAddress({})).toBe('Australia');
    expect(addr.areaLine({ suburb: 'Testville', state: 'QLD' })).toBe('Testville QLD Australia');
    expect(addr.areaLine({})).toBe('Australia');
    const g = addr.parseGooglePlace(building);
    expect(addr.displayAddressFor({ ...g, unitNumber: '3B' }, g)).toBe('3B/2311 Example Hwy, Testville QLD 4218, Australia');
    expect(addr.displayAddressFor({ ...g, streetNumber: '2313' }, g)).toBe('2313 Example Highway, Testville QLD 4218, Australia');
  });
  it('validateAddressParts: identical parts (no new keys) and messages', () => {
    expect(addr.validateAddressParts({ unitNumber: '3B', streetNumber: '9-13', streetName: 'Example Drive', suburb: 'Testville', state: 'nsw', postcode: '2487' }))
      .toEqual({ ok: true, parts: { unitNumber: '3B', streetNumber: '9-13', streetName: 'Example Drive', suburb: 'Testville', state: 'NSW', postcode: '2487' }, errors: {} });
    expect(addr.validateAddressParts({ streetNumber: '1', streetName: 'Example St', suburb: 'Testville', state: 'Queensland', postcode: '4000' }))
      .toEqual({ ok: false, parts: { unitNumber: '', streetNumber: '1', streetName: 'Example St', suburb: 'Testville', state: 'QUE', postcode: '4000' }, errors: { state: 'Choose the state.' } });
    expect(addr.validateAddressParts({ unitNumber: '7/8', streetNumber: '', streetName: '1', suburb: '', state: 'XX', postcode: '42' }).errors).toEqual({
      unitNumber: 'Use letters and numbers only (e.g. 7 or 3B).', streetNumber: 'Enter the street number (e.g. 2311, 12A or 9-13).', streetName: 'Enter the street name.',
      suburb: 'Enter the suburb.', state: 'Choose the state.', postcode: 'Enter the 4-digit postcode.',
    });
    // a New Zealand-looking input is still an invalid AU address when no country is given
    expect(addr.validateAddressParts({ streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', state: 'Auckland', postcode: '1011' }).errors).toEqual({ state: 'Choose the state.' });
    expect(addr.AU_STATES).toEqual(['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA']);
  });
  it('partsFromDisplayAddress, displayAddressMatchesParts, addressMateriallyChanged', () => {
    expect(addr.partsFromDisplayAddress('7/2311 Example Hwy, Testville QLD 4218, Australia'))
      .toEqual({ unitNumber: '7', streetNumber: '2311', streetName: 'Example Hwy', suburb: 'Testville', state: 'QLD', postcode: '4218' });
    expect(addr.partsFromDisplayAddress('12 Example Street, Ponsonby, Auckland 1011, New Zealand'))
      .toEqual({ unitNumber: '', streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', state: '', postcode: '' });
    expect(addr.partsFromDisplayAddress('')).toEqual({ unitNumber: '', streetNumber: '', streetName: '', suburb: '', state: '', postcode: '' });
    const parts = { unitNumber: '7', streetNumber: '2311', streetName: 'Example Highway', suburb: 'Testville', state: 'QLD', postcode: '4218' };
    expect(addr.displayAddressMatchesParts('7/2311 Example Highway, Testville QLD 4218, Australia', parts)).toBe(true);
    expect(addr.displayAddressMatchesParts('2311/7 Example Hwy, Testville QLD 4218, Australia', parts)).toBe(false);
    expect(addr.addressMateriallyChanged(parts, { ...parts, unitNumber: '8', streetName: 'Example Hwy' })).toBe(false);
    expect(addr.addressMateriallyChanged(parts, { ...parts, postcode: '4217' })).toBe(true);
  });
});

describe('AU phone numbers: unchanged', () => {
  it.each([
    ['0412345678', '+61412345678'], ['0412 345 678', '+61412345678'], ['412345678', '+61412345678'], ['61412345678', '+61412345678'],
    ['+61412345678', '+61412345678'], ['+61 412 345 678', '+61412345678'], ['0061412345678', '+61412345678'], ['(04) 1234-5678', '+61412345678'],
    ['+61755551234', '+61755551234'], ['0755551234', null], ['02 9876 5432', null], ['0298765432', null], ['0212345678', null],
    ['+14155550100', '+14155550100'], ['+447700900123', '+447700900123'], ['', null], [null, null], ['abc', null], ['+61 4', null],
  ])('normalizeE164(%j) -> %j', (raw, out) => {
    expect(phone.normalizeE164(raw)).toBe(out);
  });
  it.each([
    ['+61412345678', '+61 412 345 678'], ['0412345678', '+61 412 345 678'], ['+61755551234', '+61 755 551 234'],
    ['+14155550100', '+14155550100'], ['', ''], [null, ''], ['nonsense', 'nonsense'],
  ])('formatDisplayPhone(%j) -> %j', (raw, out) => {
    expect(phone.formatDisplayPhone(raw)).toBe(out);
  });
  it.each([
    ['+61412345678', '0412345678'], ['61412345678', '0412345678'], ['0412 345 678', '0412345678'], ['(07) 5555-1234', '0755551234'],
    ['+447700900123', '+447700900123'], ['0061412345678', '0061412345678'], ['', null], [null, null],
  ])('contacts normalizePhone(%j) -> %j', (raw, out) => {
    expect(normalizePhone(raw)).toBe(out);
  });
  it('contactKey', () => {
    expect(contactKey('', '+61 412 345 678')).toBe('phone_0412345678');
    expect(contactKey('Pat@Example.com', '0412345678')).toBe('pat@example.com');
  });
});

describe('AU report days: unchanged (Brisbane, UTC+10, no daylight saving)', () => {
  const op = (id, o) => ({ id, type: 'opinion', ...o });
  it('brisbaneDay', () => {
    expect(brisbaneDay('2026-11-09T15:30:00Z')).toBe('2026-11-10');
    expect(brisbaneDay('2026-11-09T13:59:59Z')).toBe('2026-11-09');
    expect(brisbaneDay('2026-11-09T14:00:00Z')).toBe('2026-11-10');
    expect(brisbaneDay({ _seconds: Date.parse('2027-04-03T14:30:00Z') / 1000 })).toBe('2027-04-04');
    expect(brisbaneDay(null)).toBeNull();
  });
  it('separateOpinions: registration days and weekly buckets', () => {
    const docs = [
      op('r1', { serious: true, offerAmount: 900000, createdAt: '2026-11-08T14:30:00Z', buyerName: 'Pat Example' }), // Mon 9 Nov 00:30 Brisbane
      op('p1', { offerAmount: 800000, createdAt: '2026-11-08T13:30:00Z' }), // Sun 8 Nov 23:30 Brisbane
      op('p2', { offerAmount: 850000, createdAt: '2026-11-09T02:00:00Z' }),
      op('p3', { offerAmount: 950000, createdAt: '2026-11-15T13:59:00Z' }), // Sun 15 Nov 23:59 Brisbane
      op('p4', { offerAmount: 990000, createdAt: '2026-11-15T14:01:00Z' }), // Mon 16 Nov 00:01 Brisbane
    ];
    const r = separateOpinions(docs, { withIdentity: false });
    expect(r.registrations.map((x) => x.registeredOn)).toEqual(['2026-11-09']);
    expect(r.summary.weekly).toEqual([
      { weekOf: '2026-11-02', count: 1, median: null },
      { weekOf: '2026-11-09', count: 3, median: 900000 },
      { weekOf: '2026-11-16', count: 1, median: null },
    ]);
  });
});

describe('AU public views and money: unchanged', () => {
  const DOC = {
    title: 'Family home', formattedAddress: '12 Example Street, Testville QLD 4000, Australia', address: 'Testville QLD Australia', price: '1250000',
    streetNumber: '12', streetName: 'Example Street', suburb: 'Testville', state: 'QLD', postcode: '4000', location: { latitude: -27.1, longitude: 153.1 },
    clientName: 'Vendor', managedByUid: 'm1', showSuburbOnly: false, userId: 'u1', imageUrls: ['https://x.test/a.jpg'],
  };
  it('toPublicCampaign / suburbLine / publicAddress', () => {
    expect(toPublicCampaign('p1', DOC)).toEqual({
      id: 'p1', title: 'Family home', price: '1250000', imageUrls: ['https://x.test/a.jpg'], userId: 'u1', showSuburbOnly: false,
      address: 'Testville QLD Australia', formattedAddress: '12 Example Street, Testville QLD 4000, Australia', location: { latitude: -27.1, longitude: 153.1 },
    });
    expect(suburbLine({ formattedAddress: '4/21 Main Rd, Testville QLD 4000, Australia' })).toBe('Testville QLD 4000');
    expect(suburbLine({ address: 'Testville QLD Australia' })).toBe('Testville QLD Australia');
    expect(publicAddress({ formattedAddress: '23 Esplanade, Testville QLD 4208, Australia' })).toEqual({ street: '23 Esplanade', suburb: 'Testville QLD 4208' });
    expect(publicAddress({ showSuburbOnly: true, formattedAddress: '5 Secret St, Testville QLD 4226, Australia', address: 'Testville QLD Australia' })).toEqual({ street: 'Testville QLD', suburb: '' });
  });
  it('sanitizePropertyInput / editFormView: no country or currency keys for an Australian campaign', () => {
    const input = {
      address: 'Testville QLD Australia', formattedAddress: '7/2311 Example Highway, Testville QLD 4218, Australia', price: '$1,250,000',
      unitNumber: '7', streetNumber: '2311', streetName: 'Example Highway', suburb: 'Testville', state: 'QLD', postcode: '4218',
      addressSource: 'google', googlePlaceId: 'pid', locationSource: 'google-place', location: { latitude: -28, longitude: 153.4 },
      bedrooms: '3', bathrooms: '2', carSpaces: '1', title: 'Home', propertyType: 1, features: ['Pool'],
    };
    expect(sanitizePropertyInput(input)).toEqual({
      address: 'Testville QLD Australia', formattedAddress: '7/2311 Example Highway, Testville QLD 4218, Australia',
      unitNumber: '7', streetNumber: '2311', streetName: 'Example Highway', suburb: 'Testville', state: 'QLD', postcode: '4218',
      addressSource: 'google', googlePlaceId: 'pid', locationSource: 'google-place',
      bathrooms: 2, bedrooms: 3, carSpaces: 1, description: '', imageUrls: [], features: ['Pool'], location: { latitude: -28, longitude: 153.4 },
      price: '1250000', squareFootage: '', title: 'Home', propertyType: 1, listingStatus: 'premarket', showSuburbOnly: false,
    });
    expect(editFormView(DOC)).toEqual({
      userId: 'u1', title: 'Family home', price: '1250000', imageUrls: ['https://x.test/a.jpg'], showSuburbOnly: false,
      formattedAddress: '12 Example Street, Testville QLD 4000, Australia', address: 'Testville QLD Australia',
      streetNumber: '12', streetName: 'Example Street', suburb: 'Testville', state: 'QLD', postcode: '4000', location: { latitude: -27.1, longitude: 153.1 },
    });
  });
  it('formatters', () => {
    expect(formatCurrency(1250000)).toBe('$1,250,000');
    expect(formatCurrency(null)).toBe('--');
    expect(formatPrice('1250000')).toBe('$1,250,000');
    expect(formatPriceShort(1250000)).toBe('$1.3M');
  });
});
