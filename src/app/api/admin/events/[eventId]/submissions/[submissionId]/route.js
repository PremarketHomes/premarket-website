import { adminDb } from '../../../../../../firebase/adminApp';
import { eventHandler, json, readJson } from '../../../../../services/events/eventRoute';
import { getAdminSubmission, adminSubmissionAction } from '../../../../../services/events/eventSubmissions';
import {
  queueFounderAlert, sendFounderAlert, checkPlaceThresholds, submissionAlertData,
} from '../../../../../services/events/eventFounderAlerts';
import { queueEventEmail } from '../../../../../services/events/eventEmails';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** GET — one submission with its import, extracted listing, review, checklist and history (superAdmin). */
export const GET = eventHandler(async ({ eventId, params }) => json({ submission: await getAdminSubmission(adminDb, { eventId, submissionId: params.submissionId }) }), { auth: 'admin' });

/**
 * POST { action, … } — import | save { review } | request-info { message } | reserve | release | assign { uid } |
 * reject { reason } | mark-duplicate { of } | archive | reopen | approve { reviewStartedAt }.
 * Approve runs the whole pipeline (place → campaign + excluded billing record + attribution → links → email), and is
 * safe to repeat.
 */
export const POST = eventHandler(async ({ request, eventId, uid, params }) => {
  const body = await readJson(request);
  const res = await adminSubmissionAction(adminDb, { eventId, submissionId: params.submissionId, body, actorUid: uid });
  // Founder alerts (off unless switched on, never while the event is private; each sent at most once). A sponsored
  // campaign is announced here, with its console link, instead of by the general "campaign launched" founder email.
  const alertData = submissionAlertData(res.submission);
  if (body.action === 'approve' && res.campaign?.propertyId) {
    queueFounderAlert(async () => {
      await sendFounderAlert(adminDb, { eventId, kind: 'campaign', key: res.campaign.propertyId, data: alertData });
      await checkPlaceThresholds(adminDb, { eventId });
    });
  }
  if (body.action === 'reserve' && res.allocation && !res.allocation.existing) queueFounderAlert(() => checkPlaceThresholds(adminDb, { eventId }));
  if (body.action === 'request-info') {
    queueFounderAlert(() => sendFounderAlert(adminDb, {
      eventId, kind: 'needs_info', key: `${params.submissionId}_${res.submission?.updatedAt || Date.now()}`,
      data: { ...alertData, detail: 'Premarket has asked the agent for it; they reply from their Your Day workspace.' },
    }));
  }
  // An explicit "reserve" tells the agent a place is held (send-once per reservation; OFF unless switched on).
  if (body.action === 'reserve' && res.allocation && !res.allocation.existing) {
    queueEventEmail({ eventId, type: 'allocationConfirmed', uid: res.submission.uid, key: `${res.allocation.id}_${res.allocation.reservedAtMs}`, ctx: { country: res.submission.agent?.country, address: res.submission.address } });
  }
  const { submission, campaign = null, email = null, waitlisted = undefined, import: imp = undefined, allocation = undefined } = res;
  return json({
    submission,
    ...(campaign ? { campaign } : {}),
    ...(email ? { email } : {}),
    ...(waitlisted !== undefined ? { waitlisted } : {}),
    ...(imp ? { import: imp } : {}),
    ...(allocation ? { allocation: { id: allocation.id, expiresAt: allocation.expiresAtMs ? new Date(allocation.expiresAtMs).toISOString() : null, existing: allocation.existing === true } } : {}),
  });
}, { auth: 'admin' });
