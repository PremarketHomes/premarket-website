import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../middleware/auth';
import { sendMilestoneTest, MilestoneError } from '../../../services/campaignMilestones';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * POST /api/admin/campaign-milestones/test — SUPER-ADMIN ONLY. Body: { campaignId, milestone, requestId }.
 * Sends ONE test copy (subject prefixed [TEST]) to the approved inbox only. Nothing goes to an agent and no milestone
 * is recorded against the campaign.
 */
export async function POST(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  try {
    const result = await sendMilestoneTest({ propertyId: body?.campaignId, milestone: body?.milestone, adminUid: auth.uid, requestId: body?.requestId });
    return NextResponse.json({ success: result.accepted, ...result }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof MilestoneError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    console.error('campaign milestone test error:', err?.message);
    return NextResponse.json({ error: 'Could not send the test email' }, { status: 500, headers: NO_STORE });
  }
}
