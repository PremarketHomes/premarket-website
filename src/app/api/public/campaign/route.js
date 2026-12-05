import { NextResponse } from 'next/server';
import { adminDb } from '../../../firebase/adminApp';
import { loadPublicCampaign } from '../../services/publicCampaign';

/**
 * GET /api/public/campaign?propertyId=...
 *
 * Public, unauthenticated: the buyer-facing view of ONE campaign, for someone who has its link (the campaign page reads
 * it after the first render). Only the allowlisted fields in services/publicCampaign.js — never vendor contact details,
 * internal ids, stats or billing, and no street address for a suburb-only campaign. There is deliberately no way to list
 * or search campaigns here.
 */
export async function GET(request) {
  try {
    const propertyId = new URL(request.url).searchParams.get('propertyId') || '';
    const property = await loadPublicCampaign(adminDb, propertyId);
    if (!property) return NextResponse.json({ property: null }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.json({ property }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('public campaign error:', error);
    return NextResponse.json({ error: 'Failed to load campaign' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
