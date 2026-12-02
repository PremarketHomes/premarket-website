import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../middleware/auth';
import { previewReport } from '../../../services/hphWeeklyDelivery';

export const maxDuration = 60;
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * GET /api/admin/hph-weekly-report/preview — SUPER-ADMIN ONLY. The email Thursday's run would send if it ran now
 * (subject, HTML, plain text, flags and the figures behind them). Reads only: nothing is sent or written.
 */
export async function GET(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  try {
    return NextResponse.json(await previewReport(), { headers: NO_STORE });
  } catch (err) {
    console.error('HPH weekly report preview error:', err?.message);
    return NextResponse.json({ error: 'Could not build the preview' }, { status: 500, headers: NO_STORE });
  }
}
