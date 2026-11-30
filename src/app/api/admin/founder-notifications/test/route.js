import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../middleware/auth';
import { sendFounderTestEmail, FounderTestError } from '../../../services/founderTestEmail';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * POST /api/admin/founder-notifications/test — SUPER-ADMIN ONLY. Body: { requestId }.
 * Sends one clearly labelled TEST founder notification (fictional details) to each configured recipient and returns
 * whether the email provider accepted each one. Creates no campaign, charge, invoice or genuine delivery record.
 */
export async function POST(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  try {
    const result = await sendFounderTestEmail({ adminUid: auth.uid, requestId: body?.requestId });
    return NextResponse.json({ success: result.results.every((r) => r.accepted), ...result }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof FounderTestError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    console.error('Founder test email error:', err?.message);
    return NextResponse.json({ error: 'Could not send the test email' }, { status: 500, headers: NO_STORE });
  }
}
