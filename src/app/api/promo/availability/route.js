import { NextResponse } from 'next/server';
import { adminDb } from '../../../firebase/adminApp';
import { verifyAuth } from '../../middleware/auth';
import { hasEligiblePromotionForAgent } from '../../services/promotions';
import { loadUser, resolveCreatorRole } from '../../services/managedCampaignService';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * GET /api/promo/availability?ownerUid=...
 * Whether the campaign page should show its promo code field for this SELLING AGENT: the caller themself, or (for an
 * office admin / BSO) an agent of their own office, authorised exactly like POST /api/promo/check and campaign creation.
 *
 * Answers only { available: true | false }: true while some promotion is running that this agent is eligible for and
 * hasn't used. No code, name, date or reason is ever returned, so nothing about any promotion can be learned from it.
 * Read-only. Showing the field grants nothing: every code is still validated (including expiry) by /api/promo/check
 * and again, inside the creating transaction, by promo-create / managed creation.
 */
export async function GET(request) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.authenticated) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });

    const requested = new URL(request.url).searchParams.get('ownerUid');
    const ownerUid = requested && requested !== auth.uid ? requested : auth.uid;
    if (ownerUid !== auth.uid) {
      const owner = await loadUser(adminDb, ownerUid);
      const role = owner ? await resolveCreatorRole(adminDb, { actorUid: auth.uid, owner }) : null;
      if (!role) return NextResponse.json({ error: 'Agent not found' }, { status: 404, headers: NO_STORE }); // never confirm agents outside your office
    }

    const available = await hasEligiblePromotionForAgent(adminDb, { ownerUid });
    return NextResponse.json({ available }, { headers: NO_STORE });
  } catch (err) {
    console.error('Promo availability error:', err);
    return NextResponse.json({ error: 'Could not check promotions' }, { status: 500, headers: NO_STORE });
  }
}
