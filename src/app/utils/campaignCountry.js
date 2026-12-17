// A campaign's country: 'AU' (also when the field is absent: every campaign before New Zealand support) or 'NZ'.
// Pure: no imports; used by the browser and the server.
//
// The country is an explicit choice made when the campaign is created (the Add Campaign wizard's "Property in New
// Zealand?" control, or ?country=NZ). It is never inferred from an address, a phone number or anything else, and
// Australia is never turned into New Zealand silently. Only New Zealand campaigns store it (`country: 'NZ'`,
// `currency: 'NZD'`), so Australian campaign documents are exactly as before.
//
// Display only: which address rules apply, how money is labelled and which calendar report days use.

export function normalizeCountry(value) {
  return typeof value === 'string' && value.trim().toUpperCase() === 'NZ' ? 'NZ' : 'AU';
}

/** The country of a campaign document (absent or anything other than 'NZ' = Australia). */
export const countryOf = (property) => normalizeCountry(property?.country);

export const isNewZealand = (country) => normalizeCountry(country) === 'NZ';

/**
 * New Zealand campaigns switched on for this deployment (NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED=1: staging only; off in
 * production). On the server this is read at run time. Billing relies on it: a campaign's `country` field is written by
 * its owner, so while New Zealand campaigns are off it must never change how a campaign is billed.
 */
export const nzCampaignsEnabled = (env = process.env) => env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED === '1';

/** AU -> AUD, NZ -> NZD, anything else -> AUD. */
export const currencyForCountry = (country) => (isNewZealand(country) ? 'NZD' : 'AUD');

/** The campaign-level fields a new campaign stores: none for Australia (documents unchanged), country + currency for NZ. */
export const campaignCountryFields = (country) => (isNewZealand(country) ? { country: 'NZ', currency: 'NZD' } : {});

/**
 * Names the currency on an en-AU "$" amount: AUD exactly as given ("$1,250,000"), NZD as "NZ$1,250,000" (same digits
 * and style). Intl's own NZD symbol depends on the locale data ("NZD 1,250,000" in en-AU), so it is not used.
 */
export function labelCurrency(formatted, currency = 'AUD') {
  return currency === 'NZD' && typeof formatted === 'string' ? formatted.replace('$', 'NZ$') : formatted;
}

/**
 * The time zone report days and weeks are counted in. Australia: Brisbane (UTC+10, no daylight saving), exactly as
 * before. New Zealand: Auckland time, with daylight saving.
 */
export const timeZoneForCountry = (country) => (isNewZealand(country) ? 'Pacific/Auckland' : 'Australia/Brisbane');

/**
 * A report day ('YYYY-MM-DD', a calendar day in the campaign's report time zone) as a Date, for charts and labels.
 * Australia: midnight Brisbane, exactly as before. New Zealand: midnight UTC of that calendar day, so it is shown as
 * that same day when formatted with timeZone 'UTC' (reportDayLabelZone), whatever the viewer's own time zone.
 */
export const reportDayDate = (day, country) => (isNewZealand(country) ? new Date(`${day}T00:00:00Z`) : new Date(`${day}T00:00:00+10:00`));

/** The timeZone option to format a reportDayDate with: undefined for Australia (unchanged), 'UTC' for New Zealand. */
export const reportDayLabelZone = (country) => (isNewZealand(country) ? 'UTC' : undefined);
