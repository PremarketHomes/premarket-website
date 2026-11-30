import { NextResponse } from 'next/server';
import { adminDb } from '../../../../firebase/adminApp';
import { verifyAuth } from '../../../middleware/auth';
import { updateCampaignAddress } from '../../../services/managedCampaignService';

/**
 * POST /api/properties/{id}/address — correct an existing campaign's address in place.
 * Body: { formattedAddress, unitNumber?, streetNumber, streetName, suburb, state, postcode, addressSource?, googlePlaceId?,
 *         location?, locationSource? }
 * Allowed: anyone who may edit the campaign (owner, managing BSO, office admin of an office-managed campaign, team
 * manager) or a super-admin. Same campaign id, buyer link, opinions, photos and billing charge; audited.
 */
export async function POST(request, { params }) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status });
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    const me = await adminDb.collection('users').doc(auth.uid).get();
    const superAdmin = me.exists && me.data()?.superAdmin === true;
    const result = await updateCampaignAddress(adminDb, { actorUid: auth.uid, propertyId: id, input: body, superAdmin });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    if (!err.status) console.error('Campaign address correction error:', err);
    return NextResponse.json({ error: err.status ? err.message : 'Failed to save the address' }, { status: err.status || 500 });
  }
}
