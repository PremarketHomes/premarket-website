import { adminDb } from '../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../services/events/eventRoute';
import { inspectInvitation, beginPasswordSetup } from '../../../services/events/eventInvitations';

export const dynamic = 'force-dynamic';

/**
 * POST — the Your Day activation link (public: the secret token in the link is the credential).
 *   { token }                       → read-only check when the page LOADS: who it's for, what's left to do. Changes
 *                                     nothing, so link scanners and previews can't use the link up.
 *   { token, intent: 'password' }   → the agent submitted a new password (prepared accounts only): { oobCode } for
 *                                     the page to complete with Firebase's client SDK, or { alreadyActive: true }.
 * Every failure is a generic message; nothing reveals whether an account exists.
 */
export const POST = eventHandler(async ({ request, eventId }) => {
  const b = await readJson(request);
  const result = b.intent === 'password'
    ? await beginPasswordSetup(adminDb, { eventId, token: b.token })
    : await inspectInvitation(adminDb, { eventId, token: b.token });
  return json(result);
}, { auth: 'none' });
