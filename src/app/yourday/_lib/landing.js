/**
 * Your Day 2027 landing and registration: pure helpers (no React, no Firebase), so they are unit-tested.
 *
 * Every figure comes from the event definition (src/app/utils/events/yourday.js), optionally overlaid with the live
 * public event from GET /api/events/yourday-2027/public. Nothing here decides a permission: the server does.
 */

import { YOURDAY, formatMoney } from '../../utils/events/yourday';

export const PUBLIC_EVENT_URL = `/api/events/${YOURDAY.id}/public`;
export const ME_URL = `/api/events/${YOURDAY.id}/me`;
export const APPLY_URL = `/api/events/${YOURDAY.id}/apply`;
export const REGISTER_PATH = `/${YOURDAY.slug}/register`;
export const TERMS_PATH = `/${YOURDAY.slug}/terms`;
export const AGENT_DASHBOARD_PATH = `/dashboard/${YOURDAY.slug}`;
// The two logins both use the Your Day branded sign-in (never the generic Premarket login page). Leadership returns
// to the leadership dashboard, which _lib/auth.js safeYourDayReturnTo allows.
export const AGENT_LOGIN_HREF = `/${YOURDAY.slug}/sign-in`;
export const LEADERSHIP_LOGIN_HREF = `/${YOURDAY.slug}/sign-in?returnTo=/dashboard/${YOURDAY.slug}/leadership`;
// The private presentation's leadership dashboard demonstration (synthetic data; presentation-link holders only).
export const DEMO_LEADERSHIP_PATH = `/${YOURDAY.slug}/demo/leadership`;

/* ───────────── sponsorship figures ───────────── */

/** The sponsorship figures to show: the definition, overlaid by the live event's sponsorship when the server sent one. */
export function sponsorshipView(def = YOURDAY, liveEvent = null) {
  const s = { ...def.sponsorship, ...pickFinite(liveEvent?.sponsorship, ['cap', 'valueAmount', 'payableAmount', 'perAgentLimit']) };
  if (typeof liveEvent?.sponsorship?.valueCurrency === 'string') s.valueCurrency = liveEvent.sponsorship.valueCurrency;
  const total = s.cap * s.valueAmount;
  const headline = headlineTotal(total);
  return {
    cap: s.cap,
    perAgentLimit: s.perAgentLimit,
    reservationTtlHours: def.sponsorship.reservationTtlHours,
    currency: s.valueCurrency,
    value: formatMoney(s.valueAmount, s.valueCurrency), // "A$199"
    total: formatMoney(total, s.valueCurrency), // "A$19,900": the EXACT total, used wherever a sentence states it
    // The headline figure: the exact total rounded to the nearest thousand ("A$20,000"), flagged as approximate
    // whenever rounding changed it. Only ever shown with the exact total and per-campaign value on the same page.
    headline: { amount: formatMoney(headline.amount, s.valueCurrency), approximate: headline.approximate },
    // "100 × A$199" and "100 × A$199 = A$19,900": how the headline is reached, shown next to it.
    product: `${s.cap} × ${formatMoney(s.valueAmount, s.valueCurrency)}`,
    calculation: `${s.cap} × ${formatMoney(s.valueAmount, s.valueCurrency)} = ${formatMoney(total, s.valueCurrency)}`,
    // Nothing is payable: "$0" reads the same in either country, so it carries no currency prefix.
    payable: s.payableAmount === 0 ? '$0' : formatMoney(s.payableAmount, s.valueCurrency),
    countries: Object.values(def.countries).map((c) => c.name),
  };
}

/**
 * The headline sponsorship figure: totals of A$10,000 or more round to the nearest thousand (19,900 → 20,000) and are
 * marked approximate when that changed the figure; smaller or already-round totals are shown exactly.
 */
export function headlineTotal(total) {
  const n = Number(total);
  if (!Number.isFinite(n) || n < 10000) return { amount: n, approximate: false };
  const rounded = Math.round(n / 1000) * 1000;
  return { amount: rounded, approximate: rounded !== n };
}

