// New Zealand addresses: parsing Google results, validation, composed display strings, and the server checks.
// The Google results below are CRAFTED to the documented Places shape (multi-type components, long/short names); they
// were not fetched from Google (the Maps key cannot be called from development), so the real New Zealand component
// mapping is UNVERIFIED and these tests pin the robust handling instead. Fictional streets and people.
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';

let store;
const snap = (c, id) => ({ exists: store[c]?.[id] !== undefined, id, data: () => (store[c]?.[id] ? structuredClone(store[c][id]) : undefined) });
const ref = (c, id) => ({
  id,
  get: async () => snap(c, id),
  set: async (d, opts) => { (store[c] ||= {})[id] = opts?.merge ? { ...(store[c][id] || {}), ...d } : { ...d }; },
  update: async (p) => { store[c][id] = { ...store[c][id], ...p }; },
});
const col = (c, filters = []) => ({
  doc: (id) => ref(c, id),
  where: (f, op, v) => col(c, [...filters, [f, op, v]]),
  add: async (d) => { const id = `auto${Object.keys(store[c] || {}).length + 1}`; (store[c] ||= {})[id] = { ...d }; return { id }; },
  get: async () => {
    const docs = Object.keys(store[c] || {}).map((id) => snap(c, id)).filter((s) => filters.every(([f, op, v]) => (op === 'in' ? v.includes(s.data()[f]) : s.data()[f] === v)));
    return { docs, empty: docs.length === 0, size: docs.length };
  },
});
const fakeDb = { collection: (c) => col(c) };
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => fakeDb[p] }) }));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS' } }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUser: async (uid) => ({ uid, disabled: false }) }) }));
vi.mock('../../src/app/api/services/billingService', () => ({ recordPropertyCharge: vi.fn(), buildTestCampaignExclusion: vi.fn(), buildPromoExclusion: vi.fn() }));
vi.mock('../../src/app/api/services/agentNotificationService', () => ({ sendCampaignLinkOnce: vi.fn() }));
vi.mock('../../src/app/api/services/resendService', () => ({ sendEmail: vi.fn() }));

const A = await import('../../src/app/utils/propertyAddress');
const { sanitizePropertyInput, updateCampaignAddress, updateManagedDetails, editFormView } = await import('../../src/app/api/services/managedCampaignService');
const { toPublicCampaign, suburbLine } = await import('../../src/app/api/services/publicCampaign');
const { publicAddress } = await import('../../src/app/api/services/openHomePilot');

const NZ = { country: 'NZ' };
const c = (types, long, short = long) => ({ types, long_name: long, short_name: short });
const gplace = (components, formatted, lat = -36.85, lng = 174.75) => ({
  address_components: components, formatted_address: formatted, place_id: `pid-${formatted.length}`,
  geometry: { location: { lat: () => lat, lng: () => lng } },
});
const country = c(['country', 'political'], 'New Zealand', 'NZ');

