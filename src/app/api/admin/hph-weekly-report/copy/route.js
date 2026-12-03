import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../middleware/auth';
import { previewEditionCopy, sendEditionCopy, HphWeeklyError } from '../../../services/hphWeeklyDelivery';

export const maxDuration = 60;
const NO_STORE = { 'Cache-Control': 'no-store' };

function errorResponse(err, fallback, label) {
  if (err instanceof HphWeeklyError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
  console.error(`HPH weekly report copy ${label} error:`, err?.message);
  return NextResponse.json({ error: fallback }, { status: 500, headers: NO_STORE });
}

/**
 * GET /api/admin/hph-weekly-report/copy?dateKey=YYYY-MM-DD&mode=original|updated — SUPER-ADMIN ONLY.
 * The exact email a copy of that delivered edition would be. Reads only: nothing is sent or written.
 */
export async function GET(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const { searchParams } = new URL(request.url);
  try {
    return NextResponse.json(await previewEditionCopy({ dateKey: searchParams.get('dateKey'), mode: searchParams.get('mode') }), { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err, 'Could not build the copy', 'preview');
  }
}

/**
 * POST /api/admin/hph-weekly-report/copy — SUPER-ADMIN ONLY. Body: { requestId, dateKey, mode, confirmed: true }.
 * Emails ONE copy of a delivered edition to the approved recipient only. It is not a delivery: the edition's record,
 * the weekly schedule and the case-study history are not changed; the copy is logged on its own.
 */
export async function POST(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  try {
    const result = await sendEditionCopy({ adminUid: auth.uid, requestId: body?.requestId, dateKey: body?.dateKey, mode: body?.mode, confirmed: body?.confirmed });
    return NextResponse.json({ success: result.accepted, ...result }, { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err, 'Could not send the copy', 'send');
  }
}
