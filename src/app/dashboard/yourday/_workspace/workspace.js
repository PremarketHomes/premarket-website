/**
 * Harcourts Your Day 2027: the agent's own workspace (/dashboard/yourday). Pure helpers (no React, no Firebase), so
 * they are unit-tested (tests/unit/yourday-workspace.test.js).
 *
 * Everything shown comes from GET /api/events/yourday-2027/me ("Agent" in docs/yourday/api-contract.md). Nothing here
 * decides a permission: the server decides who may reserve, and re-checks every action.
 */

import { YOURDAY, formatMoney } from '../../../utils/events/yourday';
import { ME_URL, REGISTER_PATH, TERMS_PATH, AGENT_DASHBOARD_PATH, DATE_MILESTONES, formatEventDate, TBC } from '../../../yourday/_lib/landing';

export { ME_URL, REGISTER_PATH, TERMS_PATH, TBC };
export const WORKSPACE_PATH = AGENT_DASHBOARD_PATH; // '/dashboard/yourday'
export const RESERVE_URL = `/api/events/${YOURDAY.id}/reserve`;
export const OVERVIEW_PATH = `/${YOURDAY.slug}`;
export const CONTACT_PATH = '/contact';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/* ───────────── which screen ───────────── */

/** Participant statuses that have their own screen. */
const PARTICIPANT_STATES = new Set(['applied', 'waitlisted', 'declined', 'withdrawn', 'removed']);

