import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../middleware/auth';
import { buildTestCopy, MilestoneError } from '../../../services/campaignMilestones';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * GET /api/admin/campaign-milestones/preview?campaignId=…&milestone=3|10 — SUPER-ADMIN ONLY. The email that campaign's
 * selling agent would receive, as a test copy. Reads only; nothing is sent or recorded.
 */
export async function GET(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const q = new URL(request.url).searchParams;
  try {
    const { email, recipientNote } = await buildTestCopy({ propertyId: q.get('campaignId'), milestone: q.get('milestone'), recipientEmail: null });
    return NextResponse.json({ subject: email.subject, html: email.html, text: email.text, recipientNote }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof MilestoneError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    console.error('campaign milestone preview error:', err?.message);
    return NextResponse.json({ error: 'Could not build the preview' }, { status: 500, headers: NO_STORE });
  }
}
