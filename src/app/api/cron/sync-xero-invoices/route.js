import { NextResponse } from 'next/server';
import { verifyCron } from '../../middleware/auth';
import { syncXeroPayments } from '../../services/xeroPaymentSync';

export const maxDuration = 60;

/**
 * GET /api/cron/sync-xero-invoices — daily at 07:00 UTC (5pm Brisbane), see vercel.json.
 *
 * The automatic half of "reconcile in Xero, Premarket does the rest". It runs the shared sync
 * (services/xeroPaymentSync.js, the same code as the "Sync from Xero" button) over every invoice
 * that could still change: unpaid, part-paid, email-failed or just created, plus recently paid
 * ones (so a payment reversed in Xero is noticed). When nothing is outstanding it does a
 * read-only Xero connection check instead, which also keeps the connection from lapsing.
 *
 * Read-only towards Xero, never creates or sends anything, safe to run repeatedly. Invoice
 * GENERATION is a different job (invoice-dry-run, gated by settings/invoicing.cronEnabled) and is
 * not touched here. Every outcome, success or failure, is recorded for the admin dashboard.
 */
export async function GET(request) {
  const auth = verifyCron(request);
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const result = await syncXeroPayments({ trigger: 'cron' });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    // Already recorded in settings/xeroSyncStatus (shown on the admin dashboard). A missing
    // connection is reported, not retried: it needs an admin to reconnect.
    if (err.kind === 'not_connected') {
      return NextResponse.json({ success: false, skipped: true, reason: 'not_connected', message: err.message });
    }
    console.error('Sync Xero invoices cron error:', err.message);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
