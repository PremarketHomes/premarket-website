/**
 * Harcourts Your Day 2027: the agent's own workspace (/dashboard/yourday). Pure helpers (no React, no Firebase), so
 * they are unit-tested (tests/unit/yourday-workspace.test.js, tests/unit/yourday-submit-property.test.js).
 *
 * A fully managed service: the agent submits a link to their existing online listing and Premarket's team imports it,
 * reviews it, applies the Your Day branding and creates the campaign. Agents never reserve places or build campaigns
 * here. Everything shown comes from GET /api/events/yourday-2027/me (docs/yourday/api-contract.md, extended by
 * docs/yourday/submissions-contract.md). Nothing here decides a permission: the server decides, and re-checks every
 * action.
 */

import { YOURDAY, formatMoney } from '../../../utils/events/yourday';
import { agentStatusOf } from '../../../utils/events/submissions';
import { formatCurrency } from '../../../utils/formatters';
import { ME_URL, REGISTER_PATH, TERMS_PATH, AGENT_DASHBOARD_PATH, DATE_MILESTONES, formatEventDate, TBC } from '../../../yourday/_lib/landing';

export { ME_URL, REGISTER_PATH, TERMS_PATH, TBC };
export const WORKSPACE_PATH = AGENT_DASHBOARD_PATH; // '/dashboard/yourday'
export const SUBMISSIONS_URL = `/api/events/${YOURDAY.id}/submissions`;
export const submissionUrl = (id) => `${SUBMISSIONS_URL}/${encodeURIComponent(String(id || ''))}`;
export const OVERVIEW_PATH = `/${YOURDAY.slug}`;
export const CONTACT_PATH = '/contact';

export const MAX_NOTE = 1000;
export const MAX_REPLY = 2000;
export const MAX_URL = 2048;

