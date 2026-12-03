import { NextResponse } from 'next/server';
import { verifyAdmin } from '../../middleware/auth';
import { getHphWeeklyConfig, updateHphWeeklyConfig, publicConfig, HphWeeklyConfigError } from '../../services/hphWeeklyConfig';
import { getDeliveryActivity, getCopyActivity } from '../../services/hphWeeklyDelivery';
import { nextDeliveryAt, FIRST_DELIVERY_DATE } from '../../services/hphWeeklyTime';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * GET /api/admin/hph-weekly-report — SUPER-ADMIN ONLY. The weekly HPH report's switch, masked recipient, next
 * delivery time, last test, recent deliveries and recent manual copies. The recipient address itself is never returned.
 */
export async function GET(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  try {
    const [config, deliveries, copies] = await Promise.all([getHphWeeklyConfig(), getDeliveryActivity(), getCopyActivity().catch(() => [])]);
    const next = nextDeliveryAt(new Date());
    return NextResponse.json({ ...publicConfig(config), nextDeliveryAt: next ? next.toISOString() : null, firstDeliveryDate: FIRST_DELIVERY_DATE, deliveries, copies }, { headers: NO_STORE });
  } catch (err) {
    console.error('HPH weekly report GET error:', err?.message);
    return NextResponse.json({ error: 'Could not load the weekly report settings' }, { status: 500, headers: NO_STORE });
  }
}

/**
 * PUT /api/admin/hph-weekly-report — SUPER-ADMIN ONLY. Body: { enabled?: boolean, recipient?: string }.
 * Only the approved recipient is accepted; switching on requires it.
 */
export async function PUT(request) {
  const auth = await verifyAdmin(request);
  if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  const body = await request.json().catch(() => null);
  if (!body || (body.enabled !== undefined && typeof body.enabled !== 'boolean') || (body.recipient !== undefined && typeof body.recipient !== 'string')) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers: NO_STORE });
  }
  try {
    await updateHphWeeklyConfig({ enabled: body.enabled, recipient: body.recipient }, { adminUid: auth.uid });
    return NextResponse.json({ success: true, ...publicConfig(await getHphWeeklyConfig()) }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof HphWeeklyConfigError) return NextResponse.json({ error: err.message }, { status: 400, headers: NO_STORE });
    console.error('HPH weekly report PUT error:', err?.message);
    return NextResponse.json({ error: 'Could not save the weekly report settings' }, { status: 500, headers: NO_STORE });
  }
}