const ms = (iso) => {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** The reservation still holding a place at `nowMs` (soonest to expire first), or null. */
export function liveReservation(allocations, nowMs = Date.now()) {
  return list(allocations)
    .filter((a) => a.status === 'reserved' && ms(a.expiresAt) != null && ms(a.expiresAt) > nowMs && typeof a.id === 'string' && a.id)
    .sort((a, b) => ms(a.expiresAt) - ms(b.expiresAt))[0] || null;
}

/** The most recent reservation that lapsed without being used (expired, or still 'reserved' but past its expiry). */
export function lapsedReservation(allocations, nowMs = Date.now()) {
  return list(allocations)
    .filter((a) => a.status === 'expired' || (a.status === 'reserved' && ms(a.expiresAt) != null && ms(a.expiresAt) <= nowMs))
    .sort((a, b) => (ms(b.expiresAt) || 0) - (ms(a.expiresAt) || 0))[0] || null;
}

/**
 * The screen for a /me payload:
 *   none                        no application yet
 *   applied | waitlisted | declined | withdrawn | removed
 *   approved                    approved, no live reservation, a sponsored place still to use: "Reserve"
 *   reserved                    a live reservation: "Create my sponsored campaign"
 *   redeemed                    the agent's sponsored place(s) are used: their campaigns and results
 * An unknown participant status is shown as 'applied' (received, nothing promised).
 */
export function workspaceState(me, nowMs = Date.now()) {
  const p = me?.participant;
  if (!p || typeof p !== 'object' || !p.status) return 'none';
  if (p.status !== 'approved') return PARTICIPANT_STATES.has(p.status) ? p.status : 'applied';
  if (liveReservation(me.allocations, nowMs)) return 'reserved';
  const s = me.sponsorship || {};
  const limit = Number.isFinite(s.limit) ? s.limit : YOURDAY.sponsorship.perAgentLimit;
  const usedAllocations = list(me.allocations).filter((a) => a.status === 'redeemed').length;
  const used = Math.max(Number.isFinite(s.used) ? s.used : 0, usedAllocations, list(me.campaigns).length);
  return used >= limit ? 'redeemed' : 'approved';
}

/** Short status label for the page header. */
export const STATE_LABEL = Object.freeze({
  none: 'Not registered',
  applied: 'Application received',
  waitlisted: 'On the waitlist',
  declined: 'Not approved this time',
  withdrawn: 'Application withdrawn',
  removed: 'Participation ended',
  approved: 'Approved',
  reserved: 'Place reserved',
  redeemed: 'Sponsored campaign created',
});

/**
 * Which "How Your Day works" step the agent is on (1 Register, 2 Reserve your place, 3 Create and follow); null when
 * the agent isn't taking part (declined, withdrawn, removed).
 */
export function currentStep(state) {
  switch (state) {
    case 'none':
    case 'applied': return 1;
    case 'approved':
    case 'waitlisted': return 2;
    case 'reserved':
    case 'redeemed': return 3;
    default: return null;
  }
}

/* ───────────── copy ───────────── */

/** Screens that are a status message (no action other than a link). */
export const STATUS_COPY = Object.freeze({
  applied: {
    tone: 'info',
    title: 'Application received',
    body: 'Thanks for applying for Your Day 2027. We’re checking your details against your Harcourts office.',
    next: [
      'We review your application and confirm you’re with a Harcourts office.',
      'We let you know as soon as you’re approved.',
      'Then come back here to reserve your sponsored campaign place and create your campaign.',
    ],
  },
  waitlisted: {
    tone: 'info',
    title: 'You’re on the waitlist',
    body: 'All sponsored places are currently taken. You’ll be offered one if a place frees up, and it will appear right here, ready for you to create your campaign.',
    next: [
      'Places free up when a reservation isn’t used in time.',
      'You don’t need to do anything to keep your spot on the waitlist.',
    ],
  },
  declined: {
    tone: 'neutral',
    title: 'We can’t offer you a place this time',
    body: 'Thank you for applying. Your application for Your Day 2027 wasn’t approved on this occasion. Your Premarket account and campaigns aren’t affected.',
    help: 'If you think this is a mistake, the Premarket team is happy to help.',
  },
  withdrawn: {
    tone: 'neutral',
    title: 'Your application was withdrawn',
    body: 'You’re no longer registered for Your Day 2027. Your Premarket account and campaigns aren’t affected.',
    help: 'If you’d like to take part after all, please get in touch with the Premarket team.',
  },
  removed: {
    tone: 'neutral',
    title: 'Your place in Your Day 2027 has ended',
    body: 'You’re no longer taking part in Your Day 2027. Your Premarket account isn’t affected, and any campaign you’ve already created stays yours.',
    help: 'If you have any questions, the Premarket team is happy to help.',
  },
});

/** What a failed reservation means for the agent. `httpStatus` 0 = no response (offline). */
export function reserveErrorCopy(reason, httpStatus = 409) {
  switch (reason) {
    case 'cap-reached':
      return { tone: 'info', title: 'All sponsored places are taken right now', text: 'Every sponsored place is currently reserved or in use. Places sometimes free up when a reservation isn’t used, so please check back soon.' };
    case 'limit-reached':
      return { tone: 'info', title: 'You already hold your sponsored place', text: 'Your place is already reserved or used, so there was nothing more to reserve. This page now shows it.' };
    case 'not-approved':
      return { tone: 'info', title: 'Your application isn’t approved yet', text: 'You can reserve a place once your application is approved. This page now shows your current status.' };
    case 'event-closed':
      return { tone: 'info', title: 'Sponsored places aren’t open right now', text: 'Reservations are not open at the moment. Please check back soon.' };
    case 'busy':
      return { tone: 'error', title: 'Lots of agents are reserving right now', text: 'We couldn’t complete your reservation just now. Please try again in a moment.' };
    default:
      if (httpStatus === 503) return reserveErrorCopy('busy');
      return { tone: 'error', title: 'We couldn’t reserve your place', text: httpStatus === 0 ? 'We couldn’t reach Premarket. Check your connection and try again.' : 'Something went wrong. Please try again in a moment.' };
  }
}

/** The result of POST /reserve, as a notice for the page. */
export function reserveOutcome(httpStatus, body) {
  if (httpStatus >= 200 && httpStatus < 300 && body?.allocation) {
    return { ok: true, notice: { tone: 'success', title: 'Your sponsored place is reserved', text: 'Create your campaign before the reservation expires.' } };
  }
  return { ok: false, notice: reserveErrorCopy(body?.reason || null, httpStatus) };
}

/* ───────────── links ───────────── */

/** Add Campaign, starting the sponsored campaign for this reservation. New Zealand agents start in New Zealand mode. */
export function createCampaignHref(allocationId, country) {
  const q = new URLSearchParams({ event: YOURDAY.id, allocation: String(allocationId || '') });
  if (country === 'NZ') q.set('country', 'NZ');
  return `/dashboard/add?${q.toString()}`;
}

/** The agent's own campaign page in the dashboard. */
export const campaignHref = (propertyId) => `/dashboard/property/${encodeURIComponent(propertyId)}`;

/** The public (buyer) page from the payload, only when it is a same-site path. */
export function safeCampaignUrl(url) {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') ? url : null;
}

/* ───────────── dates and time ───────────── */

/** Country details (time zone, locale) for a participant country; Australia when unknown. */
export const countryInfo = (country) => YOURDAY.countries[country] || YOURDAY.countries.AU;

/** "Fri, 19 Feb 2027, 5:00 pm AEDT": a moment, in the agent's country time zone (Sydney or Auckland). */
export function formatLocalDateTime(iso, country) {
  const t = ms(iso);
  if (t == null) return null;
  const c = countryInfo(country);
  return new Intl.DateTimeFormat(c.locale, {
    timeZone: c.timezone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(t));
}

/** "9 Feb 2027": the calendar day of a moment, in the agent's country time zone. */
export function formatLocalDate(iso, country) {
  const t = ms(iso);
  if (t == null) return null;
  const c = countryInfo(country);
  return new Intl.DateTimeFormat(c.locale, { timeZone: c.timezone, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(t));
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Time left on a reservation: { text: '2 days 5 hours left', urgent, expired }. `urgent` under 12 hours. null when the
 * expiry is unknown.
 */
export function timeRemaining(iso, nowMs = Date.now()) {
  const t = ms(iso);
  if (t == null) return null;
  const left = t - nowMs;
  if (left <= 0) return { text: 'Expired', urgent: true, expired: true };
  const mins = Math.floor(left / MINUTE);
  const days = Math.floor(mins / (24 * 60));
  const hours = Math.floor((mins % (24 * 60)) / 60);
  const minutes = mins % 60;
  let text;
  if (mins < 1) text = 'Less than a minute left';
  else if (days >= 1) text = `${plural(days, 'day')}${hours ? ` ${plural(hours, 'hour')}` : ''} left`;
  else if (hours >= 1) text = `${plural(hours, 'hour')}${minutes ? ` ${plural(minutes, 'minute')}` : ''} left`;
  else text = `${plural(minutes, 'minute')} left`;
  return { text, urgent: left < 12 * HOUR, expired: false };
}

/**
 * Key dates for the agent's country. Confirmed dates are shown only when the server says they are no longer
 * placeholders (`event.datesPlaceholder === false`); otherwise `confirmed: false` and the page says "Dates to be confirmed".
 */
export function eventDatesView(event, country) {
  if (!event || event.datesPlaceholder !== false) return { confirmed: false, rows: [] };
  const c = countryInfo(country);
  const dates = event.dates?.[c.code] || {};
  const rows = DATE_MILESTONES
    .map(({ key, label }) => ({ key, label, value: formatEventDate(dates[key], { placeholder: false, locale: c.locale }) }))
    .filter((r) => r.value !== TBC);
  return rows.length ? { confirmed: true, country: c.name, rows } : { confirmed: false, rows: [] };
}

/* ───────────── figures ───────────── */

/** Sponsorship value and what the agent pays, from the payload (the event definition when absent). */
export function sponsorshipFigures(me) {
  const s = me?.sponsorship;
  const value = s?.valuePerCampaign && Number.isFinite(s.valuePerCampaign.amount)
    ? formatMoney(s.valuePerCampaign.amount, s.valuePerCampaign.currency || YOURDAY.sponsorship.valueCurrency)
    : formatMoney(YOURDAY.sponsorship.valueAmount, YOURDAY.sponsorship.valueCurrency);
  const payableAmount = s?.payable && Number.isFinite(s.payable.amount) ? s.payable.amount : YOURDAY.sponsorship.payableAmount;
  // Nothing is payable: "$0" reads the same in either country, so it carries no currency prefix (as on the landing page).
  const payable = payableAmount === 0 ? '$0' : formatMoney(payableAmount, s?.payable?.currency || YOURDAY.sponsorship.valueCurrency);
  const limit = Number.isFinite(s?.limit) ? s.limit : YOURDAY.sponsorship.perAgentLimit;
  return { value, payable, limit, used: Number.isFinite(s?.used) ? s.used : 0 };
}

/** "37 of 100 sponsored places remaining" from the public event figures; null when the server sent none. */
export function placesLine(event) {
  const n = event?.placesRemaining;
  const cap = event?.sponsorship?.cap ?? YOURDAY.sponsorship.cap;
  if (!Number.isFinite(n) || n < 0) return null;
  if (n === 0) return `All ${cap} sponsored places are currently reserved or in use`;
  return `${n} of ${cap} sponsored places remaining`;
}

export const fmtCount = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-AU') : '–');

/** Campaign status pill. */
export const CAMPAIGN_STATUS = Object.freeze({
  live: { label: 'Live', hint: 'Visible to buyers', className: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20' },
  // The app calls this "Private" (the pill on the campaign page): not listed publicly yet. The agent makes it Public there.
  hidden: { label: 'Private', hint: 'Not listed yet: open the campaign and switch Private to Public when you’re ready', className: 'bg-slate-100 text-slate-700 ring-slate-500/20' },
  sold: { label: 'Sold', hint: 'Marked as sold', className: 'bg-sky-50 text-sky-800 ring-sky-600/20' },
  archived: { label: 'Archived', hint: 'Archived', className: 'bg-slate-100 text-slate-700 ring-slate-500/20' },
});
export const campaignStatus = (status) => CAMPAIGN_STATUS[status] || { label: 'Unavailable', hint: '', className: 'bg-slate-100 text-slate-700 ring-slate-500/20' };

/** The three counts shown per campaign (never buyer details). */
export const CAMPAIGN_METRICS = Object.freeze([
  { key: 'views', label: 'Views' },
  { key: 'priceOpinions', label: 'Price opinions' },
  { key: 'registrations', label: 'Registered buyers' },
]);
