import { after } from 'next/server';
import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { importRoster, reissueInvitation } from '../../../../services/events/eventInvitations';
import { sendActivationInvitationOnce } from '../../../../services/events/eventAccountEmails';
import { EventError } from '../../../../services/events/eventStore';

export const dynamic = 'force-dynamic';

const later = (fn) => { try { after(fn); } catch { fn(); } };
const sendInvite = (eventId) => (i) => later(() => sendActivationInvitationOnce({ eventId, ...i }).catch((e) => console.error('activation invitation failed:', e?.message)));

/**
 * POST (superAdmin)
 *   { action: 'preview', rows }   → what an import would do, row by row (changes nothing)
 *   { action: 'import', rows }    → prepares accounts and 'invited' participation records; returns each new
 *                                   activation link ONCE (never stored). Invitation emails follow only if the
 *                                   activationInvitation notification is on (recorded, never sent, on staging).
 *   { action: 'reissue', uid }    → a fresh activation link for an agent who hasn't activated (revokes the old one)
 */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const b = await readJson(request);
  if (b.action === 'preview' || b.action === 'import') {
    const result = await importRoster(adminDb, {
      eventId, rows: b.rows, actorUid: uid, dryRun: b.action === 'preview', onInvited: sendInvite(eventId),
    });
    return json({ results: result.results, summary: result.summary, batchId: result.batchId, dryRun: result.dryRun });
  }
  if (b.action === 'reissue') {
    const r = await reissueInvitation(adminDb, { eventId, uid: String(b.uid || ''), actorUid: uid });
    sendInvite(eventId)({ uid: r.uid, email: r.email, firstName: r.firstName, officeName: r.officeName, country: r.country, existingAccount: r.existingAccount, url: r.url, expiresAtMs: r.expiresAtMs, key: r.key });
    return json({ uid: r.uid, activationUrl: r.url, expiresAt: new Date(r.expiresAtMs).toISOString() });
  }
  throw new EventError('Unknown action', 400, 'invalid');
}, { auth: 'admin' });
