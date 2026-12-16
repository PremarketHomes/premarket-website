/**
 * Harcourts Your Day 2027: the ONE central branding configuration. Client-safe, frozen, display only.
 *
 * Premarket manages every part of a Your Day campaign's appearance here, so agents configure nothing (no logos, colours
 * or templates): the landing and registration pages, the agent's Your Day workspace, the buyer-facing campaign page,
 * the iPad open-home kiosk, the campaign report, the sharing QR code and the event emails all read from this file.
 *
 * Rules:
 *   - It applies ONLY to campaigns Premarket's server has attributed to the event (`eventCampaigns/{propertyId}`, see
 *     api/services/events/eventBranding.js). The browser only ever receives this brand's KEY and looks the brand up
 *     here, so a response can never inject colours, text or markup.
 *   - It never writes to, replaces or removes any agent, office, agency or team branding record. Every non-event
 *     campaign (the HPH office brand, the Mitch Harrop team accent, personal logos) looks exactly as it does today.
 *   - Harcourts has not supplied or approved a logo, so none is used: Harcourts appears as a text wordmark only.
 *   - Everything here is a PROPOSED partnership concept until Harcourts approves the branding: while `approval.status`
 *     is 'proposed', every co-branded surface shows the concept notice (subtly on buyer-facing screens).
 *
 * Changing the brand is a reviewed code change (in git history), like teamTheme.js.
 */

export const YOURDAY_BRAND_KEY = 'yourday-2027';

const COLORS = Object.freeze({
  navy: '#001f49', // Harcourts navy: headers, buttons, the lockup background
  navyDeep: '#00142f', // footers, the concept notice bar, gradient ends
  blue: '#00aeef', // Harcourts blue: accents on navy only (navy text on it is 6.6:1; never text on white)
  blueInk: '#006a9e', // the blue dark enough for text on white (5.9:1): prices, links, eyebrows
  ink: '#0b1b33', // body headings
  gold: '#c9a227', // small highlights (synthetic-data badge, notice icon)
  goldInk: '#1f1600', // text on gold
  mist: '#eef6fb', // faint navy-blue tint behind labels
  mistBorder: '#cfe3f0',
  white: '#ffffff',
});

export const YOURDAY_BRANDING = Object.freeze({
  key: YOURDAY_BRAND_KEY,
  eventId: 'yourday-2027',
  version: 'proposed-2026-12-16',

  // 'proposed' until Harcourts approves the branding in writing; only then may this become 'approved' (which removes
  // the concept notice). Nothing else changes on approval.
  approval: Object.freeze({ status: 'proposed', approvedBy: null, approvedOn: null }),

  partner: Object.freeze({
    name: 'Harcourts',
    wordmark: 'Harcourts', // text only: no Harcourts logo image exists in Premarket or may be invented
    logo: null,
  }),

  event: Object.freeze({
    name: 'Harcourts Your Day 2027',
    shortName: 'Your Day',
    edition: '2027',
  }),

  // Subtle "Powered by Premarket": present on every surface, never louder than Harcourts or the property.
  poweredBy: Object.freeze({
    name: 'Premarket',
    label: 'Powered by Premarket',
    logoOnDark: Object.freeze({ src: '/brand/premarket-on-dark.png', width: 900, height: 163 }),
  }),

  conceptNotice: 'Proposed partnership concept: subject to Harcourts approval. Not a public offer.',
  // The quieter wording used on buyer-facing screens (campaign page, kiosk), where the full notice would distract.
  buyerConceptNotice: 'Harcourts Your Day 2027 is a proposed partnership concept, subject to Harcourts approval.',

  colors: COLORS,

  // The buyer page, price-opinion slider, confirmation dialog and iPad kiosk palette, in the exact shape
  // utils/brandStyle.js computeBrandStyle already applies (the same variables as an agency brand or team accent).
  campaignColors: Object.freeze({
    primary: COLORS.navy, // buttons, slider, rings
    primaryDark: COLORS.navyDeep, // gradient end / hover
    primaryText: COLORS.white, // label on the navy fill (16:1)
    accentText: COLORS.blueInk, // prices and accent text on white (5.9:1)
    soft: COLORS.mist,
    softBorder: COLORS.mistBorder,
    tint: COLORS.navy, // the kiosk washes its photo in Harcourts navy
    tintDark: COLORS.navyDeep,
  }),

  // Campaign templates: what a Your Day campaign looks like and says, everywhere, without the agent choosing anything.
  templates: Object.freeze({
    campaignBadge: 'Your Day sponsored campaign',
    buyerPageEyebrow: 'Harcourts Your Day 2027',
    kioskEyebrow: 'Harcourts Your Day · Your price opinion',
    reportBanner: 'This is a Harcourts Your Day 2027 sponsored campaign: sponsored by Premarket, nothing to pay.',
    // Ready-to-send share text. {address} and {link} are filled in by sharingMessage() below.
    shareMessage: 'Have your say on {address}: share your price opinion as part of Harcourts Your Day 2027. {link}',
  }),

  // Which surfaces take the event brand. All on; a surface can be switched off here without touching anything else.
  surfaces: Object.freeze({
    landing: true,
    agentDashboard: true,
    buyerPage: true,
    kiosk: true,
    campaignReport: true,
    qrCodes: true,
    emails: true,
  }),

  qr: Object.freeze({
    color: COLORS.navy, // navy on white keeps the scanning contrast of black on white (16:1)
    background: COLORS.white,
    ecc: 'Q', // tolerates ~25% damage: printed signs and window cards
    caption: 'Scan to share your price opinion',
  }),

  email: Object.freeze({
    headerBackground: COLORS.navy,
    headerText: COLORS.white,
    accent: COLORS.blue, // the thin rule under the lockup (on navy)
    buttonBackground: COLORS.navy,
    buttonText: COLORS.white,
    link: COLORS.blueInk,
    footerNote: 'Sent by Premarket on behalf of the Harcourts Your Day 2027 partnership concept.',
  }),
});