// Auckland: suburb (sublocality_level_1), city (locality), region (admin level 1), postcode.
const AUCKLAND = gplace([
  c(['street_number'], '12'), c(['route'], 'Example Street', 'Example St'),
  c(['political', 'sublocality', 'sublocality_level_1'], 'Ponsonby'), c(['locality', 'political'], 'Auckland'),
  c(['administrative_area_level_1', 'political'], 'Auckland', 'AUK'), country, c(['postal_code'], '1011'),
], '12 Example Street, Ponsonby, Auckland 1011, New Zealand');
const WELLINGTON = gplace([
  c(['street_number'], '1'), c(['route'], 'Example Quay'),
  c(['political', 'sublocality', 'sublocality_level_1'], 'Wellington Central'), c(['locality', 'political'], 'Wellington'),
  c(['administrative_area_level_1', 'political'], 'Wellington', 'WGN'), country, c(['postal_code'], '6011'),
], '1 Example Quay, Wellington Central, Wellington 6011, New Zealand', -41.28, 174.78);
const CHRISTCHURCH = gplace([
  c(['street_number'], '15'), c(['route'], 'Example Road', 'Example Rd'),
  c(['political', 'sublocality', 'sublocality_level_1'], 'Riccarton'), c(['locality', 'political'], 'Christchurch'),
  c(['administrative_area_level_2', 'political'], 'Christchurch City'),
  c(['administrative_area_level_1', 'political'], 'Canterbury', 'CAN'), country, c(['postal_code'], '8011'),
], '15 Example Rd, Riccarton, Christchurch 8011, New Zealand', -43.53, 172.6);
// Rural: no sublocality, the town is the locality.
const RURAL = gplace([
  c(['street_number'], '123'), c(['route'], 'Example Valley Road'), c(['locality', 'political'], 'Kaiwaka'),
  c(['administrative_area_level_2', 'political'], 'Kaipara District'),
  c(['administrative_area_level_1', 'political'], 'Northland', 'NTL'), country, c(['postal_code'], '0573'),
], '123 Example Valley Road, Kaiwaka 0573, New Zealand', -36.16, 174.44);
// A unit Google knows (subpremise).
const UNIT = gplace([
  c(['subpremise'], '2'), c(['street_number'], '15'), c(['route'], 'Example Road', 'Example Rd'),
  c(['political', 'sublocality', 'sublocality_level_1'], 'Riccarton'), c(['locality', 'political'], 'Christchurch'),
  c(['administrative_area_level_1', 'political'], 'Canterbury', 'CAN'), country, c(['postal_code'], '8011'),
], '2/15 Example Rd, Riccarton, Christchurch 8011, New Zealand', -43.53, 172.6);