/** "Approximately A$20,000" (or the exact figure when no rounding was needed). */
export const headlineText = (view) => (view.headline.approximate ? `Approximately ${view.headline.amount}` : view.headline.amount);

function pickFinite(obj, keys) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const k of keys) if (Number.isFinite(obj[k])) out[k] = obj[k];
  return out;
}

/** "Australia and New Zealand" (or a single country). */
export const countriesLabel = (names) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The hero headline and the line beneath it. */
export const HERO_HEADLINE = 'Your Day. Your Buyers. Your Advantage.';
export const HERO_SUBHEAD = 'Activate your database. Understand your buyers. Prepare your vendors for auction day.';

/**
 * The hero's sponsorship lines, from the figures. The approximate headline figure is always followed by the exact
 * calculation: "Approximately A$20,000 in campaign sponsorship…" then "Exactly 100 × A$199 = A$19,900. $0 payable…".
 */
export function heroOffer(view) {
  return {
    campaigns: `${view.cap} sponsored property campaigns across ${countriesLabel(view.countries)}`,
    sponsorship: `${headlineText(view)} in campaign sponsorship, fully managed by Premarket`,
    exact: `${view.headline.approximate ? 'Exactly ' : ''}${view.calculation}. ${view.payable} payable by agents, offices or vendors.`,
  };
}

/** The hero's central message, built from the figures so it can never drift from the definition. */
export function centralMessage(view) {
  return {
    amount: view.headline.amount,
    approximate: view.headline.approximate,
    exact: view.total,
    lines: [`${headlineText(view)} in campaign sponsorship.`, `${view.cap} properties.`, `${countriesLabel(view.countries)}.`],
  };
}

/* ───────────── availability (live counter) ───────────── */

const isCount = (n) => Number.isInteger(n) && n >= 0;

/**
 * Sponsored places remaining, from the live public event only: `availability.remaining` (the combined AU + NZ place
 * ledger), else the older `placesRemaining`. `known` is false whenever the server sent no real number (still loading,
 * route missing, error): the page then shows no number at all, never a made-up, hardcoded or stale one.
 */
export function availabilityView(liveEvent, cap = YOURDAY.sponsorship.cap) {
  const a = liveEvent?.availability;
  const total = isCount(a?.cap) && a.cap > 0 ? a.cap : cap;
  const raw = isCount(a?.remaining) ? a.remaining : isCount(liveEvent?.placesRemaining) ? liveEvent.placesRemaining : null;
  if (raw == null) return { known: false, cap: total, remaining: null, full: false };
  const remaining = Math.min(raw, total);
  return { known: true, cap: total, remaining, full: remaining === 0 };
}

/** The waitlist line once every place is allocated (registration still opens the door; nothing is promised). */
export const waitlistText = (cap) => `All ${cap} sponsored places are allocated: register to join the waitlist`;

/** The places line under the hero and on the register page. The cap alone until a real live number arrives. */
export function placesLabel(liveEvent, cap = YOURDAY.sponsorship.cap) {
  const av = availabilityView(liveEvent, cap);
  if (!av.known) return { live: false, text: `Limited to ${av.cap} sponsored campaigns` };
  if (av.full) return { live: true, text: waitlistText(av.cap) };
  return { live: true, text: `${av.remaining} of ${av.cap} sponsored places remaining` };
}

/**
 * The floating registration button's copy. A plain count of what is genuinely left (no countdowns, no "hurry", no
 * "only"): "Register for Your Day — 38 sponsored campaigns remaining". No number while loading or on error.
 */
export function floatingCtaCopy(av) {
  if (!av?.known) return { label: 'Register for Your Day', detail: null, waitlist: false };
  if (av.full) return { label: 'Join the waitlist', detail: waitlistText(av.cap), waitlist: true };
  return { label: 'Register for Your Day', detail: `${av.remaining} sponsored ${av.remaining === 1 ? 'campaign' : 'campaigns'} remaining`, waitlist: false };
}

