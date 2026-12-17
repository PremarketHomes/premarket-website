import { adminDb } from '../../../../../firebase/adminApp';
import { yourDayPasswordLink } from '../../../../services/events/eventInvitations';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { listGrants, grantLeadership, revokeLeadership } from '../../../../services/events/eventAdmin';
import { EventError, eventDefinition, loadEvent } from '../../../../services/events/eventStore';
import { isPublicStatus } from '../../../../services/events/eventPresentation';
import { sendEmail } from '../../../../services/resendService';
import { renderLeadershipInvitation } from '../../../../services/events/eventEmails';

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
  // Inviting a leader creates a production account (and may email it): never during the private presentation. Until
  // the event is opened, leadership sees the demonstration (/yourday/demo/leadership) through a presentation link.
  const config = await loadEvent(adminDb, eventId);
  if (!isPublicStatus(config.status)) {
    throw new EventError('Leadership accounts are set up once Your Day is opened. Until then, send a presentation link (Presentation tab): it includes the leadership dashboard demonstration.', 409, 'presentation-only');
  }
  // The set-up email is sent only while the "Leadership invitation" email is switched on (Emails tab); otherwise the
  // account is prepared and the leader uses "Forgotten your password?" on the Your Day sign-in page.
  const emailOn = config.notifications?.leadershipInvitation === true;
  const result = await grantLeadership(adminDb, {
    // The "Leading Your Day Agents" leaderboard is on by default for every leadership account (their countries only).
    eventId, email: b.email, countries: b.countries, namedAgentReporting: b.namedAgentReporting !== false, actorUid: uid,
    sendSetupLink: emailOn ? async ({ email }) => {
      // The Your Day branded password page (Firebase's own reset code), then straight into the leadership dashboard.
      const link = await yourDayPasswordLink(def, email, { purpose: 'setup' });
      const { subject, html, text } = renderLeadershipInvitation({ email, url: link }, def);
      await sendEmail({ to: email, subject, html, text, headers: { 'X-Premarket-Type': 'event:leadershipInvite' } });
    } : null,
  });
  return json(result, result.created ? 201 : 200);
}, { auth: 'admin' });
