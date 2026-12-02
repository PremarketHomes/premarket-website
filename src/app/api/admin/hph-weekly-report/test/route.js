import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../middleware/auth';
import { sendTestReport, HphWeeklyError } from '../../../services/hphWeeklyDelivery';

export const maxDuration = 60;
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * POST /api/admin/hph-weekly-report/test — SUPER-ADMIN ONLY. Body: { requestId }.
 * Sends ONE test copy of this week's report (live figures, subject prefixed [TEST]) to the approved recipient only.
 * It is not the weekly delivery and changes nothing else.
 */
export async function POST(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  try {
    const result = await sendTestReport({ adminUid: auth.uid, requestId: body?.requestId });
    return NextResponse.json({ success: result.accepted, ...result }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof HphWeeklyError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    console.error('HPH weekly report test error:', err?.message);
    return NextResponse.json({ error: 'Could not send the test email' }, { status: 500, headers: NO_STORE });
  }
}
