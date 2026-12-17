// @vitest-environment jsdom
// Money on a New Zealand campaign (property.country 'NZ') is named NZ$ in the same "$" format; Australian campaigns
// (no country) are exactly as before. Fictional names and figures.
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import { render, screen, cleanup } from '@testing-library/react';

vi.mock('firebase/firestore', () => ({ doc: vi.fn(), setDoc: vi.fn(), serverTimestamp: () => 'TS', Timestamp: { fromDate: (d) => d } }));
vi.mock('../../src/app/firebase/clientApp', () => ({ db: {} }));
vi.mock('next/image', () => ({ default: ({ src, alt, fill, priority, unoptimized, sizes, ...rest }) => React.createElement('img', { src, alt, ...rest }) }));

const C = await import('../../src/app/utils/campaignCountry');
const { formatCurrency } = await import('../../src/app/utils/formatters');
const { default: OpenHomeKiosk } = await import('../../src/app/components/kiosk/OpenHomeKiosk');
const read = (p) => fs.readFileSync(p, 'utf8');

afterEach(cleanup);

describe('currency for a campaign', () => {
  it('AU -> AUD, NZ -> NZD, anything else (or nothing) -> AUD', () => {
    expect(C.currencyForCountry('AU')).toBe('AUD');
    expect(C.currencyForCountry('NZ')).toBe('NZD');
    expect(C.currencyForCountry('nz')).toBe('NZD');
    expect(C.currencyForCountry(undefined)).toBe('AUD');
    expect(C.currencyForCountry('US')).toBe('AUD');
    expect(C.countryOf({})).toBe('AU');
    expect(C.countryOf({ country: 'NZ' })).toBe('NZ');
    expect(C.campaignCountryFields('AU')).toEqual({});
    expect(C.campaignCountryFields(undefined)).toEqual({});
    expect(C.campaignCountryFields('NZ')).toEqual({ country: 'NZ', currency: 'NZD' });
  });
  it('labels: AUD unchanged, NZD named in the same format', () => {
    expect(C.labelCurrency('$1,250,000', 'AUD')).toBe('$1,250,000');
    expect(C.labelCurrency('$1,250,000')).toBe('$1,250,000');
    expect(C.labelCurrency('$1,250,000', 'NZD')).toBe('NZ$1,250,000');
    expect(C.labelCurrency('$1.3M', 'NZD')).toBe('NZ$1.3M');
    expect(formatCurrency(1250000)).toBe('$1,250,000');
    expect(formatCurrency(1250000, 'AUD')).toBe('$1,250,000');
    expect(formatCurrency(1250000, 'NZD')).toBe('NZ$1,250,000');
  });
});

describe('open-home iPad', () => {
  const base = {
    propertyId: 'nz1', title: 'Villa', addressLine: '12 Example Street, Ponsonby', imageUrl: 'https://img.test/a.jpg', agentName: 'Aroha Example',
    companyName: 'Example Realty', brandStyle: {}, minPrice: 800000, maxPrice: 1200000, step: 10000, demoMode: true,
  };
  it('a New Zealand campaign shows NZ$', () => {
    render(React.createElement(OpenHomeKiosk, { ...base, currency: 'NZD' }));
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('NZ$1,000,000');
    expect(document.body.textContent).toContain('NZ$800K');
    expect(document.body.textContent).toContain('NZ$1.2M');
  });
  it('an Australian campaign (no currency given) is unchanged', () => {
    render(React.createElement(OpenHomeKiosk, base));
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('$1,000,000');
    expect(document.body.textContent).toContain('$800K');
    expect(document.body.textContent).not.toContain('NZ$');
  });
});

describe('wiring', () => {
  it('the buyer page formats with the campaign’s currency and passes it to the iPad', () => {
    const src = read('src/app/components/PropertyPageClient.js');
    expect(src).toContain('const currency = currencyForCountry(property?.country);');
    expect((src.match(/labelCurrency\(new Intl\.NumberFormat\('en-AU', \{\n\s+style: 'currency',\n\s+currency: 'AUD',/g) || []).length).toBe(2);
    expect(src).toContain('currency={currency}');
  });
  it('the public campaign view passes country and currency only when present', async () => {
    const { toPublicCampaign } = await import('../../src/app/api/services/publicCampaign');
    expect(toPublicCampaign('p', { price: '1', country: 'NZ', currency: 'NZD' })).toEqual({ id: 'p', price: '1', country: 'NZ', currency: 'NZD' });
    expect(toPublicCampaign('p', { price: '1' })).toEqual({ id: 'p', price: '1' });
  });
  it('the create and edit pages name NZ$ for a New Zealand campaign', () => {
    for (const p of ['src/app/dashboard/add/page.js', 'src/app/dashboard/edit/[id]/page.js']) {
      const src = read(p);
      expect(src, p).toContain('}).format(Number(priceRaw)), currencyForCountry(country));');
    }
  });
  it('the create page: Australia by default, ?country=NZ preselects New Zealand, and changing it starts the address again', () => {
    const src = read('src/app/dashboard/add/page.js');
    expect(src).toContain("const [country, setCountry] = useState(() => (nzSwitchable || eventLink ? normalizeCountry(searchParams.get('country')) : 'AU'));");
    expect(src).toContain('Property in New Zealand?');
    expect(src).toContain('handleAddressChange({ valid: false });');
    expect(src).toContain('<AddressField mapsLoaded={mapsLoaded} value={addressInfo} onChange={handleAddressChange} idPrefix="add-address" country={country} key={country} />');
  });
  it('New Zealand is offered only where switched on (off in production); the retired event link never changes the wizard', () => {
    const src = read('src/app/dashboard/add/page.js');
    expect(src).toContain("const nzSwitchable = process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED === '1' && !eventLink;");
    // Managed model: agents no longer build sponsored campaigns in the wizard, whatever ?event= says.
    expect(src).toContain('const eventLink = false;');
    expect(src).not.toContain("searchParams.get('event') === 'yourday-2027'");
    expect(src).toMatch(/\{nzSwitchable && \(\s*<div[^>]*data-testid="property-country"/);
    expect(src).toContain('data-testid="property-country-fixed"');
  });
});
