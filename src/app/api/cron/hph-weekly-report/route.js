import { NextResponse } from 'next/server';
import { verifyCron } from '../../middleware/auth';
import { runScheduledDelivery } from '../../services/hphWeeklyDelivery';

// Under the emailLog claim's 2-minute stale window, so a slow run can never overlap a retry.
export const maxDuration = 90;
export const dynamic = 'force-dynamic';

/**
 * GET — Vercel cron, Wednesdays 22:00/22:15/22:30/22:45 UTC = Thursdays 08:00–08:45 Brisbane (vercel.json).
 * Sends the weekly HPH report to the single approved address, once per week, only while it is switched on in
 * Admin › Invoicing › Settings. Outside Thursday 08:00–08:59 Brisbane it does nothing.
 */
export async function GET(request) {
  const auth = verifyCron(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const result = await runScheduledDelivery();
    return NextResponse.json({ success: result.status !== 'failed', ...result }, { status: result.status === 'failed' ? 500 : 200 });
  } catch (err) {
    console.error('HPH weekly report cron error:', err?.message);
    return NextResponse.json({ success: false, error: 'HPH weekly report run failed' }, { status: 500 });
  }
}