/** Every event brand this build knows, by key. Only these are ever applied. */
export const EVENT_BRANDS = Object.freeze({ [YOURDAY_BRAND_KEY]: YOURDAY_BRANDING });

const own = (obj, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(obj, k);

/** The brand for a `{ key }` from the server (or a bare key), or null: unknown keys are ignored. */
export function knownEventBrand(value) {
  const key = typeof value === 'string' ? value : value && typeof value === 'object' ? value.key : null;
  return own(EVENT_BRANDS, key) ? EVENT_BRANDS[key] : null;
}

/** The brand of an event id (server-side resolution), or null. */
export function eventBrandForEventId(eventId) {
  const brand = Object.values(EVENT_BRANDS).find((b) => b.eventId === eventId);
  return brand || null;
}

/** Whether a surface takes the brand ('buyerPage', 'kiosk', 'campaignReport', 'qrCodes', 'emails', ...). */
export const brandAppliesTo = (brand, surface) => !!(brand && brand.surfaces && brand.surfaces[surface] === true);

/** True until Harcourts approves the branding: co-branded screens then show the concept notice. */
export const showConceptNotice = (brand) => !!brand && brand.approval?.status !== 'approved';

/**
 * The campaign colours in the shape brandStyle.js computeBrandStyle uses (buyer page, slider, confirmation, kiosk), or
 * null when there is no known event brand or the buyer page doesn't take it.
 */
export function eventBrandColors(value) {
  const brand = knownEventBrand(value);
  if (!brand || !brandAppliesTo(brand, 'buyerPage')) return null;
  const { primary, primaryDark, primaryText, accentText, tint, tintDark } = brand.campaignColors;
  return { primary, primaryDark, primaryText, accentText, buttonText: primaryText, tint, tintDark };
}

/** The Your Day landing/workspace CSS variables (`--yd-*`), from the central colours. */
export function yourDayThemeStyle(brand = YOURDAY_BRANDING) {
  const c = brand.colors;
  return {
    '--yd-navy': c.navy,
    '--yd-navy-deep': c.navyDeep,
    '--yd-blue': c.blue,
    '--yd-blue-ink': c.blueInk,
    '--yd-ink': c.ink,
    '--yd-gold': c.gold,
    '--yd-mist': c.mist,
  };
}

/** The ready-to-send share text for a campaign. Plain text; the caller passes a same-site absolute link. */
export function sharingMessage({ address, link }, brand = YOURDAY_BRANDING) {
  const where = String(address || '').trim() || 'this property';
  return brand.templates.shareMessage.replace('{address}', where).replace('{link}', String(link || '').trim()).trim();
}