/* ───────────── coaching webinars ───────────── */

/** The ten weekly live coaching topics. */
export const COACHING_TOPICS = Object.freeze([
  'How to activate your database',
  'How to distribute campaigns through your CRM',
  'How to run effective SMS blasts',
  'How to run effective email blasts',
  'Why using both channels matters',
  'How to interpret buyer price opinions',
  'How to identify interested buyers',
  'How to use reports in vendor meetings',
  'How to prepare for auction reserve discussions',
  'How to maximise engagement through Your Day',
]);

/**
 * The next webinar (`event.nextWebinar` = { title, startsAt, timeZone } | null) in the VIEWER's own time zone, labelled
 * as such. Never a joining link: that goes only to registered agents, inside their workspace. Null when absent or invalid.
 * `timeZone` is for tests; in the browser it is the viewer's zone.
 */
export function nextWebinarView(webinar, { timeZone } = {}) {
  if (!webinar || typeof webinar !== 'object') return null;
  const t = typeof webinar.startsAt === 'string' ? Date.parse(webinar.startsAt) : NaN;
  if (!Number.isFinite(t)) return null;
  const opts = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' };
  let zone = timeZone;
  let when;
  try {
    zone = zone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    when = new Intl.DateTimeFormat('en-AU', { ...opts, timeZone: zone }).format(t);
  } catch {
    zone = 'UTC';
    when = new Intl.DateTimeFormat('en-AU', { ...opts, timeZone: zone }).format(t);
  }
  const title = typeof webinar.title === 'string' && webinar.title.trim() ? webinar.title.trim().slice(0, 140) : 'Your Day coaching webinar';
  return { title, when, dateTime: new Date(t).toISOString(), zoneLabel: `Shown in your local time (${zone})` };
}

/* ───────────── page content ───────────── */

/** "How Your Day works": exactly six steps. Agents never build campaigns: Premarket does. */
export const HOW_IT_WORKS = Object.freeze([
  { key: 'activate', title: 'Activate your account', body: 'Your Your Day workspace is professionally prepared for you. Activate it in a few minutes.' },
  { key: 'link', title: 'Send us your property link', body: 'Paste the listing link from your dashboard. There is no manual campaign creation.' },
  { key: 'build', title: 'We build your campaign', body: 'Premarket imports the listing, prepares the campaign and applies the Your Day branding.' },
  { key: 'receive', title: 'Receive your campaign links and QR code', body: 'Your links and QR code arrive ready to share, once Premarket has reviewed the campaign.' },
  { key: 'database', title: 'Activate your buyer database', body: 'Share through your CRM by SMS and email, with weekly live coaching webinars to help.' },
  { key: 'auction', title: 'Prepare for auction day', body: 'Use anonymous buyer feedback and registered interest to prepare your vendor for auction day.' },
]);

/** The auction value of Your Day: seven benefits, none of them a promised outcome. */
export const AUCTION_BENEFITS = Object.freeze([
  { key: 'database', title: 'Activate your existing database', body: 'Give the buyers you already know a reason to engage, through the channels you already use.' },
  { key: 'expectations', title: 'Understand buyer price expectations', body: 'See the spread of anonymous buyer price opinions before auction day.' },
  { key: 'interested', title: 'Identify interested buyers', body: 'Buyers who want to go further register separately, so you know who to follow up.' },
  { key: 'alignment', title: 'Improve vendor alignment', body: 'Talk through real buyer feedback with your vendor, not guesswork.' },
  { key: 'reserves', title: 'Set informed auction reserves', body: 'Bring buyer feedback into reserve discussions, alongside comparable sales and your own expertise.' },
  { key: 'preparation', title: 'Improve auction preparation', body: 'Walk into auction day knowing how buyers have engaged with the campaign.' },
  { key: 'outcomes', title: 'Support successful sales outcomes', body: 'Better informed vendors and better prepared agents, working from the same evidence.' },
]);

