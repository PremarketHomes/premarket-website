import { NextResponse } from 'next/server';
import { reconcileMissingCharges } from '../../services/billingService';
import { sweepFounderNotifications } from '../../services/founderNotificationService';
import { verifyCron } from '../../middleware/auth';

export const maxDuration = 60;

/**
 * GET /api/cron/reconcile-property-charges
 *
 * The fast half of the "property created but charge recording failed"
 * recovery story. The slow half (invoiceRunService.js's own call to the
 * same reconcileMissingCharges) runs once before each monthly invoice
 * run, which is a correctness guarantee but not a fast one — a gap
 * left by, say, a closed browser tab right after dashboard/add's
 * client-side property creation could otherwise sit unbilled for
 * close to a month before anyone finds out. This runs far more often
 * (see vercel.json) specifically to shrink that window to about an
 * hour, independent of the billing cycle.
 *
 * Always safe to run — reconcileMissingCharges only ever creates a
 * charge for a property that genuinely doesn't have one yet
 * (idempotent by construction, see billingService.js), so running this
 * every hour, or triggering it manually, can never create a duplicate.
 */
export async function GET(request) {
  const auth = verifyCron(request);
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const result = await reconcileMissingCharges();
    // Founder notifications safety net: charges recorded in the last 24h (incl. any this sweep just recorded) and
    // retries of failed sends. Its own failure never affects the billing reconciliation above.
    let founderNotifications;
    try {
      founderNotifications = await sweepFounderNotifications();
    } catch (err) {
      console.error('Founder notification sweep error:', err?.message);
      founderNotifications = { error: 'sweep-failed' };
    }
    return NextResponse.json({ success: true, ...result, founderNotifications });
  } catch (err) {
    console.error('Reconcile property charges cron error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
