import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../middleware/auth';
import { batchResults, ReengagementError } from '../../../services/agentReengagement';

export const maxDuration = 90;
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * POST /api/admin/agent-reengagement/results — SUPER-ADMIN ONLY. Body: { batchId, refreshDelivery? }.
 * Delivery status (from Resend when refreshDelivery), button clicks, and campaigns each recipient launched within
 * 7 and 14 days of their email. Writes only the delivery status it read.
 */
export async function POST(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  try {
    return NextResponse.json(await batchResults({ batchId: body?.batchId, refreshDelivery: body?.refreshDelivery === true }), { headers: NO_STORE });
  } catch (err) {
    if (err instanceof ReengagementError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    console.error('agent re-engagement results error:', err?.message);
    return NextResponse.json({ error: 'Could not load the results' }, { status: 500, headers: NO_STORE });
  }
}