/** Price-indication note shown with the benefits. Plain words: opinions are not valuations, guides or quotes. */
export const PRICE_INDICATION_NOTE =
  'Buyer price opinions are anonymous buyer sentiment. They are not valuations, appraisals or price guides, and are not a price indication for the property. Auction reserves are set by the vendor with their agent, using buyer feedback alongside comparable sales and the agent’s expertise. Agents remain responsible for complying with the price-indication, underquoting and auction rules of their state or territory, and in New Zealand.';

/** Everything included in a sponsored Your Day campaign. */
export const INCLUDED_SERVICES = Object.freeze([
  'Fully managed campaign creation',
  'Automated listing imports',
  'Central Your Day branding',
  'Weekly live coaching webinars',
  'SMS and email database activation coaching',
  'Anonymous buyer price opinions',
  'Separate buyer registrations',
  'Vendor reporting',
  'Auction reserve preparation support',
  'Harcourts leadership reporting',
  'Onboarding and technical support',
]);

/**
 * HPH launch case study: AGGREGATES ONLY, from the internal case study pack (verified Premarket production data, weekly
 * report method; snapshot 9 Dec 2026). No agent names, no property or vendor details, no HPH logo, no testimonials and
 * no sales outcomes: never add any here.
 *
 * EXTERNAL USE AWAITS LUKE'S SIGN-OFF on the open case-study decisions (naming, logo use and the other questions in the
 * case study pack). Until then this section exists only on the gated staging concept, under the concept notice.
 */
export const HPH_CASE_STUDY = Object.freeze({
  label: 'Harcourts Property Hub launch, 22 Oct – 9 Dec 2026',
  campaigns: 29,
  agents: 22,
  views: 2238,
  priceOpinions: 147,
  seriousBuyers: 7,
  repeatAgents: 7,
  firstHourOpinions: 17,
  method:
    'Verified Premarket production data, HPH weekly report method. Excludes test, demo and pre-launch campaigns, opinions flagged as tests, and suspected link-scanner views. Price opinions are anonymous buyer sentiment, not a valuation. No sales outcomes are implied.',
});

const n0 = (n) => new Intl.NumberFormat('en-AU').format(n);

/** The case study as displayed: every derived figure is computed from the aggregates, never typed in. */
export function caseStudyView(cs = HPH_CASE_STUDY) {
  const oneIn = Math.round(cs.views / cs.priceOpinions); // 2,238 ÷ 147 = 15.2 → "1 in 15"
  return {
    label: cs.label,
    method: cs.method,
    stats: [
      { key: 'campaigns', value: n0(cs.campaigns), label: 'campaigns' },
      { key: 'agents', value: n0(cs.agents), label: 'agents' },
      { key: 'views', value: n0(cs.views), label: 'property views', note: 'suspected link scanners excluded' },
      { key: 'opinions', value: n0(cs.priceOpinions), label: 'buyer price opinions' },
      { key: 'serious', value: n0(cs.seriousBuyers), label: 'serious (registered) buyers' },
    ],
    highlights: [
      { key: 'repeat', value: `${cs.repeatAgents} of ${cs.agents}`, label: 'agents ran more than one campaign' },
      { key: 'conversion', value: `1 in ${oneIn}`, label: 'views became a price opinion' },
      { key: 'speed', value: n0(cs.firstHourOpinions), label: 'opinions in the first hour of buyer traffic on one campaign' },
    ],
  };
}

/* ───────────── key dates ───────────── */

export const DATE_MILESTONES = Object.freeze([
  { key: 'registrationOpens', label: 'Registration opens' },
  { key: 'campaignsOpen', label: 'Sponsored campaigns open' },
  { key: 'yourDay', label: 'Your Day' },
  { key: 'closes', label: 'Sponsorship window closes' },
]);

export const TBC = 'To be confirmed';

