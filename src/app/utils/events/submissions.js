/**
 * Your Day property submissions: the shared vocabulary (safe for client and server).
 *
 * An agent submits a link to their existing online listing; Premarket imports it, reviews it, reserves a sponsored
 * place for it and creates the campaign. One submission = one property = at most one sponsored place.
 *
 *   received ─▶ importing ─▶ review ─▶ reserved ─▶ ready
 *                    │          │  ▲       │
 *                    ▼          ▼  │       ▼ (released / lapsed: back to review)
 *                 (failed:   needs_info
 *                  review)      waitlisted (no place free: first in line when one frees up)
 *   Any open state ─▶ rejected | duplicate | withdrawn | archived   (closed; never billed, never a campaign)
 */

export const SUBMISSION_STATUSES = Object.freeze([
  'received', 'importing', 'review', 'needs_info', 'reserved', 'waitlisted', 'ready',
  'rejected', 'duplicate', 'withdrawn', 'archived',
]);

/** States in which the submission is still being worked on (it may still become a campaign). */
export const OPEN_SUBMISSION_STATUSES = Object.freeze(['received', 'importing', 'review', 'needs_info', 'reserved', 'waitlisted']);
export const CLOSED_SUBMISSION_STATUSES = Object.freeze(['ready', 'rejected', 'duplicate', 'withdrawn', 'archived']);
export const isOpenSubmission = (s) => OPEN_SUBMISSION_STATUSES.includes(s?.status ?? s);

/** What the AGENT sees (Premarket's admin console shows the internal status). */
export const AGENT_STATUS = Object.freeze({
  received: { label: 'Received', detail: 'We have your property link and will start preparing your campaign shortly.' },
  importing: { label: 'Importing', detail: 'We’re bringing in your listing details.' },
  under_review: { label: 'Under review', detail: 'Our team is checking your property details.' },
  awaiting_approval: { label: 'Awaiting sponsorship approval', detail: 'Your property details are ready. We’re confirming its sponsored place.' },
  needs_info: { label: 'Additional information required', detail: 'We need a little more information before we can finish your campaign.' },
  reserved: { label: 'Sponsorship reserved', detail: 'A sponsored place is held for this property while we finish your campaign.' },
  waitlisted: { label: 'Waitlisted', detail: 'All sponsored places are currently allocated. This property is in line for the next place that becomes available.' },
  ready: { label: 'Campaign ready', detail: 'Your campaign is live. Share your links with your buyer database.' },
  not_eligible: { label: 'Not eligible', detail: 'This property can’t be part of Your Day. Contact us if you have a question.' },
  duplicate: { label: 'Already submitted', detail: 'This property has already been submitted for Your Day. Our team will confirm the details with you.' },
  withdrawn: { label: 'Withdrawn', detail: 'You withdrew this property.' },
  archived: { label: 'Closed', detail: 'This submission is closed.' },
});

/**
 * The agent-facing status key for a stored submission. `review` reads "Awaiting sponsorship approval" only once
 * Premarket's reviewer has confirmed the price basis, the content reuse and the auction details (an import alone,
 * however complete, still needs that check), otherwise "Under review".
 */
export function agentStatusKey(sub) {
  const r = sub?.review;
  switch (sub?.status) {
    case 'received': return 'received';
    case 'importing': return 'importing';
    case 'review': return r?.priceBasis?.amount && r?.priceBasis?.rulesReviewed === true && r?.contentRightsConfirmed === true && r?.auctionConfirmed === true ? 'awaiting_approval' : 'under_review';
    case 'needs_info': return 'needs_info';
    case 'reserved': return 'reserved';
    case 'waitlisted': return 'waitlisted';
    case 'ready': return 'ready';
    case 'rejected': return 'not_eligible';
    case 'duplicate': return 'duplicate';
    case 'withdrawn': return 'withdrawn';
    default: return 'archived';
  }
}

export const agentStatusOf = (sub) => {
  const key = agentStatusKey(sub);
  return { key, ...AGENT_STATUS[key] };
};

/** The campaign property types (same codes as the Add Campaign wizard's homeTypes, 1-based). */
export const PROPERTY_TYPE_OPTIONS = Object.freeze([
  { code: 1, label: 'House' }, { code: 2, label: 'Apartment' }, { code: 3, label: 'Villa' }, { code: 4, label: 'Townhouse' },
  { code: 5, label: 'Acreage' }, { code: 6, label: 'Duplex' }, { code: 7, label: 'Land' },
]);

/** Best wizard code for a published property type ("Townhouse", "Unit", …), or null when it isn't clear. */
export function propertyTypeCodeFor(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return null;
  if (/\b(apartment|unit|flat|studio)\b/.test(t)) return 2;
  if (/\bvilla\b/.test(t)) return 3;
  if (/\b(townhouse|terrace)\b/.test(t)) return 4;
  if (/\b(acreage|rural|lifestyle|farm)\b/.test(t)) return 5;
  if (/\b(duplex|semi)/.test(t)) return 6;
  if (/\b(land|section|lot|vacant)\b/.test(t)) return 7;
  if (/\b(house|home|residence|residential)\b/.test(t)) return 1;
  return null;
}

/** Where an opinion-range basis came from (the admin must choose one; it is never inferred). */
export const PRICE_BASIS_SOURCES = Object.freeze({
  'published-price': 'Price published on the listing',
  'agent-written': 'Agent’s written price estimate',
  'comparable-sales': 'Comparable sales evidence supplied by the agent',
  other: 'Other (explained in the note)',
});
