import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../middleware/auth';
import { batchStatus, prepareBatch, ReengagementError } from '../../services/agentReengagement';

export const maxDuration = 120;
const NO_STORE = { 'Cache-Control': 'no-store' };
const fail = (err, what) => {
  if (err instanceof ReengagementError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
  console.error(`agent re-engagement ${what} error:`, err?.message);
  return NextResponse.json({ error: `Could not ${what}` }, { status: 500, headers: NO_STORE });
};

/**
 * GET /api/admin/agent-reengagement[?batchId=] — SUPER-ADMIN ONLY. The latest (or named) batch and its send records.
 * Reads only.
 */
export async function GET(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  try {
    const batchId = new URL(request.url).searchParams.get('batchId');
    return NextResponse.json(await batchStatus({ batchId }), { headers: NO_STORE });
  } catch (err) { return fail(err, 'load the batch'); }
}

/**
 * POST /api/admin/agent-reengagement — SUPER-ADMIN ONLY. Body: { campaignKey?, removed?: { uid: note } }.
 * Prepares a batch from live data: the top agents, their campaigns and figures, who was left out and why.
 * Writes only the batch record. Sends nothing.
 */
export async function POST(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  try {
    const batch = await prepareBatch({ adminUid: auth.uid, campaignKey: body?.campaignKey || undefined, removed: body?.removed || {} });
    return NextResponse.json({ batch }, { headers: NO_STORE });
  } catch (err) { return fail(err, 'prepare the batch'); }
}
