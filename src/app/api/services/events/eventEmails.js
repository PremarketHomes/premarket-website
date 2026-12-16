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
import { wrapEmail, heading, greeting, p, lead, ctaButton, detailList, infoBox, signature, esc, BASE_URL } from '../emailTemplates';
import { eventDefinition, loadEvent, EVENT_EMAIL_TYPES } from './eventStore';

const fmtDate = (ms, country) => new Intl.DateTimeFormat(country === 'NZ' ? 'en-NZ' : 'en-AU', {
  timeZone: country === 'NZ' ? 'Pacific/Auckland' : 'Australia/Sydney', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
}).format(new Date(ms));

/** Pure: subject + html for one email type. `ctx` = { firstName, email, country, expiresAtMs, address, propertyId }. */
export function renderEventEmail(type, ctx, def = eventDefinition('yourday-2027')) {
  const dash = `${BASE_URL}/dashboard/yourday`;
  const value = `A$${def.sponsorship.valueAmount}`;
  const concept = `<p style="margin:16px 0 0 0;font-size:12px;color:#64748b;">${esc(def.conceptNotice)}</p>`;
  const T = {
    applicationReceived: {
      subject: `We’ve received your ${def.shortName} application`,
      body: `${heading('Application received')}${greeting(esc(ctx.firstName))}${lead(`Thanks for applying to take part in ${esc(def.name)}.`)}
        ${p('We’ll confirm your participation shortly. Once approved, you’ll be able to reserve your sponsored Premarket campaign from your Your Day workspace.')}
        ${ctaButton('Open my Your Day workspace', dash)}`,
    },
    applicationApproved: {
      subject: `You’re in: ${def.shortName} with Premarket`,
      body: `${heading('You’re approved')}${greeting(esc(ctx.firstName))}${lead(`Your participation in ${esc(def.name)} has been approved.`)}
        ${p(`Your sponsored Premarket campaign (${value} value, nothing to pay) is ready to reserve from your workspace.`)}
        ${ctaButton('Reserve my sponsored campaign', dash)}`,
    },
    allocationConfirmed: {
      subject: `Your sponsored ${def.shortName} campaign is reserved`,
      body: `${heading('Your place is reserved')}${greeting(esc(ctx.firstName))}${lead('Your sponsored Premarket campaign is reserved for you.')}
        ${detailList([['Value', `${value} (sponsored)`], ['You pay', '$0'], ['Create your campaign by', esc(fmtDate(ctx.expiresAtMs, ctx.country))]])}
        ${infoBox(p('If your campaign isn’t created by then, the place is released so another agent can use it.'))}
        ${ctaButton('Create my campaign', dash)}`,
    },
    reservationExpiring: {
      subject: `Reminder: your ${def.shortName} place is held until ${fmtDate(ctx.expiresAtMs, ctx.country)}`,
      body: `${heading('Your reserved place is about to expire')}${greeting(esc(ctx.firstName))}
        ${p(`Your sponsored campaign place is held until <strong>${esc(fmtDate(ctx.expiresAtMs, ctx.country))}</strong>. Create your campaign before then to keep it.`)}
        ${ctaButton('Create my campaign', dash)}`,
    },
    campaignActivated: {
      subject: `Your ${def.shortName} campaign is set up`,
      body: `${heading('Your sponsored campaign is set up')}${greeting(esc(ctx.firstName))}
        ${p(`Your Premarket campaign for <strong>${esc(ctx.address || 'your property')}</strong> has been created as part of ${esc(def.name)}. It is sponsored, so there is nothing to pay.`)}
        ${p('Share your campaign link with buyers to start collecting price opinions and registrations.')}
        ${ctaButton('View my campaign', `${BASE_URL}/dashboard/yourday`)}`,
    },
  }[type];
  if (!T) throw new Error(`Unknown event email type: ${type}`);
  const html = wrapEmail({
    previewText: T.subject,
    bodyHTML: `${T.body}${signature()}${concept}`,
    recipientEmail: ctx.email,
    reason: `you applied to take part in ${def.name} on Premarket`,
    orgLabel: ctx.country === 'NZ' ? 'Premarket' : 'Premarket Australia',
  });
  return { subject: T.subject, html };
}

/**
 * Send one event email once. `key` identifies the subject matter (e.g. the allocation id) so a retry or a repeated
 * trigger never sends twice. Returns { sent, reason }.
 */
export async function sendEventEmailOnce({ eventId, type, uid, key, ctx = {} }) {
  if (!EVENT_EMAIL_TYPES.includes(type)) return { sent: false, reason: 'unknown-type' };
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
