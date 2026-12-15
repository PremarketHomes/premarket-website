import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../middleware/auth';
import { milestoneStatus, setMilestonesEnabled, MilestoneError } from '../../services/campaignMilestones';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

/** GET /api/admin/campaign-milestones — SUPER-ADMIN ONLY: on/off state, last run, recent milestone records, test campaigns. */
export async function GET(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  try {
    return NextResponse.json(await milestoneStatus(), { headers: NO_STORE });
  } catch (err) {
    console.error('campaign milestones status error:', err?.message);
    return NextResponse.json({ error: 'Could not load campaign milestone emails' }, { status: 500, headers: NO_STORE });
  }
}

/**
 * POST /api/admin/campaign-milestones — SUPER-ADMIN ONLY. Body: { enabled: true|false }.
 * Switching on starts from now: milestones campaigns have already reached are never emailed.
 */
export async function POST(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  try {
    const config = await setMilestonesEnabled({ enabled: body?.enabled, adminUid: auth.uid });
    return NextResponse.json({ success: true, enabled: config.enabled, enabledFrom: config.enabledFrom || null }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof MilestoneError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    console.error('campaign milestones update error:', err?.message);
    return NextResponse.json({ error: 'Could not update campaign milestone emails' }, { status: 500, headers: NO_STORE });
  }
}
