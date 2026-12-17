/**
 * SYNTHETIC demonstration listing pages for the fixture source (https://listings.yourday-demo.invalid/{au|nz}/{id}).
 * Fictional properties, agents and offices (marked "(synthetic)"); phone numbers from the Australian Communications
 * and Media Authority's fictional range / NZ 555 drama numbers; emails at example.com; photos are Premarket's own sample
 * images (/prototype-homepage/…). They are ordinary HTML pages with JSON-LD and OpenGraph, parsed by exactly the same
 * code as a real source, so a staging demonstration exercises the real extraction path without fetching anyone's site.
 *
 * Special ids: yd-demo-1404 = a listing that has been taken down (not found).
 */

const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
const page = ({ title, head = '', body = '' }) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body>${body}</body></html>`;
const P = (name) => `/prototype-homepage/${name}`;
const PHOTOS_A = [P('hero-exterior-hd.jpg'), P('interior-living.jpg'), P('daytime-exterior.jpg'), P('hero-exterior.jpg')];
const PHOTOS_B = [P('daytime-exterior.jpg'), P('interior-living.jpg'), P('hero-exterior-hd.jpg')];
const PHOTOS_C = [P('hero-exterior.jpg'), P('interior-living.jpg')];

const office = (name, phone) => ({ '@type': 'RealEstateAgent', name, telephone: phone });
const agent = (name, phone, email) => ({ '@type': 'Person', name, telephone: phone, email, jobTitle: 'Sales Consultant (synthetic)' });
const room = (name, value) => ({ '@type': 'PropertyValue', name, value });

export const FIXTURE_PAGES = Object.freeze({
  // AU, auction, complete
  'yd-demo-1001': page({
    title: '14 Wattlebird Crescent, Paddington QLD 4064 (synthetic)',
    head: ld({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'RealEstateListing',
          name: 'Character Queenslander on a quiet crescent (synthetic demonstration listing)',
          description: '<p>Synthetic demonstration listing for the proposed Harcourts Your Day partnership concept. Not a real property.</p><p>Four bedrooms, two bathrooms, wide verandahs and a level, north-facing backyard a short walk from cafés and parkland.</p>',
          url: 'https://listings.yourday-demo.invalid/au/yd-demo-1001',
          image: PHOTOS_A,
          offers: { '@type': 'Offer', description: 'Auction' },
          offeredBy: [agent('Alex Morgan (synthetic)', '0491 570 156', 'alex.morgan@example.com'), office('Harcourts Demo Paddington (synthetic)', '0491 570 157')],
          additionalProperty: [room('Car spaces', 2), room('Land size', { '@type': 'QuantitativeValue', value: 607, unitCode: 'MTK' }), room('Property type', 'House')],
          about: {
            '@type': 'SingleFamilyResidence',
            numberOfBedrooms: 4,
            numberOfBathroomsTotal: 2,
            floorSize: { '@type': 'QuantitativeValue', value: 238, unitCode: 'MTK' },
            address: { '@type': 'PostalAddress', streetAddress: '14 Wattlebird Crescent', addressLocality: 'Paddington', addressRegion: 'QLD', postalCode: '4064', addressCountry: 'AU' },
            geo: { '@type': 'GeoCoordinates', latitude: -27.4598, longitude: 152.9996 },
          },
        },
        { '@type': 'Event', name: 'Auction', startDate: '2027-03-20T10:00:00+10:00', location: { '@type': 'Place', name: 'On site' } },
        { '@type': 'Event', name: 'Open home', startDate: '2027-03-06T09:00:00+10:00', endDate: '2027-03-06T09:30:00+10:00' },
        { '@type': 'Event', name: 'Open home', startDate: '2027-03-13T09:00:00+10:00', endDate: '2027-03-13T09:30:00+10:00' },
      ],
    }),
    body: '<h1>14 Wattlebird Crescent, Paddington (synthetic)</h1>',
  }),

  // AU, fixed price, NSW
  'yd-demo-1002': page({
    title: '3/27 Ironbark Road, Wahroonga NSW 2076 (synthetic)',
    head: ld({
      '@context': 'https://schema.org',
      '@type': 'RealEstateListing',
      name: 'North-facing garden townhouse (synthetic demonstration listing)',
      description: 'Synthetic demonstration listing. Not a real property. Three bedrooms, two bathrooms and a private courtyard.',
      image: PHOTOS_B,
      offers: { '@type': 'Offer', description: '$1,150,000', priceCurrency: 'AUD' },
      offeredBy: [agent('Priya Shah (synthetic)', '0491 570 158', 'priya.shah@example.com'), office('Harcourts Demo Upper North Shore (synthetic)', '0491 570 159')],
      additionalProperty: [room('Car spaces', 1), room('Property type', 'Townhouse')],
      about: {
        '@type': 'Residence',
        numberOfBedrooms: 3,
        numberOfBathroomsTotal: 2,
        address: { '@type': 'PostalAddress', streetAddress: '3/27 Ironbark Road', addressLocality: 'Wahroonga', addressRegion: 'NSW', postalCode: '2076', addressCountry: 'Australia' },
        geo: { '@type': 'GeoCoordinates', latitude: -33.7181, longitude: 151.1172 },
      },
    }),
  }),

  // AU, sparse: no rooms, no photos
  'yd-demo-1003': page({
    title: '8 Banksia Lane, Toowong QLD 4066 (synthetic)',
    head: ld({
      '@context': 'https://schema.org',
      '@type': 'RealEstateListing',
      name: 'Renovator’s opportunity (synthetic demonstration listing)',
      description: 'Synthetic demonstration listing with deliberately incomplete details, to show the manual review path.',
      offers: { '@type': 'Offer', description: 'Contact agent' },
      about: { '@type': 'Residence', address: { '@type': 'PostalAddress', streetAddress: '8 Banksia Lane', addressLocality: 'Toowong', addressRegion: 'QLD', postalCode: '4066', addressCountry: 'AU' } },
    }),
  }),

  // AU, a page with no machine-readable listing data at all
  'yd-demo-1004': page({
    title: 'Property details (synthetic)',
    body: '<h1>A lovely home</h1><p>Synthetic page with no structured listing data. Call us for details.</p>',
  }),

  // AU, auction, complete, VIC (kept free for a live "Submit Property → approve" demonstration)
  'yd-demo-1005': page({
    title: '9 Silver Wattle Court, Camberwell VIC 3124 (synthetic)',
    head: ld({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'RealEstateListing',
          name: 'Light-filled family home near the park (synthetic demonstration listing)',
          description: '<p>Synthetic demonstration listing for the proposed Harcourts Your Day partnership concept. Not a real property.</p><p>Three bedrooms plus a study, two bathrooms and an open-plan living area opening to a private garden.</p>',
          url: 'https://listings.yourday-demo.invalid/au/yd-demo-1005',
          image: PHOTOS_B,
          offers: { '@type': 'Offer', description: 'Auction' },
          offeredBy: [agent('Jordan Lee (synthetic)', '0491 570 158', 'jordan.lee@example.com'), office('Harcourts Demo Camberwell (synthetic)', '0491 570 159')],
          additionalProperty: [room('Car spaces', 1), room('Property type', 'House')],
          about: {
            '@type': 'SingleFamilyResidence',
            numberOfBedrooms: 3,
            numberOfBathroomsTotal: 2,
            address: { '@type': 'PostalAddress', streetAddress: '9 Silver Wattle Court', addressLocality: 'Camberwell', addressRegion: 'VIC', postalCode: '3124', addressCountry: 'AU' },
            geo: { '@type': 'GeoCoordinates', latitude: -37.8389, longitude: 145.0717 },
          },
        },
        { '@type': 'Event', name: 'Auction', startDate: '2027-03-27T11:00:00+11:00', location: { '@type': 'Place', name: 'On site' } },
      ],
    }),
    body: '<h1>9 Silver Wattle Court, Camberwell (synthetic)</h1>',
  }),

  // NZ, auction, Auckland
  'yd-demo-2001': page({
    title: '22 Kōwhai Street, Grey Lynn, Auckland 1021 (synthetic)',
    head: ld({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'RealEstateListing',
          name: 'Restored villa close to Ponsonby Road (synthetic demonstration listing)',
          description: 'Synthetic demonstration listing. Not a real property. Three double bedrooms, a sunny deck and off-street parking.',
          image: PHOTOS_A.slice(0, 3),
          offers: { '@type': 'Offer', description: 'Auction (unless sold prior)' },
          offeredBy: [agent('Mere Tane (synthetic)', '+64 21 555 0101', 'mere.tane@example.com'), office('Harcourts Demo Grey Lynn (synthetic)', '+64 9 555 0102')],
          additionalProperty: [room('Car spaces', 1), room('Property type', 'House'), room('Land size', { '@type': 'QuantitativeValue', value: 405, unitCode: 'MTK' })],
          about: {
            '@type': 'SingleFamilyResidence',
            numberOfBedrooms: 3,
            numberOfBathroomsTotal: 1,
            address: { '@type': 'PostalAddress', streetAddress: '22 Kōwhai Street', addressLocality: 'Grey Lynn', addressRegion: 'Auckland', postalCode: '1021', addressCountry: 'NZ' },
            geo: { '@type': 'GeoCoordinates', latitude: -36.8604, longitude: 174.7396 },
          },
        },
        { '@type': 'Event', name: 'Auction', startDate: '2027-03-20T13:00:00+13:00', location: { '@type': 'Place', name: 'Harcourts Demo Grey Lynn auction rooms (synthetic)' } },
        { '@type': 'Event', name: 'Open home', startDate: '2027-03-07T11:00:00+13:00', endDate: '2027-03-07T11:45:00+13:00' },
      ],
    }),
  }),

  // NZ, by negotiation, Wellington
  'yd-demo-2002': page({
    title: '5 Rātā Terrace, Karori, Wellington 6012 (synthetic)',
    head: ld({
      '@context': 'https://schema.org',
      '@type': 'RealEstateListing',
      name: 'Family home with harbour glimpses (synthetic demonstration listing)',
      description: 'Synthetic demonstration listing. Not a real property. Four bedrooms over two levels.',
      image: PHOTOS_C,
      offers: { '@type': 'Offer', description: 'By negotiation' },
      offeredBy: [agent('Sam Wiremu (synthetic)', '+64 21 555 0103', 'sam.wiremu@example.com'), office('Harcourts Demo Karori (synthetic)', '+64 4 555 0104')],
      additionalProperty: [room('Car spaces', 2), room('Property type', 'House')],
      about: {
        '@type': 'SingleFamilyResidence',
        numberOfBedrooms: 4,
        numberOfBathroomsTotal: 2,
        address: { '@type': 'PostalAddress', streetAddress: '5 Rātā Terrace', addressLocality: 'Karori', addressRegion: 'Wellington', postalCode: '6012', addressCountry: 'New Zealand' },
        geo: { '@type': 'GeoCoordinates', latitude: -41.2849, longitude: 174.7378 },
      },
    }),
  }),

  // NZ, OpenGraph only (partial: no rooms published)
  'yd-demo-2003': page({
    title: '41 Tōtara Avenue, Hamilton (synthetic)',
    head: [
      '<meta property="og:title" content="41 Tōtara Avenue, Hamilton (synthetic demonstration listing)">',
      '<meta property="og:description" content="Synthetic demonstration listing published with OpenGraph tags only.">',
      `<meta property="og:image" content="${PHOTOS_B[0]}">`,
      `<meta property="og:image" content="${PHOTOS_B[1]}">`,
      '<meta property="og:street-address" content="41 Tōtara Avenue">',
      '<meta property="og:locality" content="Hillcrest">',
      '<meta property="og:region" content="Hamilton">',
      '<meta property="og:postal-code" content="3216">',
      '<meta property="og:country-name" content="New Zealand">',
    ].join(''),
  }),
});

/** Ids that simulate a listing that has been taken down. */
export const FIXTURE_NOT_FOUND = Object.freeze(['yd-demo-1404']);

/** The synthetic photos a staging deployment uses when it has no photo storage (Premarket's own sample images). */
export const STAGING_SAMPLE_PHOTOS = Object.freeze(PHOTOS_A);
