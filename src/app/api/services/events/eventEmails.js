/**
 * Your Day notifications: application received, approved, sponsored place held, more information needed, campaign
 * ready (type key `campaignActivated`). (Milestone and buyer-registration notifications are the existing platform
 * emails, unchanged.)
 *
 * Every email is:
 *   - OFF unless switched on per type in the event console (defaults OFF everywhere, production included);
 *   - sent at most once per event + recipient + subject matter, through the durable `emailLog` claim (the same
 *     send-once mechanism as every other notification) plus a Resend Idempotency-Key;
 *   - sent only to the participant's own verified account email, never to an address from the browser, and only when
 *     the account is active and not unsubscribed (checkRecipientEligibility);
 *   - carrying the standard unsubscribe footer;
 *   - previewable without sending (renderEventEmail) for the console's preview panel.
 * On isolated staging sendEmail records the message in `stagingEmailOutbox` and sends nothing.
 */
import { after } from 'next/server';
import { adminDb } from '../../../firebase/adminApp';
import { sendEmail } from '../resendService';
import { claim, checkRecipientEligibility } from '../notificationService';
import { esc } from '../emailTemplates';
import { eventDefinition, loadEvent, EVENT_EMAIL_TYPES } from './eventStore';
import { isPublicStatus } from './eventPresentation';
import { renderYourDayEmail } from './yourdayEmailLayout';
import { publicOrigin } from './eventOrigin';
import { renderActivationInvitation } from './eventAccountEmails';

// The central Harcourts Your Day email layout, for other Your Day emails (account activation, password recovery).
export { renderYourDayEmail };

// A missing or unreadable time gives '' rather than throwing (only the reservation emails use one, and always pass it).
const fmtDate = (ms, country) => (Number.isFinite(ms) ? new Intl.DateTimeFormat(country === 'NZ' ? 'en-NZ' : 'en-AU', {
  timeZone: country === 'NZ' ? 'Pacific/Auckland' : 'Australia/Sydney', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
}).format(new Date(ms)) : '');

const shortAddressText = (a) => String(a || '').split(',').slice(0, 2).join(',').trim();

