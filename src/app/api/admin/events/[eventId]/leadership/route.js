import { getAuth } from 'firebase-admin/auth';
import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { listGrants, grantLeadership, revokeLeadership } from '../../../../services/events/eventAdmin';
import { EventError, eventDefinition } from '../../../../services/events/eventStore';
import { sendEmail } from '../../../../services/resendService';
import { wrapEmail, heading, p, ctaButton, signature, esc } from '../../../../services/emailTemplates';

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
    eventId, email: b.email, countries: b.countries, namedAgentReporting: b.namedAgentReporting === true, actorUid: uid,
    sendSetupLink: async ({ email }) => {
      const link = await getAuth().generatePasswordResetLink(email);
      const html = wrapEmail({
        previewText: `Your ${def.shortName} leadership dashboard access`,
        bodyHTML: `${heading(`${esc(def.name)}: leadership dashboard`)}${p('You’ve been given access to the Your Day leadership dashboard on Premarket. Set your password to sign in.')}${ctaButton('Set my password', link)}${p(`<span style="font-size:12px;color:#64748b">${esc(def.conceptNotice)}</span>`)}${signature()}`,
        recipientEmail: email,
        reason: 'Premarket gave you leadership access to an event dashboard',
        showUnsubscribe: false,
      });
      await sendEmail({ to: email, subject: `Your ${def.shortName} leadership dashboard access`, html, headers: { 'X-Premarket-Type': 'event:leadershipInvite' } });
    },
  });
  return json(result, result.created ? 201 : 200);
}, { auth: 'admin' });
