import { NextResponse } from 'next/server';
import { verifyCron } from '../../middleware/auth';
import { adminDb } from '../../../firebase/adminApp';
import { eventsEnabled } from '../../services/environmentGuard';
import { EVENTS } from '../../../utils/events/yourday';
import { eventDefinition, loadEvent, COLL } from '../../services/events/eventStore';
import { sweepExpired, reconcileLedger } from '../../services/events/eventLedger';
import { sendEventEmailOnce, queueEventEmail } from '../../services/events/eventEmails';
import { promoteWaitlist } from '../../services/events/eventParticipants';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const REMINDER_WINDOW_MS = 24 * 3600 * 1000;

/**
 * GET — hourly (vercel.json). With events switched off (EVENTS_ENABLED unset, as in production) it does nothing.
 * Otherwise, for each event that has started: releases expired reservations, sends the "reservation expiring" reminder
 * (send-once; only if that email type is switched on), and checks the ledger against its allocations.
 */
export async function GET(request) {
  const auth = verifyCron(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!eventsEnabled()) return NextResponse.json({ success: true, skipped: 'events-disabled' });
  const results = [];
  for (const eventId of Object.keys(EVENTS)) {
    try {
      eventDefinition(eventId);
      const config = await loadEvent(adminDb, eventId);
      if (config.status === 'draft' || config.status === 'archived') { results.push({ eventId, skipped: config.status }); continue; }
      const nowMs = Date.now();
      const swept = await sweepExpired(adminDb, eventId, { nowMs });
      // Places freed by expiry (or by an admin) go to the waitlist, earliest application first.
      const promoted = await promoteWaitlist(adminDb, { eventId, nowMs });
      for (const uid of promoted) queueEventEmail({ eventId, type: 'allocationConfirmed', uid, key: `waitlist_${uid}` });
      let reminders = 0;
      if (config.notifications?.reservationExpiring === true) {
        const due = await adminDb.collection(COLL.allocations).where('eventId', '==', eventId).where('status', '==', 'reserved')
          .where('expiresAtMs', '>', nowMs).where('expiresAtMs', '<=', nowMs + REMINDER_WINDOW_MS).limit(200).get();
        for (const d of due.docs) {
          const a = d.data();
          const r = await sendEventEmailOnce({ eventId, type: 'reservationExpiring', uid: a.uid, key: `${d.id}_${a.expiresAtMs}`, ctx: { expiresAtMs: a.expiresAtMs, country: a.country } });
          if (r.sent) reminders += 1;
        }
      }
      const ledger = await reconcileLedger(adminDb, eventId);
      if (!ledger.consistent) console.error('event ledger mismatch', eventId, JSON.stringify(ledger));
      results.push({ eventId, expired: swept.expired, waitlistPromoted: promoted.length, reminders, ledgerConsistent: ledger.consistent });
    } catch (err) {
      console.error('events maintenance error:', eventId, err?.message);
      results.push({ eventId, error: 'failed' });
    }
  }
  return NextResponse.json({ success: !results.some((r) => r.error), results });
}
