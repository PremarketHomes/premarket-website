import { NextResponse } from 'next/server';
import { verifyCron } from '../../middleware/auth';
import { runMilestones } from '../../services/campaignMilestones';

// Under the run lock (RUN_LOCK_MS, 110 s) and the emailLog claim's 2-minute stale window, so runs never overlap.
export const maxDuration = 90;
export const dynamic = 'force-dynamic';

/**
 * GET — Vercel cron, every 15 minutes (vercel.json). Sends campaign milestone emails (3 and 10 genuine buyer price
 * opinions) to selling agents, once per campaign and milestone, only while switched on in Admin › Invoicing › Settings.
 * Switched off, it reads one settings document and stops. See services/campaignMilestones.js.
 */
export async function GET(request) {
  const auth = verifyCron(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const result = await runMilestones();
    return NextResponse.json({ success: result.status !== 'failed', ...result }, { status: result.status === 'failed' ? 500 : 200 });
  } catch (err) {
    console.error('campaign milestone cron error:', err?.message);
    return NextResponse.json({ success: false, error: 'Campaign milestone run failed' }, { status: 500 });
  }
}
