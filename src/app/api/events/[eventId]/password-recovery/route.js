import crypto from 'node:crypto';
import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../services/events/eventRoute';
import { requestPasswordRecovery, runAfterResponse } from '../../../services/events/eventInvitations';
import { sendPasswordRecovery } from '../../../services/events/eventAccountEmails';

export const dynamic = 'force-dynamic';

/**
 * POST { email } — "Forgotten your password?" from the Your Day sign-in page (public). Always answers
 * { ok: true } straight away; if the email has a Premarket account, a Your Day branded reset link is emailed
 * (recorded, never sent, on isolated staging). Throttled per email and per client. Reuses Firebase Auth's own
 * password reset codes: the new password is set on /yourday/reset-password with Firebase's client SDK.
 */
export const POST = eventHandler(async ({ request, eventId }) => {
  const b = await readJson(request);
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const clientKey = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 32);
  const { work } = await requestPasswordRecovery(adminDb, {
    eventId,
    email: b.email,
    clientKey,
    send: ({ email, firstName, url }) => sendPasswordRecovery({ eventId, email, firstName, url }),
  });
  runAfterResponse(work);
  return json({ ok: true });
}, { auth: 'none' });
