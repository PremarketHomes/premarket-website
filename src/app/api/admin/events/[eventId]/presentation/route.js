import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../services/events/eventRoute';
import { EventError } from '../../../../services/events/eventStore';
import { createPresentationLink, listPresentationLinks, revokePresentationLink } from '../../../../services/events/eventPresentation';
import { publicOrigin } from '../../../../services/events/eventOrigin';

export const dynamic = 'force-dynamic';

/** GET — the event's private presentation links (superAdmin): who each is for, expiry, last opened. Never a token. */
export const GET = eventHandler(async ({ eventId }) => json({ links: await listPresentationLinks(adminDb, eventId) }), { auth: 'admin' });

/**
 * POST (superAdmin)
 *   { action: 'create', label, organisation?, days? }  → a personal presentation link, returned ONCE (only its hash is
 *                                                        stored). Nothing is emailed: the super admin sends it.
 *   { action: 'revoke', linkId }                        → the link stops working immediately (and its cookie with it).
 */
export const POST = eventHandler(async ({ request, eventId, uid }) => {
  const b = await readJson(request);
  if (b.action === 'create') {
    const { path, link } = await createPresentationLink(adminDb, { eventId, label: b.label, organisation: b.organisation, days: b.days ?? undefined, actorUid: uid });
    return json({ url: `${publicOrigin()}${path}`, link }, 201);
  }
  if (b.action === 'revoke') return json(await revokePresentationLink(adminDb, { eventId, linkId: b.linkId, actorUid: uid }));
  throw new EventError('Unknown action', 400, 'invalid');
}, { auth: 'admin' });
