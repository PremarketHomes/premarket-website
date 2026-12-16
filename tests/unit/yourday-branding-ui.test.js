// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';

// Central Your Day branding on the screens: the buyer page header and notice, the iPad kiosk, the campaign report band,
// the sharing panel and the superadmin Branding tab. Every non-event screen must render exactly as before.

vi.mock('next/image', () => ({
  default: ({ src, alt, fill, priority, unoptimized, sizes, ...rest }) => React.createElement('img', { src: typeof src === 'string' ? src : '', alt, ...rest }),
}));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }) => React.createElement('a', { href, ...r }, children) }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), setDoc: vi.fn(), serverTimestamp: () => 'TS', Timestamp: { fromDate: (d) => d } }));
vi.mock('../../src/app/firebase/clientApp', () => ({ db: {}, auth: {} }));
const links = vi.hoisted(() => ({ number: '1234567890', copied: [] }));
vi.mock('../../src/app/utils/useShortLinks', () => ({
  useCampaignLink: () => links.number,
  campaignLink: (id, n) => (n ? `https://premarket.homes/prop${n}` : null),
  displayLink: (u) => String(u || '').replace(/^https?:\/\//, ''),
  copyText: async (t) => { links.copied.push(t); return true; },
}));

const h = React.createElement;
const { YOURDAY_BRANDING } = await import('../../src/app/utils/events/yourdayBranding');
const { default: PropertyHeader } = await import('../../src/app/components/property-page/PropertyHeader');
const { default: EventCampaignNotice } = await import('../../src/app/components/property-page/EventCampaignNotice');
const { default: OpenHomeKiosk } = await import('../../src/app/components/kiosk/OpenHomeKiosk');
const { default: YourDayReportBanner } = await import('../../src/app/components/yourday/YourDayReportBanner');
const { default: EventSharePanel } = await import('../../src/app/components/yourday/EventSharePanel');
const { default: BrandingTab } = await import('../../src/app/dashboard/admin/events/[eventId]/tabs/BrandingTab');

beforeEach(() => { links.number = '1234567890'; links.copied = []; });
afterEach(() => cleanup());

describe('buyer page header', () => {
  it('without an event brand: exactly today\'s header (agency identity + the large Powered by Premarket)', () => {
    render(h(PropertyHeader, { agencyName: 'Harcourts Property Hub', agencyLogoUrl: null }));
    expect(screen.getByText('Harcourts Property Hub')).toBeTruthy();
    expect(screen.queryByTestId('event-brand-lockup')).toBeNull();
    expect(screen.queryByTestId('premarket-badge-subtle')).toBeNull();
    expect(screen.getByText('Premarket').className).toMatch(/text-xl/);
  });

  it('with an office logo and no event brand: the office logo, as before', () => {
    render(h(PropertyHeader, { agencyName: 'Harcourts Property Hub', agencyLogoUrl: 'https://premarket.homes/offices/hph/logo-colour.png' }));
    expect(screen.getByAltText('Harcourts Property Hub logo')).toBeTruthy();
  });

  it('a Your Day campaign: the event lockup leads and Premarket is understated; no office logo in the header', () => {
    render(h(PropertyHeader, { agencyName: 'Harcourts Property Hub', agencyLogoUrl: 'https://premarket.homes/offices/hph/logo-colour.png', eventBrand: YOURDAY_BRANDING }));
    const lockup = screen.getByTestId('event-brand-lockup');
    expect(lockup.getAttribute('aria-label')).toBe('Harcourts Your Day 2027');
    expect(screen.getByTestId('premarket-badge-subtle')).toBeTruthy();
    expect(screen.queryByAltText('Harcourts Property Hub logo')).toBeNull();
    expect(screen.queryByText('Harcourts Property Hub')).toBeNull();
  });

  it('the slim notice: nothing without a brand; the campaign badge and buyer concept notice with one', () => {
    const { container } = render(h(EventCampaignNotice, { brand: null }));
    expect(container.innerHTML).toBe('');
    render(h(EventCampaignNotice, { brand: YOURDAY_BRANDING }));
    const notice = screen.getByTestId('event-campaign-notice');
    expect(notice.textContent).toContain('Your Day sponsored campaign');
    expect(notice.textContent).toContain('subject to Harcourts approval');
  });
});

describe('open-home iPad kiosk', () => {
  const base = {
    propertyId: 'prop1', title: 'Beach House', addressLine: '1 Greenwich Avenue, Pimpama QLD',
    imageUrl: 'https://img.test/house.jpg', agentName: 'Phil Chillemi', companyName: 'Harcourts Property Hub',
    logoUrl: 'https://img.test/hph-logo.png', avatarUrl: 'https://img.test/phil.jpg',
    brandStyle: { '--brand-primary': '#0a5' }, minPrice: 800000, maxPrice: 1200000, step: 10000, demoMode: true,
  };

  it('without an event brand: the office logo and the usual eyebrow, no concept notice', () => {
    render(h(OpenHomeKiosk, base));
    const header = screen.getByTestId('kiosk-logo');
    expect(within(header).getByAltText('Harcourts Property Hub')).toBeTruthy();
    expect(screen.getByText('Open home · Your price opinion')).toBeTruthy();
    expect(screen.queryByTestId('kiosk-concept-notice')).toBeNull();
    expect(screen.queryByTestId('event-brand-lockup')).toBeNull();
  });

  it('a Your Day campaign: the event lockup (white on the photo), the event eyebrow and the quiet concept notice', () => {
    render(h(OpenHomeKiosk, { ...base, eventBrand: YOURDAY_BRANDING }));
    const header = screen.getByTestId('kiosk-logo');
    expect(within(header).getByTestId('event-brand-lockup')).toBeTruthy();
    expect(within(header).queryByAltText('Harcourts Property Hub')).toBeNull();
    expect(screen.getByText(YOURDAY_BRANDING.templates.kioskEyebrow)).toBeTruthy();
    expect(screen.getByTestId('kiosk-concept-notice').textContent).toContain('subject to Harcourts approval');
    expect(screen.getByText('Harcourts Property Hub')).toBeTruthy(); // the agent's office still shows beside them
    expect(screen.getByText('Phil Chillemi')).toBeTruthy();
  });
});

describe('campaign report band and sharing assets', () => {
  it('renders nothing without an event brand', () => {
    const { container } = render(h(YourDayReportBanner, { brand: null, propertyId: 'p_abc123' }));
    expect(container.innerHTML).toBe('');
  });

  it('shows the lockup, the sponsorship and the concept notice; opens the prepared QR code and link', () => {
    render(h(YourDayReportBanner, { brand: YOURDAY_BRANDING, propertyId: 'p_abc123', address: '12 Smith Street, Robina' }));
    const band = screen.getByTestId('yourday-report-banner');
    expect(within(band).getByTestId('event-brand-lockup')).toBeTruthy();
    expect(band.textContent).toContain('Sponsored · $0 payable');
    expect(band.textContent).toContain('Powered by Premarket');
    expect(band.textContent).toContain('subject to Harcourts approval');
    expect(screen.queryByTestId('event-share-panel')).toBeNull();
    fireEvent.click(screen.getByTestId('report-share-toggle'));
    expect(screen.getByTestId('event-share-panel')).toBeTruthy();
    expect(screen.getByTestId('event-share-link').textContent).toBe('premarket.homes/prop1234567890');
    const img = screen.getByTestId('event-qr-card');
    expect(img.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    expect(decodeURIComponent(img.getAttribute('src'))).toContain('data-qr-value="https://premarket.homes/prop1234567890"');
  });

  it('copies the prop link and the ready-made message', async () => {
    render(h(EventSharePanel, { propertyId: 'p_abc123', address: '12 Smith Street, Robina' }));
    fireEvent.click(screen.getByText('Copy link'));
    fireEvent.click(screen.getByText('Copy message'));
    await screen.findByText(/Message copied/);
    expect(links.copied).toEqual([
      'https://premarket.homes/prop1234567890',
      'Have your say on 12 Smith Street, Robina: share your price opinion as part of Harcourts Your Day 2027. https://premarket.homes/prop1234567890',
    ]);
  });

  it('while the link is still loading nothing can be shared and no QR is drawn', () => {
    links.number = null;
    render(h(EventSharePanel, { propertyId: 'p_abc123' }));
    expect(screen.getByTestId('event-share-link').textContent).toMatch(/Getting/);
    expect(screen.queryByTestId('event-qr-card')).toBeNull();
    expect(screen.getByText('Download QR code').closest('button').disabled).toBe(true);
  });
});

describe('superadmin Branding tab', () => {
  it('shows the central configuration read-only, with previews from the real components', () => {
    render(h(BrandingTab, { eventId: 'yourday-2027' }));
    const tab = screen.getByTestId('branding-tab');
    expect(tab.textContent).toContain('Managed centrally by Premarket');
    expect(tab.textContent).toContain('Proposed: subject to Harcourts approval');
    expect(tab.textContent).toContain('None supplied: text wordmark');
    expect(within(tab).getAllByTestId('event-brand-lockup').length).toBeGreaterThan(0);
    expect(within(tab).getByAltText('Sample Your Day QR code card')).toBeTruthy();
    expect(within(tab).getByTitle('Sample Your Day email').getAttribute('sandbox')).toBe('');
    expect(tab.querySelectorAll('input, select, textarea').length).toBe(0); // nothing to edit
  });

  it('an event without central branding says so', () => {
    render(h(BrandingTab, { eventId: 'unknown-event' }));
    expect(screen.getByText('This event has no central branding.')).toBeTruthy();
  });
});
