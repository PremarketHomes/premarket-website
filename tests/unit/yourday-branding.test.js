import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  YOURDAY_BRANDING, YOURDAY_BRAND_KEY, EVENT_BRANDS, knownEventBrand, eventBrandForEventId, eventBrandColors, brandAppliesTo,
  showConceptNotice, yourDayThemeStyle, sharingMessage,
} from '../../src/app/utils/events/yourdayBranding';
import { YOURDAY } from '../../src/app/utils/events/yourday';
import { MITCH_HARROP_PINK, teamBrandColors, contrastRatio } from '../../src/app/utils/teamTheme';
import { computeEffectiveColors, computeBrandStyle, applyEventColors } from '../../src/app/utils/brandStyle';
import { brandForAttribution, resolveCampaignEventBrands, MAX_EVENT_BRAND_IDS } from '../../src/app/api/services/events/eventBranding';
import { buildEventQrSvg, qrFileName } from '../../src/app/utils/events/eventQrAsset';
import { encodeQr, qrSvgPath } from '../../src/app/utils/qrCode';
import { renderYourDayEmail } from '../../src/app/api/services/events/yourdayEmailLayout';
import { renderEventEmail } from '../../src/app/api/services/events/eventEmails';
import { EVENT_EMAIL_TYPES } from '../../src/app/api/services/events/eventStore';

vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, prop) => routeDb[prop] }) }));
let routeDb;

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf-8');
const code = (p) => read(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const ON = { EVENTS_ENABLED: '1' };
const OFF = {};

// The HPH office brand as stored in agencyBrands (shape only; the colours of a real office brand).
const HPH_BRAND = { id: 'hph', name: 'Harcourts Property Hub', logoUrl: 'https://premarket.homes/offices/hph/logo-colour.png', colors: { primary: '#001f49', primaryDark: '#00142f', primaryText: '#ffffff' } };

/* ───────────────────────── the central configuration ───────────────────────── */

describe('central Your Day branding configuration', () => {
  it('is one frozen, client-safe object that every surface reads', () => {
    expect(Object.isFrozen(YOURDAY_BRANDING)).toBe(true);
    for (const k of ['partner', 'event', 'poweredBy', 'colors', 'campaignColors', 'templates', 'surfaces', 'qr', 'email', 'approval']) {
      expect(Object.isFrozen(YOURDAY_BRANDING[k])).toBe(true);
    }
    expect(YOURDAY_BRANDING.eventId).toBe(YOURDAY.id);
    expect(EVENT_BRANDS[YOURDAY_BRAND_KEY]).toBe(YOURDAY_BRANDING);
  });

  it('the event definition reads its partner, concept notice and colours from the central brand', () => {
    expect(YOURDAY.partner.name).toBe(YOURDAY_BRANDING.partner.name);
    expect(YOURDAY.partner.logo).toBeNull();
    expect(YOURDAY.conceptNotice).toBe(YOURDAY_BRANDING.conceptNotice);
    expect(YOURDAY.brand).toEqual({ navy: '#001f49', blue: '#00aeef', ink: '#0b1b33', gold: '#c9a227' }); // unchanged values
  });

  it('Harcourts is a text wordmark only: no logo image exists or is invented', () => {
    expect(YOURDAY_BRANDING.partner.logo).toBeNull();
    expect(JSON.stringify(YOURDAY_BRANDING)).not.toMatch(/harcourts[^"]*\.(png|svg|jpe?g|webp)/i);
  });

  it('stays a proposed concept (with its notice) until Harcourts approval is recorded', () => {
    expect(YOURDAY_BRANDING.approval.status).toBe('proposed');
    expect(showConceptNotice(YOURDAY_BRANDING)).toBe(true);
    expect(YOURDAY_BRANDING.conceptNotice).toMatch(/subject to Harcourts approval/);
    expect(YOURDAY_BRANDING.buyerConceptNotice).toMatch(/subject to Harcourts approval/);
    expect(showConceptNotice({ ...YOURDAY_BRANDING, approval: { status: 'approved' } })).toBe(false);
  });

  it('Premarket is present but subtle ("Powered by Premarket")', () => {
    expect(YOURDAY_BRANDING.poweredBy.label).toBe('Powered by Premarket');
  });

  it('every surface the brief lists is controlled here', () => {
    for (const s of ['landing', 'agentDashboard', 'buyerPage', 'kiosk', 'campaignReport', 'qrCodes', 'emails']) {
      expect(brandAppliesTo(YOURDAY_BRANDING, s)).toBe(true);
    }
    expect(brandAppliesTo(YOURDAY_BRANDING, 'somethingElse')).toBe(false);
    expect(brandAppliesTo(null, 'buyerPage')).toBe(false);
  });

  it('the landing and workspace theme variables come from the central colours', () => {
    expect(yourDayThemeStyle()).toMatchObject({ '--yd-navy': '#001f49', '--yd-navy-deep': '#00142f', '--yd-blue': '#00aeef', '--yd-blue-ink': '#006a9e', '--yd-ink': '#0b1b33', '--yd-gold': '#c9a227' });
  });

  it('the share message names the property and the link, nothing else', () => {
    expect(sharingMessage({ address: '12 Smith Street, Robina', link: 'https://premarket.homes/prop1234567890' }))
      .toBe('Have your say on 12 Smith Street, Robina: share your price opinion as part of Harcourts Your Day 2027. https://premarket.homes/prop1234567890');
    expect(sharingMessage({ address: '', link: 'https://x/prop1' })).toContain('this property');
  });
});

describe('palette contrast (WCAG AA)', () => {
  const c = YOURDAY_BRANDING.colors;
  const cc = YOURDAY_BRANDING.campaignColors;
  it('buyer page: button labels on the fill, and accent text on white and on the soft tint', () => {
    expect(contrastRatio(cc.primaryText, cc.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(cc.primaryText, cc.primaryDark)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(cc.accentText, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(cc.accentText, cc.soft)).toBeGreaterThanOrEqual(4.5);
  });
  it('Your Day screens: blue-ink text on white, navy text on the Harcourts blue, white on navy, gold ink on gold', () => {
    expect(contrastRatio(c.blueInk, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.navy, c.blue)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.white, c.navy)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.goldInk, c.gold)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.navy, c.mist)).toBeGreaterThanOrEqual(4.5);
  });
  it('the Harcourts blue itself is never the text colour on white (it fails AA there)', () => {
    expect(contrastRatio(c.blue, '#ffffff')).toBeLessThan(4.5);
    expect(cc.accentText).not.toBe(c.blue);
  });
  it('emails: the button label on its fill, links on white', () => {
    const e = YOURDAY_BRANDING.email;
    expect(contrastRatio(e.buttonText, e.buttonBackground)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(e.headerText, e.headerBackground)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(e.link, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
  it('QR code: navy on white keeps black-on-white scanning contrast', () => {
    expect(contrastRatio(YOURDAY_BRANDING.qr.color, YOURDAY_BRANDING.qr.background)).toBeGreaterThanOrEqual(15);
  });
});

/* ───────────────────────── only known brands apply ───────────────────────── */

describe('known brands only', () => {
  it('looks a brand up by key (object or string); unknown keys and prototype names are ignored', () => {
    expect(knownEventBrand({ key: YOURDAY_BRAND_KEY })).toBe(YOURDAY_BRANDING);
    expect(knownEventBrand(YOURDAY_BRAND_KEY)).toBe(YOURDAY_BRANDING);
    expect(knownEventBrand(YOURDAY_BRANDING)).toBe(YOURDAY_BRANDING);
    for (const bad of [null, undefined, '', 'mitch-harrop-pink', { key: 'other-event' }, { key: '__proto__' }, { key: 'constructor' }, { key: 'toString' }, { colors: { primary: 'red' } }, 42]) {
      expect(knownEventBrand(bad)).toBeNull();
    }
  });

  it('a team palette key is not an event brand, and an event key is not a team palette (no cross-over)', () => {
    expect(knownEventBrand({ key: MITCH_HARROP_PINK.key })).toBeNull();
    expect(teamBrandColors({ key: YOURDAY_BRAND_KEY })).toBeNull();
  });

  it('resolves only the event it belongs to', () => {
    expect(eventBrandForEventId('yourday-2027')).toBe(YOURDAY_BRANDING);
    expect(eventBrandForEventId('another-event')).toBeNull();
    expect(eventBrandForEventId(undefined)).toBeNull();
  });
});

/* ───────────────────────── colours on the buyer page ───────────────────────── */

describe('event colours on the buyer page (applyEventColors)', () => {
  const eventColors = eventBrandColors({ key: YOURDAY_BRAND_KEY });

  it('event colours come in the exact shape the existing brand variables use', () => {
    expect(eventColors).toEqual({ primary: '#001f49', primaryDark: '#00142f', primaryText: '#ffffff', accentText: '#006a9e', buttonText: '#ffffff', tint: '#001f49', tintDark: '#00142f' });
    expect(computeBrandStyle(eventColors)).toMatchObject({ '--brand-primary': '#001f49', '--brand-text-on-primary': '#ffffff', '--brand-accent-text': '#006a9e', '--brand-tint': '#001f49' });
    expect(eventBrandColors(null)).toBeNull();
    expect(eventBrandColors({ key: 'nope' })).toBeNull();
  });

  it('a Your Day campaign takes the event colours over the office, personal and team colours', () => {
    const office = computeEffectiveColors({ brand: HPH_BRAND, agentData: { officeId: 'o1' } });
    const team = computeEffectiveColors({ brand: HPH_BRAND, agentData: {}, teamColors: teamBrandColors({ key: MITCH_HARROP_PINK.key }) });
    const personal = computeEffectiveColors({ agentData: { brandColors: { primary: '#123456' } } });
    for (const colors of [office, team, personal, null]) expect(applyEventColors(colors, { eventColors })).toBe(eventColors);
  });

  it('with no event brand every campaign keeps exactly today\'s colours (same object, untouched)', () => {
    const office = computeEffectiveColors({ brand: HPH_BRAND, agentData: {} });
    const team = computeEffectiveColors({ brand: HPH_BRAND, agentData: {}, teamColors: teamBrandColors({ key: MITCH_HARROP_PINK.key }) });
    expect(applyEventColors(office, { eventColors: null })).toBe(office);
    expect(applyEventColors(team, { eventColors: null })).toBe(team);
    expect(applyEventColors(team, {})).toBe(team);
    expect(applyEventColors(null, { eventColors: null })).toBeNull(); // Premarket default: no style attribute at all
    expect(computeBrandStyle(applyEventColors(null, {}))).toBeUndefined();
    expect(team.primary).toBe(MITCH_HARROP_PINK.colors.primary); // the Mitch Harrop accent is unchanged
  });

  it('the dashboard branding preview still wins over everything', () => {
    const preview = { colors: { primary: '#111111' } };
    const previewed = computeEffectiveColors({ previewBrand: preview });
    expect(applyEventColors(previewed, { eventColors, previewBrand: preview })).toBe(previewed);
  });
});

/* ───────────────────────── server resolution ───────────────────────── */

function fakeDb(attributions, { fail = false } = {}) {
  const reads = [];
  return {
    reads,
    collection: (col) => ({ doc: (id) => ({ col, id }) }),
    getAll: async (...refs) => {
      if (fail) throw new Error('boom');
      return refs.map((r) => {
        reads.push(`${r.col}/${r.id}`);
        const data = r.col === 'eventCampaigns' ? attributions[r.id] : undefined;
        return { id: r.id, exists: !!data, data: () => data };
      });
    },
  };
}

describe('server: which campaigns take the event brand', () => {
  it('only an event attribution that has not been withdrawn', () => {
    expect(brandForAttribution({ eventId: 'yourday-2027', status: 'active' })).toEqual({ key: YOURDAY_BRAND_KEY });
    expect(brandForAttribution({ eventId: 'yourday-2027', status: 'withdrawn' })).toBeNull();
    expect(brandForAttribution({ eventId: 'other', status: 'active' })).toBeNull();
    expect(brandForAttribution(null)).toBeNull();
  });

  it('attributed campaigns get the key; other campaigns (HPH, Mitch Harrop team, anyone) get null', async () => {
    const db = fakeDb({ pYourDay1: { eventId: 'yourday-2027', status: 'active' }, pWithdrawn: { eventId: 'yourday-2027', status: 'withdrawn' } });
    const out = await resolveCampaignEventBrands(db, ['pYourDay1', 'pHphOffice', 'pMitchTeam', 'pWithdrawn'], { env: ON });
    expect(out).toEqual({ pYourDay1: { key: YOURDAY_BRAND_KEY }, pHphOffice: null, pMitchTeam: null, pWithdrawn: null });
    expect(db.reads.every((r) => r.startsWith('eventCampaigns/'))).toBe(true); // reads only the attribution records
  });

  it('with event features off (production) it answers null for everything and reads nothing', async () => {
    const db = fakeDb({ pYourDay1: { eventId: 'yourday-2027', status: 'active' } });
    expect(await resolveCampaignEventBrands(db, ['pYourDay1'], { env: OFF })).toEqual({ pYourDay1: null });
    expect(db.reads).toEqual([]);
  });

  it('a failed read answers "no brand" without throwing; ids are de-duplicated and capped', async () => {
    expect(await resolveCampaignEventBrands(fakeDb({}, { fail: true }), ['pA', 'pB'], { env: ON })).toEqual({ pA: null, pB: null });
    const db = fakeDb({});
    const ids = Array.from({ length: 40 }, (_, i) => `pid${String(i).padStart(4, '0')}`);
    const out = await resolveCampaignEventBrands(db, [...ids, ids[0]], { env: ON });
    expect(Object.keys(out)).toHaveLength(MAX_EVENT_BRAND_IDS);
    expect(db.reads).toHaveLength(MAX_EVENT_BRAND_IDS);
  });
});

describe('GET /api/public/campaign-event-brand', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('returns only brand keys per campaign (no event, agent or allocation data), CDN-cacheable', async () => {
    vi.stubEnv('EVENTS_ENABLED', '1');
    routeDb = fakeDb({ pYourDay1: { eventId: 'yourday-2027', status: 'active', agentUid: 'secret-agent', allocationId: 'a1', officeId: 'o1' } });
    const { GET } = await import('../../src/app/api/public/campaign-event-brand/route.js');
    const res = await GET(new Request('https://x/api/public/campaign-event-brand?ids=pYourDay1,pOther1,bad%20id'));
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['brands']);
    expect(body.brands).toEqual({ pYourDay1: { key: YOURDAY_BRAND_KEY }, pOther1: null });
    expect(JSON.stringify(body)).not.toMatch(/secret-agent|a1|o1/);
    expect(res.headers.get('Cache-Control')).toMatch(/s-maxage=60/);
  });

  it('with events off it answers null for every campaign', async () => {
    vi.stubEnv('EVENTS_ENABLED', '');
    routeDb = fakeDb({ pYourDay1: { eventId: 'yourday-2027', status: 'active' } });
    const { GET } = await import('../../src/app/api/public/campaign-event-brand/route.js');
    const body = await (await GET(new Request('https://x/api/public/campaign-event-brand?ids=pYourDay1'))).json();
    expect(body.brands).toEqual({ pYourDay1: null });
    expect(routeDb.reads).toEqual([]);
  });

  it('never depends on who is asking: the route reads no auth', () => {
    expect(read('src/app/api/public/campaign-event-brand/route.js')).not.toMatch(/verifyAuth|authorization|currentUser|cookies\(/i);
  });
});

/* ───────────────────────── QR card ───────────────────────── */

describe('branded QR card', () => {
  const url = 'https://premarket.homes/prop1234567890';

  it('encodes exactly the campaign link with error correction Q, drawn by Premarket\'s own encoder', () => {
    const svg = buildEventQrSvg({ url, address: '12 Smith Street, Robina' });
    expect(svg).toContain(`data-qr-value="${url}"`);
    expect(svg).toContain(qrSvgPath(encodeQr(url, { ecc: 'Q' }), 2));
    expect(svg).not.toMatch(/https?:\/\/(?!premarket\.homes|www\.w3\.org)/); // no third-party image service
  });

  it('carries the lockup, caption, address, link, Powered by Premarket and the concept notice', () => {
    const svg = buildEventQrSvg({ url, address: '12 Smith Street, Robina' });
    for (const s of ['Harcourts', 'YOUR DAY', '2027', 'Scan to share your price opinion', '12 Smith Street, Robina', 'premarket.homes/prop1234567890', 'POWERED BY', 'Premarket', 'subject to Harcourts approval']) {
      expect(svg).toContain(s);
    }
    expect(svg).not.toMatch(/<image|<script|href=/i);
  });

  it('escapes the address (no markup injection) and needs a link', () => {
    const svg = buildEventQrSvg({ url, address: '<script>alert(1)</script> & "Co"' });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
    expect(() => buildEventQrSvg({ url: '' })).toThrow();
  });

  it('downloads under a tidy file name', () => {
    expect(qrFileName('12 Smith Street, Robina QLD')).toBe('your-day-qr-12-smith-street-robina-qld.svg');
    expect(qrFileName('')).toBe('your-day-qr.svg');
  });
});

/* ───────────────────────── emails ───────────────────────── */

describe('Your Day email layout', () => {
  const base = {
    subject: 'Activate your Your Day account',
    heading: 'Your workspace is ready',
    greetingName: 'Sam <b>',
    paragraphs: ['Plain <text> & more', { html: 'Trusted <strong>markup</strong>' }],
    details: [['Office', 'Harcourts <Demo>']],
    cta: { label: 'Activate my account', url: 'https://premarket.homes/yourday/activate?t=abc&x=1' },
    afterCta: ['This link expires in 14 days.'],
    recipientEmail: 'sam@example.invalid',
    reason: 'You were invited by Premarket.',
  };

  it('returns subject, html and a plain-text part, branded Harcourts Your Day with a subtle Powered by Premarket', () => {
    const out = renderYourDayEmail(base);
    expect(out.subject).toBe('Activate your Your Day account');
    expect(out.html).toContain('data-yd-header="1"');
    for (const s of ['Harcourts', 'Your Day', '2027', 'Powered by Premarket', 'subject to Harcourts approval']) expect(out.html).toContain(s);
    expect(out.html).toContain('#001f49'); // navy header and button
    expect(out.text).toContain('Activate my account');
    expect(out.text).toContain('https://premarket.homes/yourday/activate?t=abc&x=1');
    expect(out.html).not.toMatch(/<img/i); // no logo images: the header shows even when an inbox blocks pictures
  });

  it('escapes every plain-text field; only { html } paragraphs are passed through', () => {
    const { html } = renderYourDayEmail(base);
    expect(html).toContain('Hi Sam &lt;b&gt;,');
    expect(html).toContain('Plain &lt;text&gt; &amp; more');
    expect(html).toContain('Trusted <strong>markup</strong>');
    expect(html).toContain('Harcourts &lt;Demo&gt;');
    expect(html).toContain('href="https://premarket.homes/yourday/activate?t=abc&amp;x=1"');
  });

  it('transactional account emails can leave out the unsubscribe link; others keep it', () => {
    expect(renderYourDayEmail({ ...base, showUnsubscribe: false }).html).not.toContain('/unsubscribe?');
    expect(renderYourDayEmail(base).html).toContain('/unsubscribe?email=sam%40example.invalid');
  });

  it('every event notification uses the branded layout, with the configured campaign value', () => {
    const NOTIFICATIONS = ['applicationReceived', 'applicationApproved', 'allocationConfirmed', 'reservationExpiring', 'campaignActivated'];
    for (const type of NOTIFICATIONS) expect(EVENT_EMAIL_TYPES).toContain(type);
    for (const type of NOTIFICATIONS) {
      const out = renderEventEmail(type, { firstName: 'Sam', email: 'sam@example.invalid', country: 'AU', expiresAtMs: Date.UTC(2027, 1, 10, 6), address: '12 Smith Street' });
      expect(out.html).toContain('data-yd-header="1"');
      expect(out.html).toContain('Powered by Premarket');
      expect(out.subject.length).toBeGreaterThan(5);
      expect(out.text.length).toBeGreaterThan(50);
    }
    const approved = renderEventEmail('applicationApproved', { firstName: 'Sam', email: 's@x.invalid', country: 'AU' });
    expect(approved.html).toContain(`A$${YOURDAY.sponsorship.valueAmount} value`);
    expect(() => renderEventEmail('nope', {})).toThrow();
    expect(() => renderEventEmail('constructor', {})).toThrow();
    // An email without a reservation time renders (no date needed), instead of throwing on an empty date.
    expect(renderEventEmail('applicationReceived', { firstName: 'Sam', email: 's@x.invalid', country: 'AU' }).subject).toMatch(/received/);
  });

  it('a New Zealand recipient sees the Premarket footer name', () => {
    expect(renderEventEmail('applicationReceived', { firstName: 'Aroha', email: 'a@x.invalid', country: 'NZ' }).html).toContain(`${new Date().getFullYear()} Premarket. All rights reserved.`);
    expect(renderEventEmail('applicationReceived', { firstName: 'Aroha', email: 'a@x.invalid', country: 'NZ' }).html).not.toContain('Premarket Australia');
    expect(renderEventEmail('applicationReceived', { firstName: 'Sam', email: 's@x.invalid', country: 'AU' }).html).toContain('Premarket Australia');
  });
});

/* ───────────────────────── scope guards ───────────────────────── */

const READ_ONLY_FILES = [
  'src/app/api/services/events/eventBranding.js',
  'src/app/api/public/campaign-event-brand/route.js',
  'src/app/utils/fetchCampaignEventBrands.js',
  'src/app/utils/events/yourdayBranding.js',
  'src/app/utils/events/eventQrAsset.js',
];

describe('scope guards', () => {
  it('event branding only reads: no writes of any kind, no branding records touched', () => {
    const src = READ_ONLY_FILES.map(code).join('\n');
    expect(src).not.toMatch(/\.(update|add|delete|create)\(|runTransaction|batch\(|FieldValue|method:\s*'(POST|PUT|PATCH|DELETE)'/);
    for (const m of src.matchAll(/(\w+)\.set\(/g)) expect(['cache']).toContain(m[1]);
    expect(src).not.toMatch(/agencyBrands|brandProfiles|['"]teams['"]|['"]offices['"]|logoUrl|brandColors/);
  });

  it('billing, pricing, promo, permissions and opinions are not touched by the resolver', () => {
    const src = ['src/app/api/services/events/eventBranding.js', 'src/app/api/public/campaign-event-brand/route.js', 'src/app/utils/fetchCampaignEventBrands.js'].map(code).join('\n');
    expect(src).not.toMatch(/billing|invoice|charge|price|promo|HPHNOVEMBER|offers|opinion|permission|propertyCharges/i);
  });

  it('the team accent path is unchanged and the event brand is layered on top, on the buyer page and kiosk', () => {
    const page = read('src/app/components/PropertyPageClient.js');
    expect(page).toContain('computeEffectiveColors({ brand, agentData, previewBrand, teamColors: teamBrandColors(teamTheme) })');
    expect(page).toContain('applyEventColors(');
    expect(page).toContain('fetchCampaignThemes([propertyId])'); // team themes still requested as before
    expect(page).toMatch(/eventBrand=\{brandAppliesTo\(eventBrand, 'kiosk'\) \? eventBrand : null\}/);
    expect(read('src/app/api/public/campaign-theme/route.js')).not.toMatch(/event/i); // the team route is untouched
  });

  it('the reusable buyer-page and kiosk pieces carry no partner name or colour of their own: all of it is brand data', () => {
    for (const f of ['src/app/components/property-page/EventBrandLockup.js', 'src/app/components/property-page/EventCampaignNotice.js', 'src/app/components/property-page/PropertyHeader.js', 'src/app/components/property-page/PremarketBadge.js', 'src/app/components/kiosk/OpenHomeKiosk.js', 'src/app/components/PropertyPageClient.js']) {
      const src = read(f);
      expect(src.toLowerCase(), f).not.toContain('harcourts');
      expect(src, f).not.toMatch(/#001f49|#00aeef|#006a9e|#00142f/i);
    }
  });

  it('nothing is fetched for event branding where event features are off', () => {
    expect(code('src/app/utils/fetchCampaignEventBrands.js')).toMatch(/if \(!eventBrandingEnabled\(\)\) return/);
  });
});
