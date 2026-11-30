import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../middleware/auth';
import { getFounderNotificationConfig, updateFounderNotificationConfig, MAX_RECIPIENTS } from '../../services/founderNotificationConfig';
import { getFounderNotificationActivity } from '../../services/founderNotificationService';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * GET /api/admin/founder-notifications — SUPER-ADMIN ONLY (verifyAdmin requires users/{uid}.superAdmin === true).
 * The founder "campaign launched" email settings (enabled, recipients, enabledFrom) plus recent activity and problems
 * (recipient addresses masked, errors scrubbed). Nobody else can read the recipients: the config lives in the
 * server-only adminConfig collection and this is the only route that returns it.
 */
export async function GET(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  try {
    const [config, activity] = await Promise.all([getFounderNotificationConfig(), getFounderNotificationActivity()]);
    return NextResponse.json({ ...config, maxRecipients: MAX_RECIPIENTS, activity }, { headers: NO_STORE });
  } catch (err) {
    console.error('Founder notifications GET error:', err?.message);
    return NextResponse.json({ error: 'Could not load founder notification settings' }, { status: 500, headers: NO_STORE });
  }
}

/**
 * PUT /api/admin/founder-notifications — SUPER-ADMIN ONLY. Body: { enabled?: boolean, recipients?: string[] }.
 * Switching on stamps enabledFrom = now, so no earlier campaign is ever notified.
 */
export async function PUT(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  if (!body || (body.enabled !== undefined && typeof body.enabled !== 'boolean') || (body.recipients !== undefined && !Array.isArray(body.recipients))) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers: NO_STORE });
  }
  try {
    const config = await updateFounderNotificationConfig({ enabled: body.enabled, recipients: body.recipients }, { adminUid: auth.uid });
    return NextResponse.json({ success: true, ...config }, { headers: NO_STORE });
  } catch (err) {
    const message = String(err?.message || 'Could not save');
    const userError = /valid email|At most|Add at least one|must be a list/.test(message);
    if (!userError) console.error('Founder notifications PUT error:', message);
    return NextResponse.json({ error: userError ? message : 'Could not save founder notification settings' }, { status: userError ? 400 : 500, headers: NO_STORE });
  }
}