describe('New Zealand Google results', () => {
  it.each([
    ['Auckland suburb', AUCKLAND, { streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011' }],
    ['Wellington', WELLINGTON, { streetNumber: '1', streetName: 'Example Quay', suburb: 'Wellington Central', city: 'Wellington', state: 'Wellington', postcode: '6011' }],
    ['Christchurch', CHRISTCHURCH, { streetNumber: '15', streetName: 'Example Road', suburb: 'Riccarton', city: 'Christchurch', state: 'Canterbury', postcode: '8011' }],
    ['rural, no sublocality', RURAL, { streetNumber: '123', streetName: 'Example Valley Road', suburb: 'Kaiwaka', city: 'Kaiwaka', state: 'Northland', postcode: '0573' }],
    ['unit 2/15', UNIT, { unitNumber: '2', streetNumber: '15', streetName: 'Example Road', suburb: 'Riccarton', city: 'Christchurch', state: 'Canterbury', postcode: '8011' }],
  ])('%s: suburb, town / city, full region name, postcode', (_, p, expected) => {
    const g = A.parseGooglePlace(p, NZ);
    expect(g).toMatchObject({ unitNumber: '', ...expected, country: 'NZ' });
    const r = A.reconcileSelection({ typed: '', place: p, country: 'NZ' });
    expect(r.parts).toEqual({ unitNumber: '', ...expected, country: 'NZ' });
    expect(A.validateAddressParts(r.parts, NZ)).toEqual({ ok: true, parts: { unitNumber: '', ...expected, country: 'NZ' }, errors: {} });
  });
  it('the region is never shortened and tolerates spelling variants; an unknown region is left for the person to choose', () => {
    const withRegion = (name) => A.parseGooglePlace(gplace([c(['street_number'], '1'), c(['route'], 'Example Street'), c(['locality'], 'Napier'), c(['administrative_area_level_1'], name, 'XX'), c(['postal_code'], '4110')], '1 Example Street, Napier 4110, New Zealand'), NZ).state;
    expect(withRegion("Hawke's Bay")).toBe("Hawke's Bay");
    expect(withRegion('Hawke’s Bay')).toBe("Hawke's Bay");
    expect(withRegion('Manawatu-Wanganui')).toBe('Manawatū-Whanganui');
    expect(withRegion('Manawatū-Whanganui Region')).toBe('Manawatū-Whanganui');
    expect(withRegion('Bay of Plenty Region')).toBe('Bay of Plenty');
    expect(withRegion('Tasman District')).toBe('Tasman');
    expect(withRegion('Chatham Islands')).toBe('');
    expect(A.NZ_REGIONS).toHaveLength(16);
  });
  it('a typed unit is kept on a building-level suggestion, before the street number', () => {
    const building = gplace(UNIT.address_components.filter((x) => !x.types.includes('subpremise')), '15 Example Rd, Riccarton, Christchurch 8011, New Zealand');
    const r = A.reconcileSelection({ typed: '2/15 Example Road, Riccarton', place: building, country: 'NZ' });
    expect(r.conflict).toBeNull();
    expect(r.keptUnit).toBe('2');
    expect(A.displayAddressFor(r.parts, r.google)).toBe('2/15 Example Rd, Riccarton, Christchurch 8011, New Zealand');
    expect(A.reconcileSelection({ typed: '15/2 Example Road', place: UNIT, country: 'NZ' }).conflict?.kind).toBe('reversed');
  });
  it('Google’s own text is used when it agrees with the parts; otherwise the address is composed', () => {
    const g = A.parseGooglePlace(AUCKLAND, NZ);
    const r = A.reconcileSelection({ typed: '12 Example', place: AUCKLAND, country: 'NZ' });
    expect(A.displayAddressFor(r.parts, g)).toBe('12 Example Street, Ponsonby, Auckland 1011, New Zealand');
    // Google text without the suburb: composed instead, so the saved parts always agree with the display address
    const noSuburbText = { ...g, formatted: '12 Example Street, Auckland 1011, New Zealand' };
    expect(A.displayAddressFor(r.parts, noSuburbText)).toBe('12 Example Street, Ponsonby, Auckland 1011, New Zealand');
  });
  it('no Australian inference: the same result read as Australian keeps the Australian rules (and fails validation)', () => {
    const r = A.reconcileSelection({ typed: '', place: AUCKLAND });
    expect(r.parts.country).toBe('AU');
    expect(A.validateAddressParts(r.parts).ok).toBe(false);
  });
});

describe('New Zealand validation', () => {
  const ok = { streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011' };
  it('accepts a valid address; region by full name; suburb optional (the town is used)', () => {
    expect(A.validateAddressParts(ok, NZ).ok).toBe(true);
    expect(A.validateAddressParts({ ...ok, state: 'bay of plenty', city: 'Tauranga', suburb: 'Mount Maunganui', postcode: '3116' }, NZ).parts.state).toBe('Bay of Plenty');
    expect(A.validateAddressParts({ ...ok, suburb: '', city: 'Kaiwaka', state: 'Northland', postcode: '0573' }, NZ).parts).toMatchObject({ suburb: 'Kaiwaka', city: 'Kaiwaka' });
    expect(A.validateAddressParts({ ...ok, suburb: 'Te Aro', city: 'Wellington', state: 'Wellington', postcode: '6011', streetName: 'Example Street' }, NZ).ok).toBe(true);
  });
  it('rejects an Australian state, a bad postcode and a missing town / city, with a message per field', () => {
    const r = A.validateAddressParts({ ...ok, state: 'QLD', postcode: '101', city: '' , suburb: ''}, NZ);
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual({ state: 'Choose the region.', postcode: 'Enter the 4-digit postcode.', city: 'Enter the town or city.' });
  });
  it('the region list is New Zealand’s 16 regions; a New Zealand region is not an Australian state', () => {
    for (const region of A.NZ_REGIONS) expect(A.validateAddressParts({ ...ok, state: region }, NZ).ok).toBe(true);
    expect(A.validateAddressParts(ok).errors).toEqual({ state: 'Choose the state.' }); // no country given = Australian rules
  });
});

describe('New Zealand display strings', () => {
  it('composeAddress / areaLine', () => {
    expect(A.composeAddress({ streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011', country: 'NZ' }))
      .toBe('12 Example Street, Ponsonby, Auckland 1011, New Zealand');
    expect(A.composeAddress({ unitNumber: '2', streetNumber: '15', streetName: 'Example Road', suburb: 'Riccarton', city: 'Christchurch', state: 'Canterbury', postcode: '8011', country: 'NZ' }))
      .toBe('2/15 Example Road, Riccarton, Christchurch 8011, New Zealand');
    expect(A.composeAddress({ streetNumber: '123', streetName: 'Example Valley Road', suburb: 'Kaiwaka', city: 'Kaiwaka', state: 'Northland', postcode: '0573', country: 'NZ' }))
      .toBe('123 Example Valley Road, Kaiwaka 0573, New Zealand');
    expect(A.areaLine({ suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', country: 'NZ' })).toBe('Ponsonby, Auckland, New Zealand');
    expect(A.areaLine({ suburb: 'Kaiwaka', city: 'Kaiwaka', state: 'Northland', country: 'NZ' })).toBe('Kaiwaka, New Zealand');
    // Australia still says Australia
    expect(A.composeAddress({ streetNumber: '12', streetName: 'Smith Street', suburb: 'Robina', state: 'QLD', postcode: '4226', country: 'AU' })).toBe('12 Smith Street, Robina QLD 4226, Australia');
  });
  it('reads parts back from a New Zealand display address, and checks they agree', () => {
    expect(A.partsFromDisplayAddress('2/15 Example Road, Riccarton, Christchurch 8011, New Zealand', NZ))
      .toEqual({ unitNumber: '2', streetNumber: '15', streetName: 'Example Road', suburb: 'Riccarton', city: 'Christchurch', state: '', postcode: '8011', country: 'NZ' });
    expect(A.partsFromDisplayAddress('123 Example Valley Road, Kaiwaka 0573, New Zealand', NZ)).toMatchObject({ suburb: 'Kaiwaka', city: 'Kaiwaka', postcode: '0573' });
    const parts = { unitNumber: '2', streetNumber: '15', suburb: 'Riccarton', postcode: '8011' };
    expect(A.displayAddressMatchesParts('2/15 Example Road, Riccarton, Christchurch 8011, New Zealand', parts)).toBe(true);
    expect(A.displayAddressMatchesParts('15/2 Example Road, Riccarton, Christchurch 8011, New Zealand', parts)).toBe(false);
  });
  it('suburb-only lines and the open-home street/suburb drop ", New Zealand"', () => {
    expect(suburbLine({ formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand' })).toBe('Ponsonby, Auckland 1011');
    expect(publicAddress({ formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand' })).toEqual({ street: '12 Example Street', suburb: 'Ponsonby, Auckland 1011' });
    expect(publicAddress({ showSuburbOnly: true, formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', address: 'Ponsonby, Auckland, New Zealand' })).toEqual({ street: 'Ponsonby, Auckland', suburb: '' });
  });
});

describe('server: New Zealand campaigns', () => {
  const nzInput = (extra = {}) => ({
    address: 'Ponsonby, Auckland, New Zealand', formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', price: 'NZ$1,250,000',
    unitNumber: '', streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011',
    addressSource: 'google', locationSource: 'google-place', location: { latitude: -36.85, longitude: 174.75 }, country: 'NZ', ...extra,
  });
  // New Zealand campaigns are switched on here (as on staging); production leaves them off (see the test below).
  const prevNz = process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED;
  beforeAll(() => { process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED = '1'; });
  afterAll(() => { if (prevNz === undefined) delete process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED; else process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED = prevNz; });
  it('with New Zealand switched off (production), an agent’s country NZ is ignored: Australian rules, no NZ fields', () => {
    process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED = '';
    try {
      expect(() => sanitizePropertyInput(nzInput())).toThrow('Choose the state.');
      const au = sanitizePropertyInput({ address: 'Robina QLD Australia', price: '1', country: 'NZ' });
      expect(au).not.toHaveProperty('country');
      // A sponsored event campaign from a super-admin-reviewed submission keeps its country (never invoiced either way).
      expect(sanitizePropertyInput(nzInput(), { trustedCountry: true })).toMatchObject({ country: 'NZ', currency: 'NZD' });
    } finally {
      process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED = '1';
    }
  });
  it('create: a New Zealand address is checked by New Zealand rules and the campaign records NZ + NZD', () => {
    const out = sanitizePropertyInput(nzInput());
    expect(out).toMatchObject({ suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011', price: '1250000', country: 'NZ', currency: 'NZD' });
  });
  it('create: never inferred: the same New Zealand parts without country NZ are refused by the Australian rules', () => {
    expect(() => sanitizePropertyInput(nzInput({ country: undefined }))).toThrow('Choose the state.');
    expect(() => sanitizePropertyInput(nzInput({ country: 'AU' }))).toThrow('Choose the state.');
  });
  it('create: an Australian campaign gets no country or currency (anything but NZ is Australia)', () => {
    const au = sanitizePropertyInput({ address: 'Robina QLD Australia', price: '1', country: 'XX' });
    expect(au).not.toHaveProperty('country');
    expect(au).not.toHaveProperty('currency');
  });
  it('the edit-form view and the public view carry the New Zealand fields; Australian views are unchanged (see nz-compat-au-baseline)', () => {
    const doc = { ...sanitizePropertyInput(nzInput()), userId: 'u1' };
    expect(editFormView(doc)).toMatchObject({ city: 'Auckland', country: 'NZ', currency: 'NZD' });
    expect(toPublicCampaign('p', doc)).toMatchObject({ country: 'NZ', currency: 'NZD' });
  });

  describe('address correction uses the campaign’s stored country', () => {
    beforeEach(() => {
      store = {
        users: { kiri: { role: 'agent', pro: true } },
        properties: {
          nz1: { userId: 'kiri', country: 'NZ', currency: 'NZD', formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', address: 'Ponsonby, Auckland, New Zealand',
            streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011', location: { latitude: -36.85, longitude: 174.75 } },
          au1: { userId: 'kiri', formattedAddress: '12 Smith Street, Testville QLD 4226, Australia', address: 'Testville QLD Australia', location: { latitude: -28, longitude: 153 } },
        },
      };
    });
    it('a unit added to a New Zealand campaign keeps its coordinates and New Zealand parts', async () => {
      const out = await updateCampaignAddress(fakeDb, { actorUid: 'kiri', propertyId: 'nz1', input: {
        formattedAddress: '3/12 Example Street, Ponsonby, Auckland 1011, New Zealand', unitNumber: '3', streetNumber: '12', streetName: 'Example Street',
        suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011', addressSource: 'existing-edited',
      } });
      expect(out).toMatchObject({ changed: true, locationChanged: false });
      expect(store.properties.nz1).toMatchObject({ unitNumber: '3', city: 'Auckland', state: 'Auckland', address: 'Ponsonby, Auckland, New Zealand', country: 'NZ', location: { latitude: -36.85, longitude: 174.75 } });
    });
    it('a New Zealand address can’t be saved on an Australian campaign (the request can’t switch the rules)', async () => {
      await expect(updateCampaignAddress(fakeDb, { actorUid: 'kiri', propertyId: 'au1', input: {
        formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', streetNumber: '12', streetName: 'Example Street', suburb: 'Ponsonby', city: 'Auckland', state: 'Auckland', postcode: '1011', country: 'NZ',
      } })).rejects.toThrow('Choose the state.');
      expect(store.properties.au1).not.toHaveProperty('city');
    });
    it('a details edit never changes the country', async () => {
      await updateManagedDetails(fakeDb, { actorUid: 'kiri', propertyId: 'nz1', input: { price: '900000', title: 'Edited', country: 'AU' } });
      await updateManagedDetails(fakeDb, { actorUid: 'kiri', propertyId: 'au1', input: { price: '900000', title: 'Edited', country: 'NZ' } });
      expect(store.properties.nz1).toMatchObject({ title: 'Edited', country: 'NZ', currency: 'NZD', city: 'Auckland' });
      expect(store.properties.au1.title).toBe('Edited');
      expect(store.properties.au1).not.toHaveProperty('country');
      expect(store.properties.au1).not.toHaveProperty('currency');
    });
  });
});
