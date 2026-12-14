import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../../middleware/auth';
import { previewForAgent, ReengagementError } from '../../../services/agentReengagement';

export const maxDuration = 90;
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * GET /api/admin/agent-reengagement/preview?batchId=&uid=[&format=pdf] — SUPER-ADMIN ONLY.
 * One agent's email (JSON: subject, html, text, figures, checks) or the fresh PDF report that would be attached.
 * Reads only: nothing is sent or written.
 */
export async function GET(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const params = new URL(request.url).searchParams;
  try {
    const built = await previewForAgent({ batchId: params.get('batchId'), uid: params.get('uid') });
    if (params.get('format') === 'pdf') {
      return new Response(built.pdf.content, {
        status: 200,
        headers: { ...NO_STORE, 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${built.pdf.filename}"` },
      });
    }
    return NextResponse.json({
      subject: built.email.subject, html: built.email.html, text: built.email.text, tiles: built.email.tiles,
      figures: built.figures, checks: built.checks, address: built.address, status: built.status,
      report: { filename: built.pdf.filename, bytes: built.pdf.bytes, sha256: built.pdf.sha256 },
    }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof ReengagementError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
    console.error('agent re-engagement preview error:', err?.message);
    return NextResponse.json({ error: 'Could not build the preview' }, { status: 500, headers: NO_STORE });
  }
}