/**
 * A key date as shown to people. While the dates are placeholders (or the value is missing or unreadable) this is
 * always "To be confirmed": a placeholder date is never presented as if it were confirmed.
 */
export function formatEventDate(iso, { placeholder = true, locale = 'en-AU' } = {}) {
  if (placeholder || typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return TBC;
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return TBC;
  // Date-only values: formatted in UTC so a browser in any time zone shows the same calendar day.
  return new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

/**
 * Key dates table. One column when Australia and New Zealand share the same dates, one per country otherwise.
 * The live event (when available) overrides the definition, including whether the dates are still placeholders.
 */
export function keyDatesView(def = YOURDAY, liveEvent = null) {
  const placeholder = typeof liveEvent?.datesPlaceholder === 'boolean' ? liveEvent.datesPlaceholder : def.dates.placeholder !== false;
  const codes = Object.keys(def.countries);
  const datesFor = (code) => ({ ...(def.dates[code] || {}), ...(liveEvent?.dates?.[code] || {}) });
  const same = codes.every((c) => DATE_MILESTONES.every(({ key }) => datesFor(c)[key] === datesFor(codes[0])[key]));
  const columns = same
    ? [{ code: codes.join('+'), label: countriesLabel(codes.map((c) => def.countries[c].name)), source: codes[0] }]
    : codes.map((c) => ({ code: c, label: def.countries[c].name, source: c }));
  const rows = DATE_MILESTONES.map(({ key, label }) => ({
    key,
    label,
    values: columns.map((col) => formatEventDate(datesFor(col.source)[key], { placeholder, locale: def.countries[col.source].locale })),
  }));
  return { placeholder, columns, rows };
}

/* ───────────── phone numbers ───────────── */

export const DIAL_CODES = Object.freeze([
  { code: '+61', country: 'AU', label: 'Australia (+61)', short: 'AU +61' },
  { code: '+64', country: 'NZ', label: 'New Zealand (+64)', short: 'NZ +64' },
]);

export const dialCodeFor = (country) => (country === 'NZ' ? '+64' : '+61');

/**
 * A mobile number as stored, in the same shape /join writes (`+61412345678`): the dial code followed by the local
 * number's digits, without a leading trunk zero. Australian mobiles have 9 digits after the zero; New Zealand mobiles
 * 8 to 10.
 */
export function normaliseMobile(dialCode, raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  const cc = dialCode.replace('+', '');
  if (digits.startsWith(cc) && digits.length > cc.length + 7) digits = digits.slice(cc.length); // pasted "61 412…"
  if (digits.startsWith('0')) digits = digits.slice(1);
  const valid = dialCode === '+64' ? digits.length >= 8 && digits.length <= 10 : dialCode === '+61' ? /^[45]\d{8}$/.test(digits) : false;
  return { digits, valid, full: `${dialCode}${digits}` };
}

/** Prefill: split a stored number into the selector's dial code and a readable local part. */
export function splitStoredPhone(phone) {
  const s = String(phone || '').replace(/[^\d+]/g, '');
  for (const { code } of DIAL_CODES) {
    if (s.startsWith(code)) return { dialCode: code, local: groupDigits(s.slice(code.length)) };
  }
  return { dialCode: '+61', local: s.startsWith('+') ? '' : groupDigits(s.replace(/^0/, '')) };
}

/** "412345678" → "412 345 678" (display only). */
export function groupDigits(digits) {
  const d = String(digits || '').replace(/\D/g, '').slice(0, 10);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)} ${d.slice(3)}`;
  return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
}

/* ───────────── forms ───────────── */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 8;

/** New-account form → field errors (empty object when valid). */
export function validateAccount(f) {
  const e = {};
  if (!f.firstName?.trim()) e.firstName = 'Enter your first name.';
  if (!f.lastName?.trim()) e.lastName = 'Enter your last name.';
  if (!EMAIL_RE.test(String(f.email || '').trim())) e.email = 'Enter a valid email address.';
  if (!normaliseMobile(f.dialCode, f.mobile).valid) e.mobile = 'Enter a valid mobile number.';
  if (String(f.password || '').length < MIN_PASSWORD) e.password = `Use at least ${MIN_PASSWORD} characters.`;
  return e;
}

/**
 * The users/{uid} document for a NEW account. Exactly the fields /join writes for an individual agent (join/page.js),
 * nothing more: firestore.rules forbids server-only fields at create, and anything event-specific is recorded by the
 * server when the agent applies. `now` is the Firestore Timestamp factory, passed in so this stays pure.
 */
export const JOIN_USER_FIELDS = Object.freeze([
  'activeCampaigns', 'availableCampaigns', 'avatar', 'buyerMetrics', 'created', 'email', 'firstName', 'lastName', 'phone',
  'companyName', 'mobileConfirmedAt', 'pro', 'agent', 'active', 'roles', 'showLeaderboard', 'tags', 'updatedAt',
]);

export function buildNewUserDoc(f, now) {
  return {
    activeCampaigns: 0,
    availableCampaigns: 9999,
    avatar: 'https://upload.wikimedia.org/wikipedia/commons/7/7c/Profile_avatar_placeholder_large.png?20150327203541',
    buyerMetrics: { budget: 0, cashBuyer: false, investor: false },
    created: now(),
    email: String(f.email).trim().toLowerCase(),
    firstName: f.firstName.trim(),
    lastName: f.lastName.trim(),
    phone: normaliseMobile(f.dialCode, f.mobile).full,
    // /join writes the agency name typed there (blank for an independent agent). The Harcourts office is collected by
    // the Your Day application instead and verified by the server, so nothing is guessed here.
    companyName: '',
    mobileConfirmedAt: now(),
    pro: true,
    agent: true,
    active: true,
    roles: ['agent'],
    showLeaderboard: true,
    tags: ['new'],
    updatedAt: now(),
  };
}

/** Application form → field errors. */
export function validateApplication(f) {
  const e = {};
  if (f.country !== 'AU' && f.country !== 'NZ') e.country = 'Choose Australia or New Zealand.';
  if (!f.officeName?.trim()) e.officeName = 'Enter your Harcourts office name.';
  if (!f.officeCity?.trim()) e.officeCity = 'Enter the town or city your office is in.';
  if (!normaliseMobile(f.dialCode, f.mobile).valid) e.mobile = 'Enter a valid mobile number.';
  if (f.acceptTerms !== true) e.acceptTerms = 'Please accept the Your Day participation terms to continue.';
  return e;
}

/** The POST /apply body (api-contract.md). */
export function buildApplyBody(f, def = YOURDAY) {
  return {
    country: f.country,
    officeName: f.officeName.trim(),
    officeCity: f.officeCity.trim(),
    mobile: normaliseMobile(f.dialCode, f.mobile).full,
    acceptTerms: true,
    termsVersion: def.termsVersion,
    // No leaderboard opt-in: being named in leadership reporting is part of the participation terms accepted here.
  };
}

/** The plain-English summary shown next to "I accept the participation terms" (the terms page has the detail). */
export const LEADERSHIP_REPORTING_SUMMARY =
  'Taking part includes appearing in Harcourts leadership reporting and the “Leading Your Day Agents” leaderboard: your photo, name, office, country and Your Day campaign totals. Buyer identities, individual price opinions and vendor details are never shown.';

/** Firebase auth error code → plain English. */
export function authErrorCopy(code) {
  switch (code) {
    case 'auth/email-already-in-use': return 'An account with this email already exists. Sign in with it instead.';
    case 'auth/invalid-email': return 'Please enter a valid email address.';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements': return 'Please choose a stronger password.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential': return 'That email and password don’t match a Premarket account.';
    case 'auth/too-many-requests': return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/user-disabled': return 'This account has been disabled. Please contact the Premarket team.';
    case 'auth/network-request-failed': return 'We couldn’t reach the server. Check your connection and try again.';
    default: return 'Something went wrong. Please try again.';
  }
}

/* ───────────── registration status ───────────── */

/** How the /me response should be presented. `kind` picks the screen; copy is plain English, never a promise. */
export function registrationView(me) {
  const p = me?.participant;
  if (p && p.status) return { kind: 'status', status: p.status };
  if (me?.eligibility && me.eligibility.canApply === false) return { kind: 'ineligible', reason: me.eligibility.reason || null };
  return { kind: 'apply' };
}

export const STATUS_COPY = Object.freeze({
  invited: {
    tone: 'success',
    title: 'Your Your Day workspace is ready',
    body: 'Premarket has already set up your details and the Your Day branding. Accept the participation terms to activate your workspace, then send us your property links from your dashboard.',
    cta: { href: `/${YOURDAY.slug}/activate`, label: 'Activate my workspace' },
  },
  applied: {
    tone: 'info',
    title: 'Registration received',
    body: 'Thank you. We’re checking your details against your Harcourts office. You’ll hear from us once your registration has been reviewed.',
    cta: { href: AGENT_DASHBOARD_PATH, label: 'Go to my Your Day dashboard' },
  },
  approved: {
    tone: 'success',
    title: 'You’re approved for Your Day',
    body: 'Your next step is to send us your property links from your Your Day dashboard. Premarket builds each campaign for you. A sponsored place is used only when Premarket confirms an eligible property.',
    cta: { href: AGENT_DASHBOARD_PATH, label: 'Go to my Your Day dashboard' },
  },
  waitlisted: {
    tone: 'neutral',
    title: 'You’re on the waitlist',
    body: `All ${YOURDAY.sponsorship.cap} sponsored places are allocated right now. If a place becomes available, we’ll be in touch.`,
  },
  declined: {
    tone: 'neutral',
    title: 'We can’t offer you a place this time',
    body: 'Your registration for Your Day wasn’t approved. Your Premarket account is not affected. If you think this is a mistake, please contact the Premarket team.',
    cta: { href: '/contact', label: 'Contact Premarket' },
  },
  withdrawn: {
    tone: 'neutral',
    title: 'Your registration was withdrawn',
    body: 'You’re no longer registered for Your Day. Your Premarket account is not affected. Contact the Premarket team if you’d like to rejoin.',
    cta: { href: '/contact', label: 'Contact Premarket' },
  },
  removed: {
    tone: 'neutral',
    title: 'Your place in Your Day has ended',
    body: 'You’re no longer part of Your Day 2027. Your Premarket account is not affected. Contact the Premarket team if you have questions.',
    cta: { href: '/contact', label: 'Contact Premarket' },
  },
});

export const statusCopy = (status) =>
  STATUS_COPY[status] || { tone: 'neutral', title: 'Registration received', body: 'We have your registration. Contact the Premarket team if you have questions.' };

/** Why an account can't apply (eligibility.reason or an /apply error reason). Unknown reasons get a safe generic line. */
export function ineligibleCopy(reason) {
  switch (reason) {
    case 'event-closed':
    case 'closed': return 'Registration for Your Day 2027 has closed.';
    case 'event-paused':
    case 'paused': return 'Registration is paused at the moment. Please check back soon.';
    case 'preview':
    case 'not-open':
    case 'event-not-open': return 'Registration isn’t open yet. Please check back soon.';
    case 'cap-reached': return `All ${YOURDAY.sponsorship.cap} sponsored places have been allocated.`;
    case 'already-applied': return 'You’ve already registered for Your Day.';
    case 'not-agent': return 'Your Day is for real estate agents. This account isn’t set up as an agent account.';
    case 'country': return 'Your Day is open to agents in Australia and New Zealand.';
    default: return 'This account can’t register for Your Day at the moment. Please contact the Premarket team if you think this is a mistake.';
  }
}
