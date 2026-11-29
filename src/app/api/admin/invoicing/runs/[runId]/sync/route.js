import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../../../middleware/auth';
import { syncXeroPayments } from '../../../../../services/xeroPaymentSync';

/**
 * POST /api/admin/invoicing/runs/[runId]/sync — the "Sync from Xero" button.
 * Reads this run's invoices from Xero and applies the same rules as the daily 5pm sync
 * (services/xeroPaymentSync.js): payment state, amounts paid/credited/due, and the run marked
 * completed once every invoice is settled. Read-only towards Xero; repeat clicks are harmless.
 */
export async function POST(request, { params }) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { runId } = await params;
  try {
    const result = await syncXeroPayments({ runId, trigger: 'manual' });
    return NextResponse.json({
      success: true,
      ...result,
      // kept for the existing button's message
      synced: result.checked - result.notFoundInXero,
      paidCount: (result.states.paid || 0) + (result.states.credited || 0),
      total: result.checked,
    });
  } catch (err) {
    const status = err.kind === 'not_connected' ? 400 : 502;
    return NextResponse.json({ error: err.message, kind: err.kind }, { status });
  }
}
