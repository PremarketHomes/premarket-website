// Founder notification TEST send (super-admin button). Sends ONE clearly labelled TEST email to each configured
// recipient, with fictional details and sample figures.
//
// It never creates or touches a campaign, billing charge, invoice, founderNotifications record or emailLog delivery
// record, and it reads no real campaign or revenue data, so it cannot affect any genuine notification or total. The
// only write is `lastTest` on the server-only config document (masked recipients + the provider's acceptance), so a
// super-admin can see the outcome.
//
// Exactly once per click: the browser sends a requestId; each recipient's send uses the Resend Idempotency-Key
// founder_test__{requestId}__{recipientKey}, so a double-click or retry of the same request can never deliver twice.
// A short cooldown stops a second deliberate click from sending again straight away.
import { adminDb } from '../../firebase/adminApp';
import { sendEmail } from './resendService';
import { BASE_URL } from './emailTemplates';
import { CONFIG_PATH, getFounderNotificationConfig, recipientKey, maskEmail } from './founderNotificationConfig';
import { buildFounderCampaignEmail } from './founderCampaignEmail';
import { scrubError } from './founderNotificationService';

export const TEST_COOLDOWN_MS = 60e3;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export class FounderTestError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

/** The fictional campaign used for every test email (no real data). */
export function fictionalTestDetails(now = new Date()) {
  return {
    test: true,
    kind: 'paid',
    revenue: 200,
    wholesaleAmount: 200,
    address: 'TEST ONLY — 1 Sample Street, Exampleville QLD 4000',
    thumbnailUrl: null,
    sellingAgent: 'Test Agent (fictional)',
    office: 'Sample Realty (fictional)',
    createdBy: null,
    launchedAt: now.toISOString(),
    adminUrl: `${BASE_URL}/dashboard/admin/invoicing`,
    totals: {
      sample: true,
      today: { paidCount: 1, revenue: 200, complimentary: 0, launches: 1 },
      month: { paidCount: 1, revenue: 200, complimentary: 0, launches: 1, label: 'Sample month' },
    },
    cash: null,
  };
}

export async function sendFounderTestEmail({ adminUid, requestId, now = new Date() }) {
  if (typeof requestId !== 'string' || !REQUEST_ID_RE.test(requestId)) throw new FounderTestError('Invalid request', 400);
  const config = await getFounderNotificationConfig();
  if (config.recipients.length === 0) throw new FounderTestError('Save at least one recipient first', 400);

  const ref = adminDb.collection(CONFIG_PATH[0]).doc(CONFIG_PATH[1]);
  const snap = await ref.get();
  const last = snap.exists ? snap.data()?.lastTest : null;
  const lastMs = last?.at ? Date.parse(last.at) : NaN;
  if (last && last.requestId !== requestId && Number.isFinite(lastMs) && now.getTime() - lastMs < TEST_COOLDOWN_MS) {
    throw new FounderTestError('A test email was just sent. Wait a minute before sending another.', 429);
  }

  const email = buildFounderCampaignEmail(fictionalTestDetails(now));
  const results = [];
  for (const address of config.recipients) {
    const key = recipientKey(address);
    try {
      const res = await sendEmail({ to: address, subject: email.subject, html: email.html, text: email.text, idempotencyKey: `founder_test__${requestId}__${key}` });
      results.push({ recipient: maskEmail(address), accepted: !res?.suppressed, providerId: res?.data?.id || null, suppressed: res?.suppressed === true, error: null });
    } catch (err) {
      results.push({ recipient: maskEmail(address), accepted: false, providerId: null, suppressed: false, error: scrubError(err) });
    }
  }
  const lastTest = { at: now.toISOString(), byUid: adminUid || null, requestId, subject: email.subject, results };
  await ref.set({ lastTest }, { merge: true });
  return lastTest;
}
