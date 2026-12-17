/**
 * Your Day account emails: the activation invitation (from the roster import) and password recovery. Same delivery
 * path as every other email (resendService.sendEmail: on isolated staging it is recorded in `stagingEmailOutbox` and
 * never sent).
 *
 *   - activationInvitation is an event notification: OFF unless switched on in the console (default OFF everywhere),
 *     and sent at most once per activation link (emailLog claim + Resend Idempotency-Key). While it is off, Premarket
 *     can still copy an agent's activation link from the console.
 *   - Password recovery is a security email the agent asked for, so it isn't a switchable notification; it is
 *     throttled instead (eventInvitations.requestPasswordRecovery) and the event routes only exist where events are on.
 */
import { adminDb } from '../../../firebase/adminApp';
import { sendEmail } from '../resendService';
import { claim } from '../notificationService';
import { eventDefinition, loadEvent } from './eventStore';
import { isPublicStatus } from './eventPresentation';
import { renderYourDayEmail } from './yourdayEmailLayout';

const fmtDay = (ms, country) => (Number.isFinite(ms) ? new Intl.DateTimeFormat(country === 'NZ' ? 'en-NZ' : 'en-AU', {
  timeZone: country === 'NZ' ? 'Pacific/Auckland' : 'Australia/Sydney', day: 'numeric', month: 'long', year: 'numeric',
}).format(new Date(ms)) : '');

/**
 * Pure: the activation invitation, in the central Harcourts Your Day email layout.
 * ctx = { firstName, email, officeName, country, url, expiresAtMs, existingAccount }
 */
export function renderActivationInvitation(ctx, def = eventDefinition('yourday-2027')) {
  const value = `A$${def.sponsorship.valueAmount}`;
  return renderYourDayEmail({
    subject: `Your ${def.shortName} workspace is ready`,
    preheader: 'Premarket has prepared everything: activate in a couple of minutes.',
    heading: 'Your Your Day workspace is ready',
    greetingName: ctx.firstName || 'there',
    paragraphs: [
      `Premarket has prepared your ${def.name} workspace: your details, the Harcourts Your Day branding, your campaign templates and your sponsored campaign are already set up.`,
      ctx.existingAccount
        ? 'Sign in with your existing Premarket password (nothing about your account changes), accept the participation terms, and you’re in.'
        : 'Set your password, add your profile photo (or skip it for now), accept the participation terms, and you’re in.',
    ],
    details: [
      ['Office', ctx.officeName || 'Your Harcourts office'],
      ['Sponsored campaign', `${value} value, $0 to pay`],
      ['Link valid until', fmtDay(ctx.expiresAtMs, ctx.country)],
    ],
    cta: { label: 'Activate my workspace', url: ctx.url },
    afterCta: ['This link is personal to you. If you weren’t expecting it, you can ignore this email.'],
    recipientEmail: ctx.email,
    reason: `You’re receiving this because Premarket prepared a ${def.name} workspace for you.`,
    showUnsubscribe: false,
    orgLabel: ctx.country === 'NZ' ? 'Premarket' : 'Premarket Australia',
  });
}

/** Pure: password recovery, in the central Harcourts Your Day email layout. ctx = { firstName, email, url } */
export function renderPasswordRecovery(ctx, def = eventDefinition('yourday-2027')) {
  return renderYourDayEmail({
    subject: `Reset your ${def.shortName} password`,
    preheader: 'Choose a new password for your Premarket account.',
    heading: 'Reset your password',
    greetingName: ctx.firstName || 'there',
    paragraphs: [`We received a request to reset the password for your Premarket account, which you use for ${def.name}.`],
    cta: { label: 'Choose a new password', url: ctx.url },
    afterCta: ['This link works once and expires in an hour. If you didn’t ask for it, you can ignore this email: your password stays the same.'],
    recipientEmail: ctx.email,
    reason: 'You’re receiving this because someone asked to reset the password for this Premarket account.',
    showUnsubscribe: false,
  });
}

/**
 * Sends one activation invitation, at most once per activation link (`key` = the link's hash). OFF unless the
 * `activationInvitation` notification is switched on for the event. Returns { sent, reason }.
 */
export async function sendActivationInvitationOnce({ eventId, uid, email, firstName, officeName, country, url, expiresAtMs, existingAccount, key }) {
  const config = await loadEvent(adminDb, eventId);
  if (!isPublicStatus(config.status)) return { sent: false, reason: 'event-not-public' };
  if (config.notifications?.activationInvitation !== true) return { sent: false, reason: 'type-off' };
  const logId = `event__${eventId}__activationInvitation__${uid}__${String(key || '').slice(0, 24)}`;
  const logRef = adminDb.collection('emailLog').doc(logId);
  const claimed = await claim(logRef, { kind: 'event', eventId, type: 'activationInvitation', recipientUid: uid, createdAt: new Date() });
  if (!claimed.proceed) return { sent: false, reason: claimed.reason };
  try {
    const { subject, html } = renderActivationInvitation({ firstName, email, officeName, country, url, expiresAtMs, existingAccount }, eventDefinition(eventId));
    const res = await sendEmail({ to: email, subject, html, idempotencyKey: logId.slice(0, 256), headers: { 'X-Premarket-Type': 'event:activationInvitation' } });
    await logRef.update({ status: 'sent', reason: res?.suppressed ? 'suppressed-non-production' : null, sentAt: new Date() });
    return { sent: true, suppressed: !!res?.suppressed };
  } catch (e) {
    await logRef.update({ status: 'failed', lastError: String(e?.message || e).slice(0, 300), uncertain: true }).catch(() => {});
    return { sent: false, reason: 'send-failed' };
  }
}

/** Sends the password recovery email (the caller has already throttled and found the account). */
export async function sendPasswordRecovery({ eventId, email, firstName, url }) {
  const { subject, html } = renderPasswordRecovery({ email, firstName, url }, eventDefinition(eventId));
  await sendEmail({ to: email, subject, html, headers: { 'X-Premarket-Type': 'event:passwordRecovery' } });
}
