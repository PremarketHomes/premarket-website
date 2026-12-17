/**
 * Harcourts Your Day 2027: the event's STATIC definition (copy, branding, defaults). Safe for client and server.
 *
 * Runtime state (status, live limits, counters, leadership grants) lives in the server-only `events/{id}` document and
 * is never decided by anything here. Values below are the defaults a superadmin starts from, and placeholders where a
 * commercial decision is still open (each placeholder is marked PLACEHOLDER and listed in the decisions register).
 *
 * Nothing about Your Day is hardcoded elsewhere: shared code takes an event definition from EVENTS.
 */

import { YOURDAY_BRANDING } from './yourdayBranding';

export const YOURDAY_ID = 'yourday-2027';

export const YOURDAY = Object.freeze({
  id: YOURDAY_ID,
  slug: 'yourday',
  name: 'Harcourts Your Day 2027',
  shortName: 'Your Day',
  // Branding is managed centrally in yourdayBranding.js (the single source for every Your Day surface). These three
  // keep their existing shapes for the pages that read them.
  partner: Object.freeze({
    name: YOURDAY_BRANDING.partner.name,
    // No Harcourts logo is used until Harcourts supplies and approves one: the page shows a text wordmark instead
    // (same rule as office landing pages: never an invented or unapproved logo).
    logo: YOURDAY_BRANDING.partner.logo,
  }),
  // Proposed partnership concept: shown on every co-branded screen until Harcourts approves the branding.
  conceptNotice: YOURDAY_BRANDING.conceptNotice,
  brand: Object.freeze({
    navy: YOURDAY_BRANDING.colors.navy, // HPH design language
    blue: YOURDAY_BRANDING.colors.blue,
    ink: YOURDAY_BRANDING.colors.ink,
    gold: YOURDAY_BRANDING.colors.gold,
  }),
  countries: Object.freeze({
    AU: Object.freeze({ code: 'AU', name: 'Australia', currency: 'AUD', timezone: 'Australia/Sydney', locale: 'en-AU' }),
    NZ: Object.freeze({ code: 'NZ', name: 'New Zealand', currency: 'NZD', timezone: 'Pacific/Auckland', locale: 'en-NZ' }),
  }),
  sponsorship: Object.freeze({
    cap: 100,
    // The standard Premarket campaign price (A$199) is the value of each sponsored campaign: 100 × A$199 = A$19,900,
    // presented as "approximately A$20,000" only where the exact figure is also shown (see landing.js headlineTotal).
    valueAmount: 199,
    valueCurrency: 'AUD',
    payableAmount: 0,
    // No per-agent, per-office or per-country limit by default: an agent may submit several properties, and each
    // eligible property takes one place from the combined 100 (AU + NZ). null = no limit; a Premarket admin may set one
    // (1–100) in the console. The 100-place cap is structural and separate.
    perAgentLimit: null,
    // A place is reserved for one property submission when Premarket confirms it eligible, and redeemed when its
    // campaign is created. An unused reservation lapses after this long (or is released by an admin).
    reservationTtlHours: 72,
    requiresApproval: true,
  }),
  // Fully managed service: the agent submits a link to their existing online listing; Premarket imports it, reviews it,
  // applies the Your Day branding and creates the campaign. Agents never build campaigns themselves in Your Day.
  submissions: Object.freeze({
    maxPerAgentPerDay: 20, // abuse guard only (not a campaign limit)
    maxOpenPerAgent: 50,
  }),
  support: Object.freeze({
    email: 'knockknock@premarket.homes',
    hours: 'Monday to Friday, 9 am to 5 pm (Brisbane time)',
  }),
  // PLACEHOLDER dates (decisions register #1). Shown as "to be confirmed" in the UI while placeholder is true.
  dates: Object.freeze({
    placeholder: true,
    AU: Object.freeze({ registrationOpens: '2027-02-01', campaignsOpen: '2027-02-08', yourDay: '2027-03-20', closes: '2027-04-30' }),
    NZ: Object.freeze({ registrationOpens: '2027-02-01', campaignsOpen: '2027-02-08', yourDay: '2027-03-20', closes: '2027-04-30' }),
  }),
  // draft-2 (2026-12-16): A$199 value; participation includes being named in Harcourts leadership reporting (no
  // individual opt-out toggle).
  // draft-3 (2026-12-17): fully managed service; several properties per agent; the agent confirms they are authorised
  // to use their listing content (and the vendor agrees) when they submit a property link.
  // Bump this whenever the terms text changes: agents then accept the new version.
  termsVersion: 'yourday-2027-draft-3',
  // Terms versions whose text discloses that participating agents are named (name, photo, office, country, campaign
  // totals) in authorised Harcourts leadership reporting. An agent who accepted an EARLIER version is named only if
  // they opted in under it (their recorded `leadershipNameConsent`), so no earlier choice is ever overridden.
  namedReportingTermsVersions: Object.freeze(['yourday-2027-draft-2', 'yourday-2027-draft-3']),
});

export const EVENTS = Object.freeze({ [YOURDAY_ID]: YOURDAY });

export const COUNTRY_CODES = Object.freeze(['AU', 'NZ']);

export const isCountry = (c) => COUNTRY_CODES.includes(c);

/** Format money in its own currency. Never mixes: callers pass the currency of the figure. */
export function formatMoney(amount, currency, { decimals = 0 } = {}) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '–';
  // Always "A$200" / "NZ$200", whatever the runtime's locale data (Node's en-AU data renders NZD as "NZD 200"), so the
  // two currencies can never be confused.
  const s = new Intl.NumberFormat('en-AU', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
  if (currency === 'AUD') return s.replace('$', 'A$');
  if (currency === 'NZD') return s.replace('$', 'NZ$');
  return s;
}
