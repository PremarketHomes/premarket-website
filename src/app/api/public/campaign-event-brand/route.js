import { NextResponse } from 'next/server';
import { adminDb } from '../../../firebase/adminApp';
import { parseProfileIds } from '../../services/publicProfileService';
import { resolveCampaignEventBrands } from '../../services/events/eventBranding';

/**
 * GET /api/public/campaign-event-brand?ids=propertyId1,propertyId2
 *
 * Public, unauthenticated, display only. For each campaign: the KEY of the central event brand it takes ({ key } or
 * null; see services/events/eventBranding.js and utils/events/yourdayBranding.js). Never returns an event record,
 * agent, office, allocation or any other field. With event features off it answers null for everything without
 * reading anything. Any failure answers "no brand", so a page simply keeps its normal appearance.
 */
export async function GET(request) {
  try {
    const ids = parseProfileIds(new URL(request.url).searchParams.get('ids'));
    if (ids.length === 0) return NextResponse.json({ brands: {} });
    const brands = await resolveCampaignEventBrands(adminDb, ids);
    return NextResponse.json(
      { brands },
      { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } },
    );
  } catch (error) {
    console.error('campaign-event-brand error:', error);
    return NextResponse.json({ brands: {} });
  }
}