const fmtWebinar = (w) => {
  if (!w?.startsAt) return '';
  try {
    const opts = { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' };
    const au = new Intl.DateTimeFormat('en-AU', { ...opts, timeZone: 'Australia/Brisbane' }).format(new Date(w.startsAt));
    const nz = new Intl.DateTimeFormat('en-NZ', { ...opts, timeZone: 'Pacific/Auckland', weekday: undefined, day: undefined, month: undefined }).format(new Date(w.startsAt));
    return `${au} (${nz} in New Zealand)`;
  } catch { return ''; }
};

const copyBlock = (label, body) => `<span style="display:block; margin:0 0 6px 0; font-size:12px; font-weight:600; color:#64748b; text-transform:uppercase; letter-spacing:0.6px;">${esc(label)}</span><span style="display:block; padding:12px 16px; border:1px solid #e2e8f0; border-radius:10px; background:#f8fafc; font-family:Menlo,Consolas,monospace; font-size:13px; line-height:1.55; color:#0f172a; white-space:pre-wrap; word-break:break-word;">${esc(body)}</span>`;

/**
 * The campaign-ready email: the campaign's links (email + SMS links are attributed separately), its QR code (an image
 * Premarket serves itself), the workspace, copy-ready CRM wording for the agent's OWN database (Premarket never
 * contacts it), the next coaching session and support. Every value is escaped.
 */
function campaignReadyTemplate(ctx, def, { dash, value, support }) {
  const links = ctx.links || {};
  const crm = ctx.crm || null;
  const linkRow = (label, url) => (url ? `<strong>${esc(label)}:</strong> <a href="${esc(url)}" style="color:#0f172a; word-break:break-all;">${esc(url)}</a>` : '');
  const paragraphs = [
    { html: `Your Premarket campaign for <strong>${esc(ctx.address || 'your property')}</strong> is live as part of ${esc(def.name)}. It is sponsored (${esc(value)} value), so there is nothing to pay.` },
    'Share it with your buyer database to start collecting anonymous price opinions and registrations of interest.',
    { html: [linkRow('Email link', links.email), linkRow('SMS link', links.sms), linkRow('Buyer page', links.buyer)].filter(Boolean).join('<br/>') },
  ];
  if (ctx.qrUrl) paragraphs.push({ html: `<img src="${esc(ctx.qrUrl)}" width="160" height="160" alt="QR code for your campaign" style="display:block; width:160px; height:160px; border:1px solid #e2e8f0; border-radius:10px;" /><span style="display:block; margin-top:6px; font-size:13px; color:#64748b;">Print the QR code for open homes. A high-resolution version is in your workspace.</span>` });
  if (crm) {
    paragraphs.push('Copy-ready wording for your own CRM (send it yourself, only to contacts who have agreed to hear from you):');
    paragraphs.push({ html: copyBlock('SMS', crm.sms) });
    paragraphs.push({ html: copyBlock(`Email: ${crm.emailSubject}`, crm.emailBody) });
  }
  if (ctx.nextWebinar?.title) {
    paragraphs.push({ html: `<strong>Next coaching session:</strong> ${esc(ctx.nextWebinar.title)}, ${esc(fmtWebinar(ctx.nextWebinar))}. The join link is in your workspace.` });
  }
  return {
    subject: `${def.shortName}: your campaign is ready for ${shortAddressText(ctx.address) || 'your property'}`,
    heading: 'Your campaign is ready',
    paragraphs,
    cta: { label: 'Open my Your Day dashboard', url: dash },
    afterCta: [
      'Price opinions are buyers’ anonymous views, not valuations or offers, and they don’t set the price or the reserve.',
      ...(support ? [support] : []),
    ],
  };
}

/**
 * Pure: subject + html (+ text) for one email type, in the central Harcourts Your Day layout (yourdayEmailLayout.js).
 * `ctx` = { firstName, email, country, expiresAtMs, address, propertyId, links, qrUrl, crm, nextWebinar, message }.
 */
export function renderEventEmail(type, ctx, def = eventDefinition('yourday-2027')) {
  // The activation invitation carries a personal link, so it is sent by eventAccountEmails.sendActivationInvitationOnce;
  // here it renders a preview only (with a placeholder link).
  if (type === 'activationInvitation') {
    return renderActivationInvitation({ existingAccount: false, url: `${publicOrigin()}/${def.slug}/activate?t=PREVIEW`, expiresAtMs: Date.now() + 14 * 864e5, ...ctx }, def);
  }
  // Likewise the leadership set-up email (sent by the leadership route with a one-time password link).
  if (type === 'leadershipInvitation') return renderLeadershipInvitation({ email: ctx.email, url: `${publicOrigin()}/${def.slug}/reset-password?preview=1` }, def);
  const dash = ctx.dashboardUrl || `${publicOrigin()}/dashboard/yourday`;
  const value = `A$${def.sponsorship.valueAmount}`;
  const support = def.support?.email ? `Questions? Contact us at ${def.support.email}${def.support.hours ? ` (${def.support.hours})` : ''}.` : null;
  const TEMPLATES = {
    applicationReceived: {
      subject: `We’ve received your ${def.shortName} application`,
      heading: 'Application received',
      paragraphs: [
        `Thanks for applying to take part in ${def.name}.`,
        'We’ll confirm your participation shortly. Once approved, you can submit your properties from your Your Day workspace and we’ll prepare each campaign for you.',
      ],
      cta: { label: 'Open my Your Day workspace', url: dash },
    },
    applicationApproved: {
      subject: `You’re in: ${def.shortName} with Premarket`,
      heading: 'You’re approved',
      paragraphs: [
        `Your participation in ${def.name} has been approved.`,
        `Submit a property by pasting the link to its online listing. Premarket prepares the campaign for you, and each sponsored campaign (${value} value) costs you nothing.`,
      ],
      cta: { label: 'Submit a property', url: dash },
    },
    allocationConfirmed: {
      subject: `A sponsored ${def.shortName} place is held for your property`,
      heading: 'Your sponsored place is held',
      paragraphs: [{ html: `A sponsored place is now held for <strong>${esc(ctx.address || 'your property')}</strong>. We’re finishing your campaign and will email you as soon as it’s ready.` }],
      details: [['Value', `${value} (sponsored)`], ['You pay', '$0']],
      cta: { label: 'Open my Your Day workspace', url: dash },
    },
    // Not used for property submissions (Premarket holds those places itself); kept for older reservations only.
    reservationExpiring: {
      subject: `Reminder: your ${def.shortName} place is held until ${fmtDate(ctx.expiresAtMs, ctx.country)}`,
      heading: 'Your reserved place is about to expire',
      paragraphs: [{ html: `Your sponsored campaign place is held until <strong>${esc(fmtDate(ctx.expiresAtMs, ctx.country))}</strong>.` }],
      cta: { label: 'Open my Your Day workspace', url: dash },
    },
    infoRequested: {
      subject: `We need a little more information about ${ctx.address ? shortAddressText(ctx.address) : 'your property'}`,
      heading: 'A quick question about your property',
      paragraphs: [
        { html: `We’re preparing your Your Day campaign for <strong>${esc(ctx.address || 'your property')}</strong> and need a little more information:` },
        { html: `<span style="display:block; padding:12px 16px; border-left:3px solid #94a3b8; background:#f8fafc; white-space:pre-wrap;">${esc(ctx.message || '')}</span>` },
        'Reply from your Your Day workspace and we’ll take it from there.',
      ],
      cta: { label: 'Reply in my workspace', url: dash },
      afterCta: support ? [support] : [],
    },
    campaignActivated: campaignReadyTemplate(ctx, def, { dash, value, support }),
  };
  const T = Object.prototype.hasOwnProperty.call(TEMPLATES, type) ? TEMPLATES[type] : null;
  if (!T) throw new Error(`Unknown event email type: ${type}`);
  return renderYourDayEmail({
    ...T,
    greetingName: ctx.firstName || 'there',
    recipientEmail: ctx.email,
    reason: `You’re receiving this because you’re taking part in ${def.name} on Premarket.`,
    orgLabel: ctx.country === 'NZ' ? 'Premarket' : 'Premarket Australia',
  });
}

/** The leadership dashboard set-up email: a one-time password link, then straight into the leadership dashboard. */
export function renderLeadershipInvitation({ email, url }, def = eventDefinition('yourday-2027')) {
  return renderYourDayEmail({
    subject: `Your ${def.shortName} leadership dashboard access`,
    preheader: 'Set your password to open the Your Day leadership dashboard.',
    heading: 'Your leadership dashboard is ready',
    paragraphs: [`You’ve been given access to the ${def.name} leadership dashboard on Premarket. Set your password to sign in.`],
    cta: { label: 'Set my password', url },
    afterCta: ['This link works once and expires in an hour. If it has expired, use “Forgotten your password?” on the Your Day sign-in page.'],
    recipientEmail: email,
    reason: `You’re receiving this because Premarket gave you leadership access to ${def.name}.`,
    showUnsubscribe: false,
  });
}

/**
 * Send one event email once. `key` identifies the subject matter (e.g. the allocation id) so a retry or a repeated
 * trigger never sends twice. Returns { sent, reason }.
 */
export async function sendEventEmailOnce({ eventId, type, uid, key, ctx = {} }) {
  if (!EVENT_EMAIL_TYPES.includes(type)) return { sent: false, reason: 'unknown-type' };
  if (type === 'activationInvitation') return { sent: false, reason: 'use-sendActivationInvitationOnce' };
  const config = await loadEvent(adminDb, eventId);
  // Never while the event is a private presentation (or archived), whatever the switches say.
  if (!isPublicStatus(config.status)) return { sent: false, reason: 'event-not-public' };
  if (config.notifications?.[type] !== true) return { sent: false, reason: 'type-off' };
  const userSnap = await adminDb.collection('users').doc(uid).get();
  const user = userSnap.exists ? userSnap.data() : null;
  const eligible = await checkRecipientEligibility(uid, user).catch(() => ({ ok: false, reason: 'eligibility-unknown' }));
  if (!eligible.ok) return { sent: false, reason: eligible.reason };

  const logId = `event__${eventId}__${type}__${uid}__${String(key || 'once').replace(/[^A-Za-z0-9_-]/g, '')}`.slice(0, 1400);
  const logRef = adminDb.collection('emailLog').doc(logId);
  const claimed = await claim(logRef, { kind: 'event', eventId, type, recipientUid: uid, createdAt: new Date() });
  if (!claimed.proceed) return { sent: false, reason: claimed.reason };
  try {
    const { subject, html } = renderEventEmail(type, { ...ctx, firstName: user.firstName || 'there', email: user.email }, eventDefinition(eventId));
    const res = await sendEmail({ to: user.email, subject, html, idempotencyKey: logId.slice(0, 256), headers: { 'X-Premarket-Type': `event:${type}` } });
    await logRef.update({ status: 'sent', reason: res?.suppressed ? 'suppressed-non-production' : null, sentAt: new Date() });
    return { sent: true, suppressed: !!res?.suppressed };
  } catch (e) {
    await logRef.update({ status: 'failed', lastError: String(e?.message || e).slice(0, 300), uncertain: true }).catch(() => {});
    return { sent: false, reason: 'send-failed' };
  }
}

/** For routes: runs after the response (next/server `after`); an email problem never fails the action that triggered it. */
export function queueEventEmail(args) {
  const run = () => sendEventEmailOnce(args).catch((e) => console.error('event email failed:', args.type, e?.message));
  try { after(run); } catch { run(); }
}
