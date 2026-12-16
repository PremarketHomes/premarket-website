/**
 * Harcourts Your Day 2027: the event's STATIC definition (copy, branding, defaults). Safe for client and server.
 *
 * Runtime state (status, live limits, counters, leadership grants) lives in the server-only `events/{id}` document and
 * is never decided by anything here. Values below are the defaults a superadmin starts from, and placeholders where a
 * commercial decision is still open (each placeholder is marked PLACEHOLDER and listed in the decisions register).
 *
 * Nothing about Your Day is hardcoded elsewhere: shared code takes an event definition from EVENTS.
 */

export const YOURDAY_ID = 'yourday-2027';

export const YOURDAY = Object.freeze({
  id: YOURDAY_ID,
  slug: 'yourday',
  name: 'Harcourts Your Day 2027',
  shortName: 'Your Day',
  partner: Object.freeze({
    name: 'Harcourts',
    // No Harcourts logo is used until Harcourts supplies and approves one: the page shows a text wordmark instead
    // (same rule as office landing pages: never an invented or unapproved logo).
    logo: null,
  }),
  // Proposed partnership concept: shown on every co-branded screen until Harcourts approves the branding.
  conceptNotice: 'Proposed partnership concept: subject to Harcourts approval. Not a public offer.',
  brand: Object.freeze({
    navy: '#001f49', // HPH design language
    blue: '#00aeef',
    ink: '#0b1b33',
    gold: '#c9a227',
  }),
  countries: Object.freeze({
    AU: Object.freeze({ code: 'AU', name: 'Australia', currency: 'AUD', timezone: 'Australia/Sydney', locale: 'en-AU' }),
    NZ: Object.freeze({ code: 'NZ', name: 'New Zealand', currency: 'NZD', timezone: 'Pacific/Auckland', locale: 'en-NZ' }),
  }),
  sponsorship: Object.freeze({
    cap: 100,
    valueAmount: 200,
    valueCurrency: 'AUD',
    payableAmount: 0,
    perAgentLimit: 1, // no office or geographic quotas: places are first come, first served across AU and NZ
    reservationTtlHours: 72,
    requiresApproval: true,
  }),
  // PLACEHOLDER dates (decisions register #1). Shown as "to be confirmed" in the UI while placeholder is true.
  dates: Object.freeze({
    placeholder: true,
    AU: Object.freeze({ registrationOpens: '2027-02-01', campaignsOpen: '2027-02-08', yourDay: '2027-03-20', closes: '2027-04-30' }),
    NZ: Object.freeze({ registrationOpens: '2027-02-01', campaignsOpen: '2027-02-08', yourDay: '2027-03-20', closes: '2027-04-30' }),
  }),
  termsVersion: 'yourday-2027-draft-1',
});

export const EVENTS = Object.freeze({ [YOURDAY_ID]: YOURDAY });

export const COUNTRY_CODES = Object.freeze(['AU', 'NZ']);

export const isCountry = (c) => COUNTRY_CODES.includes(c);

/** Format money in its own currency. Never mixes: callers pass the currency of the figure. */
export function formatMoney(amount, currency, { decimals = 0 } = {}) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '–';
  // en-AU renders AUD as "$200" and NZD as "NZ$200"; AUD gets an explicit "A" so the two can never be confused.
  const s = new Intl.NumberFormat('en-AU', { style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
  return currency === 'AUD' ? `A${s}` : s;
}