const ms = (iso) => {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const text = (v) => (typeof v === 'string' ? v.trim() : '');

/* ───────────── which screen ───────────── */

/** Participant statuses that have their own message screen. */
const PARTICIPANT_STATES = new Set(['applied', 'waitlisted', 'declined', 'withdrawn', 'removed']);

/**
 * The screen for a /me payload:
 *   none                        no application yet
 *   applied | waitlisted | declined | withdrawn | removed
 *   approved                    a participating agent: submit properties, follow them, share campaigns
 * An unknown participant status is shown as 'applied' (received, nothing promised). ('invited' never reaches the view:
 * the container sends the agent to activation first.)
 */
export function workspaceState(me) {
  const p = me?.participant;
  if (!p || typeof p !== 'object' || !p.status) return 'none';
  if (p.status === 'approved') return 'approved';
  return PARTICIPANT_STATES.has(p.status) ? p.status : 'applied';
}

/** Short status label for the page header. */
export const STATE_LABEL = Object.freeze({
  none: 'Not registered',
  applied: 'Application received',
  waitlisted: 'On the waitlist',
  declined: 'Not approved this time',
  withdrawn: 'Application withdrawn',
  removed: 'Participation ended',
  approved: 'Participating',
});

/** The four steps of the managed service, shown in "How Your Day works". */
export const STEPS = Object.freeze([
  { title: 'Register', body: 'Register with your Harcourts office details. We confirm you’re a Harcourts agent.' },
  { title: 'Submit your property link', body: 'Paste the link to your existing online listing. Nothing else to fill in, upload or design.' },
  { title: 'We prepare your campaign', body: 'Our team imports the listing, checks it, applies the Your Day branding and launches the campaign.' },
  { title: 'Share and follow', body: 'Send your Email and SMS links from your own CRM, then follow views, price opinions and registered buyers here.' },
]);

/**
 * Which step the agent is on (1 Register, 2 Submit, 3 We prepare, 4 Share and follow); null when the agent isn't
 * taking part (declined, withdrawn, removed).
 */
export function currentStep(state, me = null) {
  switch (state) {
    case 'none':
    case 'applied':
    case 'waitlisted': return 1;
    case 'approved': {
      if (list(me?.campaigns).length > 0) return 4;
      if (list(me?.submissions).some((s) => ['received', 'importing', 'review', 'needs_info', 'reserved', 'waitlisted'].includes(s.status))) return 3;
      return 2;
    }
    default: return null;
  }
}

/* ───────────── status screens ───────────── */

export const STATUS_COPY = Object.freeze({
  applied: {
    tone: 'info',
    title: 'Application received',
    body: 'Thanks for applying for Your Day 2027. We’re checking your details against your Harcourts office.',
    next: [
      'We review your application and confirm you’re with a Harcourts office.',
      'We let you know as soon as you’re approved.',
      'Then submit your property links here. Our team prepares each campaign for you.',
    ],
  },
  waitlisted: {
    tone: 'info',
    title: 'You’re on the waitlist',
    body: 'All sponsored places are currently allocated. If places become available, you’ll be able to submit your properties right here.',
    next: [
      'Places become available when a property doesn’t go ahead.',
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
    body: 'You’re no longer taking part in Your Day 2027. Your Premarket account isn’t affected, and any campaign already created stays yours.',
    help: 'If you have any questions, the Premarket team is happy to help.',
  },
});

/* ───────────── Submit Property ───────────── */

export const SUBMIT_COPY = Object.freeze({
  heading: 'Submit your property',
  intro: 'Paste the link to your existing online property listing and our team will take care of the rest.',
  urlLabel: 'Listing link',
  urlHint: 'The full web address of the property’s listing page, starting with https://',
  noteLabel: 'Note for our team (optional)',
  noteHint: 'For example, the auction date or anything that has changed since the listing was published.',
  confirm: 'I’m authorised to provide this listing’s content and photography for my Your Day campaign, and my vendor agrees.',
  button: 'Submit property',
});

/** A listing link the agent typed: trimmed; an https URL or null. */
export function listingUrl(raw) {
  const s = text(raw);
  if (!s || s.length > MAX_URL) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && u.hostname.includes('.') ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Checks before sending (the server checks again). { url?, confirm?, note? } messages; empty when fine. */
export function validateSubmission({ url, note = '', confirmAuthorised } = {}) {
  const errors = {};
  if (!text(url)) errors.url = 'Paste the link to your property’s listing.';
  else if (!listingUrl(url)) errors.url = 'Enter the full link, starting with https://';
  if (text(note).length > MAX_NOTE) errors.note = `Keep the note under ${MAX_NOTE.toLocaleString('en-AU')} characters.`;
  if (confirmAuthorised !== true) errors.confirm = 'Please confirm you’re authorised to provide this listing’s content and photography, and that your vendor agrees.';
  return errors;
}

/** POST /submissions body: { url, note?, confirmAuthorised: true } (note only when there is one). */
export function buildSubmitBody({ url, note = '' } = {}) {
  const n = text(note).slice(0, MAX_NOTE);
  return { url: listingUrl(url) || text(url), ...(n ? { note: n } : {}), confirmAuthorised: true };
}

/** Friendly copy for each server reason (and the success kinds). `field` says where focus should go. */
const SUBMIT_REASON_COPY = {
  created: { tone: 'success', title: 'Property received', text: 'Thanks! Our team will import your listing and prepare your campaign. You can follow its progress under My properties.' },
  existing: { tone: 'info', title: 'You’ve already submitted this property', text: 'It’s already in My properties below, so there’s nothing more to do.' },
  duplicate: { tone: 'info', title: 'This property has already been submitted', text: 'Someone has already submitted this listing for Your Day. Our team will confirm the details with you.' },
  'invalid-url': { tone: 'error', title: 'That link doesn’t look right', text: 'Paste the full web address of the listing, starting with https://', field: 'url', fieldText: 'Enter the full link, starting with https://' },
  'unsupported-url': { tone: 'error', title: 'We can’t use that link', text: 'Please use the link to the property’s own listing page (for example on your Harcourts office website), not a search page, social media post or file.', field: 'url', fieldText: 'Use the link to the property’s own listing page.' },
  'confirm-required': { tone: 'error', title: 'Please confirm you’re authorised', text: 'Tick the box to confirm you’re authorised to provide this listing’s content and photography, and that your vendor agrees.', field: 'confirm', fieldText: 'Tick this box to continue.' },
  'not-approved': { tone: 'error', title: 'Your participation isn’t approved yet', text: 'You can submit properties once your Your Day registration is approved. This page now shows your current status.' },
  'not-activated': { tone: 'error', title: 'Finish setting up your account first', text: 'Activate your Your Day account, then submit your property.', action: 'activate' },
  'too-many': { tone: 'error', title: 'That’s a lot of properties for one day', text: 'To keep things safe there’s a daily limit on new submissions. Please try again tomorrow, or contact us and we’ll help.' },
  'event-closed': { tone: 'info', title: 'Property submissions aren’t open right now', text: 'Please check back soon. Nothing has been submitted.' },
  offline: { tone: 'error', title: 'We couldn’t reach Premarket', text: 'Check your connection and try again. Your link hasn’t been submitted yet.' },
  failed: { tone: 'error', title: 'We couldn’t submit your property', text: 'Something went wrong. Please try again in a moment.' },
};
export const SUBMIT_REASONS = Object.freeze(Object.keys(SUBMIT_REASON_COPY));

/**
 * The result of POST /submissions: { ok, kind, clear, notice: { tone, title, text, field?, action? }, submission }.
 * `ok` = the property is (now or already) with Premarket; `clear` = empty the form. `httpStatus` 0 = no response.
 */
export function submitOutcome(httpStatus, body) {
  const submission = body?.submission && typeof body.submission === 'object' ? body.submission : null;
  let kind;
  if (httpStatus >= 200 && httpStatus < 300 && submission) {
    if (body.existing === true) kind = 'existing';
    else if (submission.status === 'duplicate') kind = 'duplicate';
    else kind = 'created';
  } else if (httpStatus === 0) {
    kind = 'offline';
  } else {
    const reason = typeof body?.reason === 'string' ? body.reason : null;
    kind = reason && SUBMIT_REASON_COPY[reason] && !['created', 'existing', 'duplicate', 'offline', 'failed'].includes(reason)
      ? reason
      : (httpStatus === 429 ? 'too-many' : 'failed');
  }
  const ok = kind === 'created' || kind === 'existing' || kind === 'duplicate';
  return { ok, kind, clear: ok, notice: { ...SUBMIT_REASON_COPY[kind] }, submission };
}

/* ───────────── reply / withdraw ───────────── */

/** A reply to Premarket's request for information: a message or null when fine. */
export function validateReply(message) {
  const m = text(message);
  if (!m) return 'Write your reply first.';
  if (m.length > MAX_REPLY) return `Keep your reply under ${MAX_REPLY.toLocaleString('en-AU')} characters.`;
  return null;
}

/** POST /submissions/{id} bodies. */
export const buildReplyBody = (message) => ({ action: 'reply', message: text(message).slice(0, MAX_REPLY) });
export const WITHDRAW_BODY = Object.freeze({ action: 'withdraw' });

/** The result of a reply or withdrawal, as a notice for that property. */
export function actionOutcome(action, httpStatus, body) {
  if (httpStatus >= 200 && httpStatus < 300) {
    return action === 'withdraw'
      ? { ok: true, notice: { tone: 'success', title: 'Property withdrawn', text: 'It won’t become a Your Day campaign. Any sponsored place held for it has been released.' } }
      : { ok: true, notice: { tone: 'success', title: 'Reply sent', text: 'Thanks. Our team will pick it up from here.' } };
  }
  if (httpStatus === 0) return { ok: false, notice: { tone: 'error', title: 'We couldn’t reach Premarket', text: 'Check your connection and try again.' } };
  if (httpStatus === 409 || httpStatus === 400 || httpStatus === 404) {
    return {
      ok: false,
      notice: {
        tone: 'info',
        title: action === 'withdraw' ? 'This property can’t be withdrawn now' : 'This property no longer needs a reply',
        text: 'Its status has changed, so the list now shows the latest. Contact us if you need a hand.',
      },
    };
  }
  if (httpStatus === 429) return { ok: false, notice: { tone: 'error', title: 'Too many attempts', text: 'Please wait a moment and try again.' } };
  return { ok: false, notice: { tone: 'error', title: action === 'withdraw' ? 'We couldn’t withdraw this property' : 'We couldn’t send your reply', text: 'Something went wrong. Please try again in a moment.' } };
}

/* ───────────── links ───────────── */

/** The agent's own campaign page (report) in the dashboard. */
export const campaignHref = (propertyId) => `/dashboard/property/${encodeURIComponent(propertyId)}`;

/** The public (buyer) page from the payload, only when it is a same-site path. */
export function safeCampaignUrl(url) {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') ? url : null;
}

/**
 * An absolute link safe to show and open: https, or http on localhost (local development). Never javascript:, data:
 * or credentials in the URL.
 */
export function safeLink(url) {
  if (typeof url !== 'string' || !url.trim()) return null;
  try {
    const u = new URL(url.trim());
    if (u.username || u.password) return null;
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol === 'https:' || (u.protocol === 'http:' && local)) return u.toString();
    return null;
  } catch {
    return null;
  }
}

/** "premarket.homes/prop4827319056e" */
export const displayLink = (url) => String(url || '').replace(/^https?:\/\//, '').replace(/\/$/, '');

/** A campaign's buyer, Email and SMS links (absolute; null when absent or unsafe). */
export function campaignLinks(c) {
  const l = c?.links || {};
  return { buyer: safeLink(l.buyer), email: safeLink(l.email), sms: safeLink(l.sms) };
}

/* ───────────── submissions list ───────────── */

/** The four readiness steps shown for a submission that may still become a campaign. */
export const READINESS_STEPS = Object.freeze(['Link received', 'Listing imported', 'Team review', 'Campaign ready']);

/** Readiness step (1-4) for an agent status key; null for closed submissions. */
export function readinessStep(key) {
  switch (key) {
    case 'received':
    case 'importing': return 1;
    case 'under_review':
    case 'needs_info': return 2;
    case 'awaiting_approval':
    case 'reserved':
    case 'waitlisted': return 3;
    case 'ready': return 4;
    default: return null;
  }
}

/** Pill colours per agent status key. */
export function statusTone(key) {
  if (key === 'ready') return 'success';
  if (key === 'needs_info') return 'attention';
  if (['not_eligible', 'duplicate', 'withdrawn', 'archived'].includes(key)) return 'closed';
  return 'progress';
}

/** One submission as the list shows it. Everything from the payload is shown as plain text; links only when safe. */
export function submissionView(sub, country) {
  const status = sub?.agentStatus && typeof sub.agentStatus.label === 'string' ? sub.agentStatus : agentStatusOf(sub);
  const href = safeLink(sub?.url);
  let host = text(sub?.host);
  if (!host && href) host = new URL(href).hostname.replace(/^www\./, '');
  const camp = sub?.campaign && typeof sub.campaign === 'object' && sub.campaign.propertyId ? sub.campaign : null;
  const at = (v) => (v && typeof v === 'object' && text(v.message) ? { message: text(v.message), at: formatLocalDateTime(v.at, country) } : null);
  return {
    id: String(sub?.id || ''),
    href,
    host: host || 'Listing link',
    displayUrl: href ? displayLink(href) : text(sub?.url),
    address: text(sub?.address) || null,
    submitted: formatLocalDate(sub?.submittedAt, country),
    status: { key: status.key, label: status.label, detail: status.detail },
    tone: statusTone(status.key),
    step: readinessStep(status.key),
    infoRequest: at(sub?.infoRequest),
    reply: at(sub?.reply),
    canReply: sub?.canReply === true,
    canWithdraw: sub?.canWithdraw === true,
    campaign: camp ? {
      propertyId: camp.propertyId,
      reportHref: campaignHref(camp.propertyId),
      buyerHref: safeLink(camp.links?.buyer) || safeCampaignUrl(camp.buyerUrl) || safeLink(camp.buyerUrl),
    } : null,
  };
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

/* ───────────── coaching webinars ───────────── */

export const FALLBACK_TIME_ZONE = 'Australia/Brisbane';

/** The time zones every participant can compare against (Brisbane, Sydney and Auckland). */
export const REFERENCE_ZONES = Object.freeze([
  { label: 'Brisbane', timeZone: 'Australia/Brisbane' },
  { label: 'Sydney', timeZone: 'Australia/Sydney' },
  { label: 'Auckland', timeZone: 'Pacific/Auckland' },
]);

/** A usable IANA time zone, or the fallback. */
export function validTimeZone(tz, fallback = FALLBACK_TIME_ZONE) {
  if (typeof tz !== 'string' || !tz) return fallback;
  try {
    new Intl.DateTimeFormat('en-AU', { timeZone: tz }).format(0);
    return tz;
  } catch {
    return fallback;
  }
}

const fmt = (t, timeZone, opts) => new Intl.DateTimeFormat('en-AU', { timeZone, ...opts }).format(new Date(t));
const dayIn = (t, tz) => fmt(t, tz, { weekday: 'short', day: 'numeric', month: 'short' });
const timeIn = (t, tz) => fmt(t, tz, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

/**
 * When a webinar is, for the viewer: `local` in the viewer's own time zone with its abbreviation
 * ("Tue, 23 Feb 2027, 11:30 am AEST"), and `others`: Brisbane, Sydney and Auckland where they differ from it (Brisbane
 * and Sydney merge as "Brisbane/Sydney" when they agree). The day is added to an `other` only when it differs.
 */
export function webinarTimes(webinar, { viewerTimeZone } = {}) {
  const start = ms(webinar?.startsAt);
  if (start == null) return null;
  const tz = validTimeZone(viewerTimeZone);
  const endMs = ms(webinar?.endsAt);
  const local = {
    timeZone: tz,
    date: fmt(start, tz, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    time: timeIn(start, tz),
    end: endMs != null && endMs > start ? timeIn(endMs, tz) : null,
  };
  local.text = `${local.date}, ${local.time}`;
  const localDay = dayIn(start, tz);
  const groups = [];
  for (const z of REFERENCE_ZONES) {
    const day = dayIn(start, z.timeZone);
    const time = timeIn(start, z.timeZone);
    const same = groups.find((g) => g.day === day && g.time === time);
    if (same) same.labels.push(z.label);
    else groups.push({ labels: [z.label], day, time });
  }
  const others = groups
    .filter((g) => !(g.day === localDay && g.time === local.time))
    .map((g) => ({ label: g.labels.join('/'), text: g.day === localDay ? g.time : `${g.day}, ${g.time}` }));
  return { local, others };
}

/** A webinar safe to show: links only when https. null without a title or a valid start. */
export function webinarView(w, nowMs = Date.now()) {
  if (!w || typeof w !== 'object' || ms(w.startsAt) == null || !text(w.title)) return null;
  const start = ms(w.startsAt);
  const end = ms(w.endsAt) != null && ms(w.endsAt) > start ? ms(w.endsAt) : start + 60 * 60 * 1000;
  const live = w.status === 'live' || (w.status !== 'past' && nowMs >= start && nowMs < end);
  return {
    ...w,
    title: text(w.title),
    description: text(w.description),
    joinUrl: safeLink(w.joinUrl),
    recordingUrl: safeLink(w.recordingUrl),
    resources: safeResources(w.resources),
    live,
  };
}

export function safeResources(resources) {
  return list(resources)
    .map((r) => ({ title: text(r.title) || 'Resource', url: safeLink(r.url) }))
    .filter((r) => r.url);
}

/** The coaching section from /me.coaching: { next, upcoming (without next), past (newest first), resources }. */
export function coachingView(coaching, nowMs = Date.now()) {
  const c = coaching && typeof coaching === 'object' ? coaching : {};
  const view = (w) => webinarView(w, nowMs);
  const upcomingAll = list(c.upcoming).map(view).filter(Boolean).sort((a, b) => ms(a.startsAt) - ms(b.startsAt));
  const next = view(c.next) || upcomingAll[0] || null;
  const upcoming = upcomingAll.filter((w) => !next || (w.id ? w.id !== next.id : w.startsAt !== next.startsAt));
  const past = list(c.past).map(view).filter(Boolean).sort((a, b) => ms(b.startsAt) - ms(a.startsAt));
  return { next, upcoming, past, resources: safeResources(c.resources), empty: !next && !upcoming.length && !past.length };
}

/* ───────────── support ───────────── */

/** Support contact from /me.support, else the event definition. The email is used only when it looks like one. */
export function supportView(me) {
  const s = me?.support && typeof me.support === 'object' ? me.support : {};
  const email = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(text(s.email)) ? text(s.email) : YOURDAY.support.email;
  return { email, hours: text(s.hours) || YOURDAY.support.hours };
}

/* ───────────── figures ───────────── */

/**
 * Sponsorship value and what the agent pays, from the payload (the event definition when absent). `limit` is null when
 * there is no per-agent limit (the default): only the 100-place pool limits sponsored campaigns.
 */
export function sponsorshipFigures(me) {
  const s = me?.sponsorship;
  const value = s?.valuePerCampaign && Number.isFinite(s.valuePerCampaign.amount)
    ? formatMoney(s.valuePerCampaign.amount, s.valuePerCampaign.currency || YOURDAY.sponsorship.valueCurrency)
    : formatMoney(YOURDAY.sponsorship.valueAmount, YOURDAY.sponsorship.valueCurrency);
  const payableAmount = s?.payable && Number.isFinite(s.payable.amount) ? s.payable.amount : YOURDAY.sponsorship.payableAmount;
  // Nothing is payable: "$0" reads the same in either country, so it carries no currency prefix (as on the landing page).
  const payable = payableAmount === 0 ? '$0' : formatMoney(payableAmount, s?.payable?.currency || YOURDAY.sponsorship.valueCurrency);
  const raw = s && 'perAgentLimit' in s ? s.perAgentLimit : (s && 'limit' in s ? s.limit : YOURDAY.sponsorship.perAgentLimit);
  const limit = Number.isFinite(raw) && raw > 0 ? raw : null;
  return {
    value,
    payable,
    limit,
    limitLabel: limit == null ? 'No limit' : String(limit),
    used: Number.isFinite(s?.used) ? s.used : list(me?.campaigns).length,
    reservedActive: Number.isFinite(s?.reservedActive) ? s.reservedActive : 0,
  };
}

/**
 * "Sponsored · A$0 payable" in the campaign's own currency (NZ campaigns in NZ$), named the way the rest of the app
 * names NZ money (campaignCountry.labelCurrency: "NZ$…").
 */
export const campaignPayable = (c) => (c?.currency === 'NZD' || c?.country === 'NZ' ? formatCurrency(0, 'NZD') : `A${formatCurrency(0, 'AUD')}`);

/** "37 of 100 sponsored places remaining" from the public event figures; null when the server sent none. */
export function placesLine(event) {
  const n = event?.placesRemaining;
  const cap = event?.sponsorship?.cap ?? YOURDAY.sponsorship.cap;
  if (!Number.isFinite(n) || n < 0) return null;
  if (n === 0) return `All ${cap} sponsored places are currently allocated`;
  return `${n} of ${cap} sponsored places remaining`;
}

export const fmtCount = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-AU') : '–');

/** Campaign status pill. */
export const CAMPAIGN_STATUS = Object.freeze({
  live: { label: 'Live', hint: 'Visible to buyers', className: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20' },
  // The app calls this "Private" (the pill on the campaign page): not listed publicly yet.
  hidden: { label: 'Private', hint: 'Not listed publicly yet', className: 'bg-slate-100 text-slate-700 ring-slate-500/20' },
  sold: { label: 'Sold', hint: 'Marked as sold', className: 'bg-sky-50 text-sky-800 ring-sky-600/20' },
  archived: { label: 'Archived', hint: 'Archived', className: 'bg-slate-100 text-slate-700 ring-slate-500/20' },
});
export const campaignStatus = (status) => CAMPAIGN_STATUS[status] || { label: 'Unavailable', hint: '', className: 'bg-slate-100 text-slate-700 ring-slate-500/20' };

/** The three counts shown per campaign (never buyer details). Registered buyers are counted separately. */
export const CAMPAIGN_METRICS = Object.freeze([
  { key: 'views', label: 'Views' },
  { key: 'priceOpinions', label: 'Genuine price opinions' },
  { key: 'registrations', label: 'Registered buyers' },
]);
