import { describe, it, expect } from 'vitest';
import {
  parseTypedAddress, parseGooglePlace, composeAddress, displayAddressFor, reconcileSelection, validateAddressParts,
  addressMateriallyChanged, partsFromDisplayAddress, displayAddressMatchesParts, importedStreet, areaLine,
} from '../../src/app/utils/propertyAddress';

// A Google Places result shaped like the Maps JS API (lat/lng are functions).
const comps = (o) => Object.entries(o).map(([type, v]) => ({ types: [type], long_name: v, short_name: v }));
const place = (c, formatted, lat = -28.0447, lng = 153.4364) => ({
  address_components: comps(c), formatted_address: formatted, place_id: `pid-${formatted.length}`,
  geometry: { location: { lat: () => lat, lng: () => lng } },
});
const MERMAID = { route: 'Gold Coast Highway', locality: 'Mermaid Beach', administrative_area_level_1: 'QLD', postal_code: '4218', country: 'AU' };
const building = place({ street_number: '2311', ...MERMAID }, '2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia');
const reversed = place({ subpremise: '2311', street_number: '7', ...MERMAID }, '2311/7 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia', -28.03, 153.43);
const JODI = '7/2311 Gold Coast Highway, Mermaid Beach QLD 4218, Australia';

describe('what was typed', () => {
  it.each([
    ['7/2311 Gold Coast Highway, Mermaid Beach QLD 4218', '7', '2311'],
    ['Unit 7, 2311 Gold Coast Hwy', '7', '2311'],
    ['Unit 7 2311 Gold Coast Hwy', '7', '2311'],
    ['Apt 12/45 Smith St', '12', '45'],
    ['Apartment 12, 45 Smith St', '12', '45'],
    ['Townhouse 4, 9 Example Pl', '4', '9'],
    ['u7/2311 gold coast hwy', '7', '2311'],
    ['3B/45 Smith St', '3B', '45'],
    ['G01/88 Marine Pde', 'G01', '88'],
    ['110/9-13 Dianella Drive', '110', '9-13'],
    ['12A Smith Street', '', '12A'],
    ['2311 Gold Coast Highway', '', '2311'],
    ['Upper Coomera Road', '', ''],       // a word starting with "U" is not a unit
    ['Gold Coast Highway', '', ''],
  ])('%s -> unit %s, street number %s', (text, unit, streetNumber) => {
    expect(parseTypedAddress(text)).toMatchObject({ unit, streetNumber });
  });
});

describe('Google Places result', () => {
  it('reads unit, street number, street, suburb, state, postcode, place id and the building coordinates', () => {
    expect(parseGooglePlace(reversed)).toMatchObject({
      unitNumber: '2311', streetNumber: '7', streetName: 'Gold Coast Highway', suburb: 'Mermaid Beach', state: 'QLD', postcode: '4218',
      location: { latitude: -28.03, longitude: 153.43 },
    });
    expect(parseGooglePlace({}).location).toBeNull();
  });
});

describe('Mermaid Beach (Jodi Russell, 7/2311 Gold Coast Highway)', () => {
  it('building-only suggestion: the typed unit 7 is kept, in front of 2311, with the building coordinates', () => {
    const r = reconcileSelection({ typed: '7/2311 Gold Coast Highway, Mermaid Beach, Qld 4218', place: building });
    expect(r.conflict).toBeNull();
    expect(r.keptUnit).toBe('7');
    expect(r.parts).toMatchObject({ unitNumber: '7', streetNumber: '2311', postcode: '4218', suburb: 'Mermaid Beach', state: 'QLD' });
    expect(displayAddressFor(r.parts, r.google)).toBe('7/2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia');
    expect(r.google.location).toEqual({ latitude: -28.0447, longitude: 153.4364 });
  });
  it('reversed suggestion (Google "2311/7") is never accepted silently: it must be confirmed', () => {
    const r = reconcileSelection({ typed: '7/2311 Gold Coast Highway', place: reversed });
    expect(r.conflict).toEqual({ kind: 'reversed', typed: { unitNumber: '7', streetNumber: '2311' }, google: { unitNumber: '2311', streetNumber: '7' } });
    // choosing "what you typed" composes the correct address (unit before street number)
    expect(composeAddress({ ...r.parts, unitNumber: '7', streetNumber: '2311' })).toBe(JODI);
  });
  it('the corrected address validates and agrees with its parts; the reversed one does not', () => {
    const parts = { unitNumber: '7', streetNumber: '2311', streetName: 'Gold Coast Highway', suburb: 'Mermaid Beach', state: 'QLD', postcode: '4218' };
    expect(validateAddressParts(parts).ok).toBe(true);
    expect(displayAddressMatchesParts(JODI, parts)).toBe(true);
    expect(displayAddressMatchesParts('2311/7 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia', parts)).toBe(false);
    expect(displayAddressMatchesParts('2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia', parts)).toBe(false); // unit dropped
  });
});

