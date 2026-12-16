/**
 * Your Day notifications: application received, approved, allocation confirmed, reservation expiring, campaign
 * activated. (Milestone and buyer-registration notifications are the existing platform emails, unchanged.)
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
import { renderYourDayEmail } from './yourdayEmailLayout';
import { publicOrigin } from './eventOrigin';
import { renderActivationInvitation } from './eventAccountEmails';

// The central Harcourts Your Day email layout, for other Your Day emails (account activation, password recovery).
export { renderYourDayEmail };

// A missing or unreadable time gives '' rather than throwing (only the reservation emails use one, and always pass it).
const fmtDate = (ms, country) => (Number.isFinite(ms) ? new Intl.DateTimeFormat(country === 'NZ' ? 'en-NZ' : 'en-AU', {
  timeZone: country === 'NZ' ? 'Pacific/Auckland' : 'Australia/Sydney', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
}).format(new Date(ms)) : '');

/**
 * Pure: subject + html (+ text) for one email type, in the central Harcourts Your Day layout (yourdayEmailLayout.js).
 * `ctx` = { firstName, email, country, expiresAtMs, address, propertyId }.
 */
export function renderEventEmail(type, ctx, def = eventDefinition('yourday-2027')) {
  // The activation invitation carries a personal link, so it is sent by eventAccountEmails.sendActivationInvitationOnce;
  // here it renders a preview only (with a placeholder link).
  if (type === 'activationInvitation') {
    return renderActivationInvitation({ existingAccount: false, url: `${publicOrigin()}/${def.slug}/activate?t=PREVIEW`, expiresAtMs: Date.now() + 14 * 864e5, ...ctx }, def);
  }
  const dash = `${publicOrigin()}/dashboard/yourday`;
  const value = `A$${def.sponsorship.valueAmount}`;
  const TEMPLATES = {
    applicationReceived: {
      subject: `We’ve received your ${def.shortName} application`,
      heading: 'Application received',
      paragraphs: [
        `Thanks for applying to take part in ${def.name}.`,
        'We’ll confirm your participation shortly. Once approved, you’ll be able to reserve your sponsored Premarket campaign from your Your Day workspace.',
      ],
      cta: { label: 'Open my Your Day workspace', url: dash },
    },
    applicationApproved: {
      subject: `You’re in: ${def.shortName} with Premarket`,
      heading: 'You’re approved',
      paragraphs: [
        `Your participation in ${def.name} has been approved.`,
        `Your sponsored Premarket campaign (${value} value, nothing to pay) is ready to reserve from your workspace.`,
      ],
      cta: { label: 'Reserve my sponsored campaign', url: dash },
    },
    allocationConfirmed: {
      subject: `Your sponsored ${def.shortName} campaign is reserved`,
      heading: 'Your place is reserved',
      paragraphs: ['Your sponsored Premarket campaign is reserved for you.'],
      details: [['Value', `${value} (sponsored)`], ['You pay', '$0'], ['Create your campaign by', fmtDate(ctx.expiresAtMs, ctx.country)]],
      cta: { label: 'Create my campaign', url: dash },
      afterCta: ['If your campaign isn’t created by then, the place is released so another agent can use it.'],
    },
    reservationExpiring: {
      subject: `Reminder: your ${def.shortName} place is held until ${fmtDate(ctx.expiresAtMs, ctx.country)}`,
      heading: 'Your reserved place is about to expire',
      paragraphs: [{ html: `Your sponsored campaign place is held until <strong>${esc(fmtDate(ctx.expiresAtMs, ctx.country))}</strong>. Create your campaign before then to keep it.` }],
      cta: { label: 'Create my campaign', url: dash },
    },
    campaignActivated: {
      subject: `Your ${def.shortName} campaign is set up`,
      heading: 'Your sponsored campaign is set up',
      paragraphs: [
        { html: `Your Premarket campaign for <strong>${esc(ctx.address || 'your property')}</strong> has been created as part of ${esc(def.name)}. It is sponsored, so there is nothing to pay.` },
        'Your Harcourts Your Day buyer page, QR code and share message are ready for you in your workspace. Share your campaign link with buyers to start collecting price opinions and registrations.',
      ],
      cta: { label: 'View my campaign', url: dash },
    },
  };
  const T = Object.prototype.hasOwnProperty.call(TEMPLATES, type) ? TEMPLATES[type] : null;
  if (!T) throw new Error(`Unknown event email type: ${type}`);
  return renderYourDayEmail({
    ...T,
    greetingName: ctx.firstName || 'there',
    recipientEmail: ctx.email,
    reason: `You’re receiving this because you applied to take part in ${def.name} on Premarket.`,
    orgLabel: ctx.country === 'NZ' ? 'Premarket' : 'Premarket Australia',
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
