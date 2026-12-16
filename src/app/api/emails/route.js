import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../../firebase/adminApp';
import { verifyAuth } from '../middleware/auth';
import { getPropertyReportAccess } from '../services/propertyAccessService';
import { sendPropertyLiveEmail, sendPropertyAgentEmail } from '../services/resendService';

/**
 * POST /api/emails[?type=agent]  { propertyId, email? }
 *
 * Sends the "your property is now live" email (default) or the "new prospect added" agent email (?type=agent)
 * about ONE property. No web page calls this; it was ported from the legacy Firebase `api` function
 * (/send-approval, /send-agent) and may still be called by an old mobile-app build.
 *
 * It used to send either email to ANY address with ANY name/address text for any signed-in account (anyone can
 * self-register), and the templates did not escape those values — an open relay for Premarket-branded phishing.
 * It now (docs/security-fix-emails-endpoint.md):
 *   - requires `propertyId`, and the caller must own that property (property.userId) or be a superAdmin;
 *   - sends only to the caller's OWN account email (from their verified token) — `email` in the body is optional
 *     and refused if it is any other address. A superAdmin may send a property's email to any address;
 *   - takes the name, address and visibility from the stored records, never from the request (the old
 *     `name` / `address` / `visibility` body fields are ignored), and the templates escape them;
 *   - allows 20 sends per account per day (durable counter in the server-only emailLog collection).
 */
const DAILY_LIMIT = 20;

const normEmail = (v) => String(v || '').trim().toLowerCase();

async function chargeDailyAllowance(uid) {
  const day = new Date().toISOString().slice(0, 10);
  const ref = adminDb.collection('emailLog').doc(`emails_route__${uid}__${day}`);
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count = snap.exists ? snap.data().count || 0 : 0;
    if (count >= DAILY_LIMIT) return false;
    tx.set(ref, { type: 'emails_route', uid, day, count: count + 1, updatedAt: FieldValue.serverTimestamp() });
    return true;
  });
}

export async function POST(request) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.authenticated) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type');
    const body = await request.json().catch(() => ({}));
    const propertyId = typeof body?.propertyId === 'string' ? body.propertyId.trim() : '';

    if (!propertyId || propertyId.includes('/')) {
      return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });
    }

    const propertySnap = await adminDb.collection('properties').doc(propertyId).get();
    if (!propertySnap.exists) {
      return NextResponse.json({ error: 'Property not found' }, { status: 404 });
    }
    const property = propertySnap.data();

    // Owner or superAdmin only — the same shared check send-report uses. Office admins, BSOs and team members have
    // read-only access to a campaign and are refused here.
    const access = await getPropertyReportAccess(adminDb, { uid: auth.uid, property });
    if (access !== 'owner' && access !== 'superAdmin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const own = normEmail(auth.email);
    const requested = normEmail(body?.email);
    let recipient;
    if (access === 'superAdmin') {
      recipient = requested || own;
    } else {
      if (!own) return NextResponse.json({ error: 'Your account has no email address to send to' }, { status: 400 });
      if (requested && requested !== own) {
        return NextResponse.json({ error: 'You can only send this email to your own email address' }, { status: 403 });
      }
      recipient = own;
    }
    if (!recipient) return NextResponse.json({ error: 'Missing email' }, { status: 400 });

    if (!(await chargeDailyAllowance(auth.uid))) {
      return NextResponse.json({ error: 'You have reached today’s limit for these emails. Please try again tomorrow.' }, { status: 429 });
    }

    // Everything shown in the email comes from stored records. The greeting uses the listing owner's first name only
    // when the email goes to the owner's own address; otherwise it is the template's neutral "Hi there".
    const ownerSnap = await adminDb.collection('users').doc(property.userId).get();
    const owner = ownerSnap.exists ? ownerSnap.data() : {};
    const ownerEmail = access === 'owner' ? own : normEmail(owner.email);
    const name = recipient === ownerEmail ? owner.firstName || null : null;
    const address = property.formattedAddress || property.address || 'your property';

    if (type === 'agent') {
      await sendPropertyAgentEmail(recipient, name, address);
      return NextResponse.json({ success: true, message: 'Agent email sent' });
    }

    // Default to property live email (was approval email)
    await sendPropertyLiveEmail(recipient, name, address, property.visibility === true);
    return NextResponse.json({ success: true, message: 'Property live email sent' });
  } catch (err) {
    console.error('Error sending email:', err);
    return NextResponse.json({ error: 'Failed to send email' }, { status: 500 });
  }
}
