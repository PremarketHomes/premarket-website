import { adminDb } from '../../../../../firebase/adminApp';
import { yourDayPasswordLink } from '../../../../services/events/eventInvitations';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { listGrants, grantLeadership, revokeLeadership } from '../../../../services/events/eventAdmin';
import { EventError, eventDefinition } from '../../../../services/events/eventStore';
import { sendEmail } from '../../../../services/resendService';
import { renderYourDayEmail } from '../../../../services/events/yourdayEmailLayout';

export const dynamic = 'force-dynamic';

/** GET — who has Harcourts leadership access to this event, and for which countries (superAdmin). */
export const GET = eventHandler(async ({ eventId }) => json(await listGrants(adminDb, eventId)), { auth: 'admin' });

/**
 * POST { action: 'invite', email, countries, namedAgentReporting? } | { action: 'revoke', uid } (superAdmin).
 * A new leadership account gets a one-time password set-up link by email (recorded, never sent, on staging).
 */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const b = await readJson(request);
  if (b.action === 'revoke') return json(await revokeLeadership(adminDb, { eventId, uid: String(b.uid || ''), actorUid: uid }));
  if (b.action !== 'invite') throw new EventError('Unknown action', 400, 'invalid');
  const def = eventDefinition(eventId);
  const result = await grantLeadership(adminDb, {
    // The "Leading Your Day Agents" leaderboard is on by default for every leadership account (their countries only).
    eventId, email: b.email, countries: b.countries, namedAgentReporting: b.namedAgentReporting !== false, actorUid: uid,
    sendSetupLink: async ({ email }) => {
      // The Your Day branded password page (Firebase's own reset code), then straight into the leadership dashboard.
      const link = await yourDayPasswordLink(def, email, { purpose: 'setup' });
      const { subject, html, text } = renderYourDayEmail({
        subject: `Your ${def.shortName} leadership dashboard access`,
        preheader: 'Set your password to open the Your Day leadership dashboard.',
        heading: 'Your leadership dashboard is ready',
        paragraphs: [`You’ve been given access to the ${def.name} leadership dashboard on Premarket. Set your password to sign in.`],
        cta: { label: 'Set my password', url: link },
        afterCta: ['This link works once and expires in an hour. If it has expired, use “Forgotten your password?” on the Your Day sign-in page.'],
        recipientEmail: email,
        reason: `You’re receiving this because Premarket gave you leadership access to ${def.name}.`,
        showUnsubscribe: false,
      });
      await sendEmail({ to: email, subject, html, text, headers: { 'X-Premarket-Type': 'event:leadershipInvite' } });
    },
  });
  return json(result, result.created ? 201 : 200);
}, { auth: 'admin' });