describe('other conflicts and suggestions', () => {
  it('a different street number from the one typed must be confirmed', () => {
    const r = reconcileSelection({ typed: '2313 Gold Coast Highway', place: building });
    expect(r.conflict?.kind).toBe('street-number');
  });
  it('a different unit from the one typed must be confirmed', () => {
    const unit5 = place({ subpremise: '5', street_number: '2311', ...MERMAID }, '5/2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia');
    expect(reconcileSelection({ typed: '7/2311 Gold Coast Hwy', place: unit5 }).conflict?.kind).toBe('unit');
    expect(reconcileSelection({ typed: '5/2311 Gold Coast Hwy', place: unit5 }).conflict).toBeNull();
  });
  it('a street-only suggestion is incomplete (finished manually), carrying over what was typed', () => {
    const street = place({ ...MERMAID }, 'Gold Coast Hwy, Mermaid Beach QLD, Australia');
    const r = reconcileSelection({ typed: '7/2311 Gold Coast Hwy', place: street });
    expect(r.incomplete).toBe(true);
    expect(r.parts).toMatchObject({ unitNumber: '7', streetNumber: '2311', streetName: 'Gold Coast Highway' });
  });
  it('a standard house: Google’s own text is kept exactly (no extra step, no change for ordinary addresses)', () => {
    const house = place({ street_number: '12', route: 'Smith Street', locality: 'Robina', administrative_area_level_1: 'QLD', postal_code: '4226' }, '12 Smith St, Robina QLD 4226, Australia');
    const r = reconcileSelection({ typed: '12 Smith', place: house });
    expect(r.conflict).toBeNull();
    expect(r.keptUnit).toBeNull();
    expect(displayAddressFor(r.parts, r.google)).toBe('12 Smith St, Robina QLD 4226, Australia');
  });
  it('an apartment Google already knows (subpremise) is kept as Google wrote it', () => {
    const apt = place({ subpremise: '2401', street_number: '65', route: 'Varsity Parade', locality: 'Varsity Lakes', administrative_area_level_1: 'QLD', postal_code: '4227' }, '2401/65 Varsity Pde, Varsity Lakes QLD 4227, Australia');
    const r = reconcileSelection({ typed: '2401/65 Varsity', place: apt });
    expect(r.conflict).toBeNull();
    expect(displayAddressFor(r.parts, r.google)).toBe('2401/65 Varsity Pde, Varsity Lakes QLD 4227, Australia');
  });
  it('alphanumeric units and multiple apartments in the same building: different addresses, same building', () => {
    const g = parseGooglePlace(building);
    const a = displayAddressFor({ ...g, unitNumber: '3B' }, g);
    const b = displayAddressFor({ ...g, unitNumber: '4' }, g);
    expect(a).toBe('3B/2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia');
    expect(b).toBe('4/2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia');
    expect(addressMateriallyChanged({ ...g, unitNumber: '3B' }, { ...g, unitNumber: '4' })).toBe(false); // same coordinates
  });
});

