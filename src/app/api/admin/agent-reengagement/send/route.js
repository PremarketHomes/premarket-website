import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../middleware/auth';
import { sendToAgent, ReengagementError } from '../../../services/agentReengagement';

export const maxDuration = 90;
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * POST /api/admin/agent-reengagement/send — SUPER-ADMIN ONLY. Body: { batchId, uid, confirm, listHash }.
 * The LIVE email to ONE agent of a reviewed batch. `confirm` must be the typed phrase and `listHash` the hash of the
 * exact list that was reviewed. Re-checks the recipient and campaign first; never sends the same agent twice.
 */
export async function POST(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  try {
    const result = await sendToAgent({ batchId: body?.batchId, uid: body?.uid, adminUid: auth.uid, confirm: body?.confirm, listHash: body?.listHash });
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof ReengagementError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    console.error('agent re-engagement send error:', err?.message);
    return NextResponse.json({ error: 'Could not send' }, { status: 500, headers: NO_STORE });
  }
}
