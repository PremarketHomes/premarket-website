import { adminDb } from '../../../../../firebase/adminApp';
import { eventHandler, json } from '../../../../services/events/eventRoute';
import { isIsolatedStaging } from '../../../../services/environmentGuard';
import { toIso } from '../../../../services/events/eventStore';

export const dynamic = 'force-dynamic';

/**
 * GET ?id= — emails recorded (never sent) on isolated staging, newest first; with ?id= one email's HTML for preview.
 * Not available anywhere else: production never records email bodies.
 */
export const GET = eventHandler(async ({ request }) => {
  if (!isIsolatedStaging()) return json({ emails: [], stagingOnly: true });
  const id = new URL(request.url).searchParams.get('id');
  if (id) {
    const d = await adminDb.collection('stagingEmailOutbox').doc(id).get();
    if (!d.exists) return json({ error: 'Not found' }, 404);
    const e = d.data();
    return json({ id: d.id, at: toIso(e.at), to: e.to, subject: e.subject, type: e.type, html: e.html, suppressed: true });
  }
  const snap = await adminDb.collection('stagingEmailOutbox').orderBy('at', 'desc').limit(100).get();
  return json({ emails: snap.docs.map((d) => { const e = d.data(); return { id: d.id, at: toIso(e.at), to: e.to, subject: e.subject, type: e.type, suppressed: true }; }) });
}, { auth: 'admin' });
