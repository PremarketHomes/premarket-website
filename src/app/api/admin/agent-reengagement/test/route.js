import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../middleware/auth';
import { sendTest, ReengagementError } from '../../../services/agentReengagement';

export const maxDuration = 90;
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * POST /api/admin/agent-reengagement/test — SUPER-ADMIN ONLY. Body: { batchId, uid, requestId }.
 * Sends ONE test copy of that agent's email, with their report attached and the subject prefixed [TEST], to the
 * approved recipient only (the weekly HPH report's, locked by hash). Nothing goes to the agent.
 */
export async function POST(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  try {
    const result = await sendTest({ batchId: body?.batchId, uid: body?.uid, adminUid: auth.uid, requestId: body?.requestId });
    return NextResponse.json({ success: result.accepted, ...result }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof ReengagementError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    console.error('agent re-engagement test error:', err?.message);
    return NextResponse.json({ error: 'Could not send the test email' }, { status: 500, headers: NO_STORE });
  }
}