describe('manual entry', () => {
  it('accepts any valid Australian address (alphanumeric unit, ranged street number, accented names)', () => {
    expect(validateAddressParts({ unitNumber: '3B', streetNumber: '9-13', streetName: 'Dianella Drive', suburb: 'Casuarina', state: 'nsw', postcode: '2487' }))
      .toMatchObject({ ok: true, parts: { state: 'NSW', streetNumber: '9-13' } });
    expect(validateAddressParts({ streetNumber: '1', streetName: 'Rue Côte', suburb: "O'Connor", state: 'ACT', postcode: '2602' }).ok).toBe(true);
  });
  it('rejects missing or malformed parts with a message per field', () => {
    const r = validateAddressParts({ unitNumber: '7/8', streetNumber: '', streetName: '1', suburb: '', state: 'XX', postcode: '42' });
    expect(r.ok).toBe(false);
    expect(Object.keys(r.errors).sort()).toEqual(['postcode', 'state', 'streetName', 'streetNumber', 'suburb', 'unitNumber']);
  });
  it('strips markup and control characters', () => {
    const r = validateAddressParts({ streetNumber: '1', streetName: '<script>Smith</script> St', suburb: 'Robina', state: 'QLD', postcode: '4226' });
    expect(r.parts.streetName).not.toMatch(/[<>]/);
  });
  it('composes the display address with the unit before the street number, and the area line', () => {
    expect(composeAddress({ unitNumber: '7', streetNumber: '2311', streetName: 'Gold Coast Highway', suburb: 'Mermaid Beach', state: 'QLD', postcode: '4218' })).toBe(JODI);
    expect(composeAddress({ streetNumber: '12', streetName: 'Smith Street', suburb: 'Robina', state: 'QLD', postcode: '4226' })).toBe('12 Smith Street, Robina QLD 4226, Australia');
    expect(areaLine({ suburb: 'Mermaid Beach', state: 'QLD' })).toBe('Mermaid Beach QLD Australia');
  });
});

describe('coordinates: when the building changes', () => {
  const base = { streetNumber: '2311', streetName: 'Gold Coast Hwy', suburb: 'Mermaid Beach', postcode: '4218' };
  it('a unit or wording change is not material (Hwy = Highway, case, punctuation)', () => {
    expect(addressMateriallyChanged(base, { ...base, unitNumber: '7', streetName: 'Gold Coast Highway' })).toBe(false);
    expect(addressMateriallyChanged(base, { ...base, streetName: 'gold coast hwy.' })).toBe(false);
  });
  it('a street number, street, suburb or postcode change is material', () => {
    expect(addressMateriallyChanged(base, { ...base, streetNumber: '7' })).toBe(true);
    expect(addressMateriallyChanged(base, { ...base, streetName: 'Hedges Avenue' })).toBe(true);
    expect(addressMateriallyChanged(base, { ...base, suburb: 'Broadbeach' })).toBe(true);
    expect(addressMateriallyChanged(base, { ...base, postcode: '4217' })).toBe(true);
  });
});

describe('existing campaigns and imports', () => {
  it('reads parts from an older display-only address', () => {
    expect(partsFromDisplayAddress('2311 Gold Coast Hwy, Mermaid Beach QLD 4218, Australia'))
      .toEqual({ unitNumber: '', streetNumber: '2311', streetName: 'Gold Coast Hwy', suburb: 'Mermaid Beach', state: 'QLD', postcode: '4218' });
    expect(partsFromDisplayAddress(JODI)).toMatchObject({ unitNumber: '7', streetNumber: '2311' });
  });
  it('an imported listing keeps its unit in front of the street number (never "7 2311")', () => {
    expect(importedStreet({ unitNumber: '7', streetNumber: '2311', streetName: 'Gold Coast Highway' })).toBe('7/2311 Gold Coast Highway');
    expect(importedStreet({ streetNumber: '12', streetName: 'Smith St' })).toBe('12 Smith St');
    expect(importedStreet({ streetAddress: 'Lot 4 Example Rd', unitNumber: '7' })).toBe('Lot 4 Example Rd');
  });
});
