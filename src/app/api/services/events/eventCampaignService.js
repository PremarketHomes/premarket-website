/**
 * Sponsored event campaigns: the campaign, its excluded billing record and its event attribution are created in ONE
 * transaction, together with redeeming the submission's reserved place (its place document becomes 'redeemed', for
 * good) and the submission becoming 'ready'. There is never a moment where the campaign exists without its exclusion
 * (so no sweep can bill it) or without its attribution (so it can't be missed by event reporting), and a lost response
 * or a double click can't use a second place.
 *
 * Fully managed: a Premarket admin creates the campaign from a reviewed PROPERTY SUBMISSION (eventSubmissions.js);
 * agents never create Your Day campaigns themselves. The campaign is the ordinary `properties` document, in the same
 * shape the Add Campaign wizard writes for an agent's own campaign, owned by the selling agent, so the buyer
 * experience, reports, sharing and every existing dashboard work unchanged. Nothing about the event is stored on the
 * campaign document (the owner's browser can edit it): trusted attribution lives only in `eventCampaigns/{propertyId}`.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import { buildSponsorshipExclusion } from '../billingService';
import { ManagedCampaignError, sanitizePropertyInput, loadUser } from '../managedCampaignService';
import { pickNotificationUser } from '../../../utils/notificationUser';
import { normalizeCountry, campaignCountryFields } from '../../../utils/campaignCountry';
import {
  COLL, EventError, eventDefinition, effectiveConfig, participantDocId, auditEntry, submissionAllocationId,
} from './eventStore';
import { isLiveReservation, TX_ATTEMPTS, PLACES } from './eventLedger';

/** The campaign id for a submission: deterministic, so a retried approval finds the campaign it already made. */
export const eventPropertyIdForSubmission = ({ eventId, submissionId }) =>
  `p_${createHash('sha256').update(`event-submission:${eventId}:${submissionId}`).digest('hex').slice(0, 24)}`;

const COUNTRY_CURRENCY = { AU: 'AUD', NZ: 'NZD' };
const historyWith = (prev, entry) => [...(Array.isArray(prev) ? prev : []), entry].slice(-20);

/**
 * Create the sponsored campaign for a RESERVED submission. `actorUid` is the Premarket admin approving it; `input` is
 * the reviewed campaign (the same fields the Add Campaign wizard sends). `agentId` optionally names the selling
 * agent's own roster display entry (`agents/{id}`), used only if it is theirs.
 * Returns { propertyId, duplicate, allocationId, country }.
 */
export async function createSponsoredCampaign(db, {
  eventId, submissionId, actorUid, actorRole = 'superAdmin', input, agentId = null, publish = true, nowMs = Date.now(),
}) {
  const def = eventDefinition(eventId);
  if (typeof submissionId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(submissionId)) throw new EventError('Missing submission id', 400, 'invalid');

  let fields;
  // The country comes from Premarket's reviewed submission (see eventSubmissions.approveSubmission), not the agent.
  try { fields = sanitizePropertyInput(input, { trustedCountry: true }); } catch (e) {
    if (e instanceof ManagedCampaignError) throw new EventError(e.message, e.status || 400, 'invalid-campaign');
    throw e;
  }

  const propertyRef = db.collection('properties').doc(eventPropertyIdForSubmission({ eventId, submissionId }));
  const allocationId = submissionAllocationId(eventId, submissionId);
  if ((await propertyRef.get()).exists) return { propertyId: propertyRef.id, duplicate: true, allocationId };

  const subRef = db.collection(COLL.submissions).doc(submissionId);
  const subSnap = await subRef.get();
  const sub = subSnap.exists ? subSnap.data() : null;
  if (!sub || sub.eventId !== eventId) throw new EventError('Submission not found', 404, 'not-found');
  const ownerUid = sub.uid;
  const partRef = db.collection(COLL.participants).doc(participantDocId(eventId, ownerUid));
  const part = (await partRef.get()).data() || null;
  if (!part || part.status !== 'approved') throw new EventError('The agent must be an approved Your Day participant.', 403, 'not-approved');

  // Country: the property's country must match the agent's verified participation country.
  const campaignCountry = normalizeCountry(input?.country); // same rule as every campaign: 'NZ' only when chosen
  if (campaignCountry !== part.country) {
    throw new EventError(`This agent takes part in ${def.countries[part.country]?.name || part.country}: the property must be there too.`, 400, 'country-mismatch');
  }

  // The selling agent's own roster display entry, only if it is theirs (never trusted blindly).
  let roster = null;
  if (typeof agentId === 'string' && agentId && agentId.length <= 128 && !agentId.includes('/')) {
    const a = await db.collection('agents').doc(agentId).get();
    if (a.exists && a.data()?.userId === ownerUid) roster = { id: agentId, ...a.data() };
  }

  const data = {
    ...fields,
    createdAt: FieldValue.serverTimestamp(),
    imageUploadProgress: { uploaded: fields.imageUrls.length, total: fields.imageUrls.length, inProgress: false },
    offPlan: false, postcode: fields.postcode || '', priceHistory: [], toPrice: null, showPriceRange: false,
    // Reviewed and approved by Premarket, so it goes live straight away (unless the admin chose not to publish).
    active: true, visibility: publish === true, acceptingOffers: true,
    campaignId: 'FqMZd0mWlNlSBl66s7BN',
    isEager: null, clientName: null, clientEmail: null, clientPhone: null,
    wantsPremiumListing: false, agent: true, vendorUploaded: true, agentManaged: true,
    userId: ownerUid,
    agentId: roster ? roster.id : null, agentName: roster?.name || null, agentAvatar: roster?.avatar || null,
    stats: { views: 0 },
    termsAcceptedAt: FieldValue.serverTimestamp(),
    // Display only (the buyer page shows NZD for a New Zealand campaign). AU campaigns stay exactly as today.
    ...campaignCountryFields(campaignCountry),
  };

  const exclusion = await buildSponsorshipExclusion({
    propertyId: propertyRef.id, propertyAddress: data.formattedAddress || data.address, agentUserId: ownerUid,
    eventId, allocationId, valueAmount: def.sponsorship.valueAmount, valueCurrency: def.sponsorship.valueCurrency,
    reason: `${def.name}: sponsored campaign (A$${def.sponsorship.valueAmount} value, $0 payable). Not billable.`,
    attribution: { submissionId, officeId: part.officeId || null, officeKey: part.officeKey || null, officeName: part.declaredOffice?.name || null, country: campaignCountry },
  });

  const attribution = {
    eventId,
    propertyId: propertyRef.id,
    allocationId,
    submissionId,
    agentUid: ownerUid,
    uploadedByUid: actorUid,
    uploadedByRole: actorRole,
    creationPath: 'event-submission',
    officeId: part.officeId || null,
    officeKey: part.officeKey || null,
    declaredOffice: part.declaredOffice || null,
    country: campaignCountry,
    currency: COUNTRY_CURRENCY[campaignCountry],
    sponsored: true,
    sponsorshipValue: { amount: def.sponsorship.valueAmount, currency: def.sponsorship.valueCurrency },
    payable: { amount: 0, currency: def.sponsorship.valueCurrency },
    addressSnapshot: data.formattedAddress || data.address,
    region: fields.state || null,
    status: 'active',
    enrolledAt: FieldValue.serverTimestamp(),
    enrolledAtMs: nowMs,
    history: [{ at: nowMs, action: 'enrolled', by: actorUid, agentUid: ownerUid, submissionId }],
  };

  const allocationRef = db.collection(COLL.allocations).doc(allocationId);
  const outcome = await db.runTransaction(async (tx) => {
    const eventRef = db.collection(COLL.events).doc(eventId);
    const chargeRef = db.collection('propertyCharges').doc(propertyRef.id);
    const attributionRef = db.collection(COLL.campaigns).doc(propertyRef.id);
    const [propSnap, allocSnap, eventSnap, partNow, chargeSnap, subNow] = await Promise.all([
      tx.get(propertyRef), tx.get(allocationRef), tx.get(eventRef), tx.get(partRef), tx.get(chargeRef), tx.get(subRef),
    ]);
    if (propSnap.exists) return 'duplicate';
    const a = allocSnap.exists ? allocSnap.data() : null;
    const placeRef = a?.placeId ? db.collection(PLACES).doc(a.placeId) : null;
    const placeSnap = placeRef ? await tx.get(placeRef) : null;
    const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
    if (config.status !== 'open') throw new EventError('Sponsored campaigns are not open right now.', 409, 'event-closed');
    if (!partNow.exists || partNow.data().status !== 'approved') throw new EventError('The agent must be an approved Your Day participant.', 403, 'not-approved');
    const s = subNow.exists ? subNow.data() : null;
    if (!s || s.uid !== ownerUid) throw new EventError('This submission changed while it was being approved. Please reload it.', 409, 'submission-changed');
    if (s.status !== 'reserved' || s.allocationId !== allocationId) throw new EventError('This property doesn’t hold a sponsored place. Reserve one first.', 409, 'not-reserved');
    if (!a || a.eventId !== eventId || a.uid !== ownerUid || a.submissionId !== submissionId) throw new EventError('That sponsored place isn’t this property’s.', 403, 'not-your-allocation');
    if (a.status === 'redeemed') throw new EventError('That sponsored place has already been used.', 409, 'already-redeemed');
    if (!isLiveReservation(a, nowMs)) throw new EventError('The reservation has lapsed. Reserve the place again to continue.', 409, 'reservation-expired');
    // The place itself must still be this reservation's (the structural cap: one campaign per place, ever).
    const place = placeSnap?.exists ? placeSnap.data() : null;
    if (!place || place.allocationId !== allocationId || place.status !== 'reserved') throw new EventError('The reservation has lapsed. Reserve the place again to continue.', 409, 'reservation-expired');
    if (chargeSnap.exists) throw new EventError('A billing record already exists for this campaign.', 409, 'charge-exists');

    tx.create(propertyRef, data);
    tx.create(chargeRef, exclusion);
    tx.create(attributionRef, { ...attribution, placeId: a.placeId });
    tx.set(allocationRef, {
      ...a, status: 'redeemed', redeemedAtMs: nowMs, propertyId: propertyRef.id,
      history: historyWith(a.history, { at: nowMs, status: 'redeemed', by: actorUid, propertyId: propertyRef.id }),
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(placeRef, { status: 'redeemed', propertyId: propertyRef.id, expiresAtMs: null, updatedAt: FieldValue.serverTimestamp() });
    tx.update(subRef, {
      status: 'ready', propertyId: propertyRef.id, readyAtMs: nowMs, updatedAtMs: nowMs,
      statusHistory: historyWith(s.statusHistory, { at: nowMs, status: 'ready', by: actorUid, propertyId: propertyRef.id }),
    });
    auditEntry(db, { eventId, action: 'campaign.created', actorUid, actorRole, target: { uid: ownerUid, propertyId: propertyRef.id, allocationId, submissionId }, detail: { country: campaignCountry, published: publish === true } }, tx);
    return 'created';
  }, { maxAttempts: TX_ATTEMPTS });

  if (outcome === 'duplicate') return { propertyId: propertyRef.id, duplicate: true, allocationId };

  // The same side effects the Add Campaign page performs after an agent creates their own campaign (best effort).
  try { await db.collection('draftProperties').doc(propertyRef.id).set({ ...data, override: true }); } catch (e) { console.error('draftProperties write failed', propertyRef.id, e.message); }
  try {
    const owner = await loadUser(db, ownerUid);
    await db.collection('notifications').add({ property: data, createdAt: new Date(), read: false, type: 'newProspect', user: pickNotificationUser(owner, ownerUid) });
  } catch (e) { console.error('notification write failed', propertyRef.id, e.message); }

  return { propertyId: propertyRef.id, duplicate: false, allocationId, country: campaignCountry };
}

/**
 * Move a sponsored campaign to another approved participant (admin, from the event console). One transaction moves the
 * campaign owner AND its event attribution (and its submission); the billing record stays 'excluded' (only its agent
 * snapshot is updated), so the move can never make it billable. The redeemed place stays used (it is the campaign's).
 */
export async function reassignEventCampaign(db, { eventId, propertyId, toUid, actorUid, nowMs = Date.now() }) {
  eventDefinition(eventId);
  const propertyRef = db.collection('properties').doc(propertyId);
  const attributionRef = db.collection(COLL.campaigns).doc(propertyId);
  const chargeRef = db.collection('propertyCharges').doc(propertyId);
  const targetPartRef = db.collection(COLL.participants).doc(participantDocId(eventId, toUid));
  const targetUserRef = db.collection('users').doc(toUid);
  return db.runTransaction(async (tx) => {
    const [prop, att, charge, part, user] = await Promise.all([tx.get(propertyRef), tx.get(attributionRef), tx.get(chargeRef), tx.get(targetPartRef), tx.get(targetUserRef)]);
    if (!att.exists || att.data().eventId !== eventId) throw new EventError('Event campaign not found', 404, 'not-found');
    const subRef = att.data().submissionId ? db.collection(COLL.submissions).doc(att.data().submissionId) : null;
    const sub = subRef ? await tx.get(subRef) : null;
    if (!prop.exists) throw new EventError('The campaign no longer exists.', 409, 'campaign-deleted');
    if (!part.exists || part.data().status !== 'approved') throw new EventError('The new agent must be an approved participant.', 409, 'not-approved');
    if (part.data().country !== att.data().country) throw new EventError('The new agent participates in a different country.', 409, 'country-mismatch');
    const p = prop.data();
    if (p.userId === toUid) return { unchanged: true };
    const seq = (Number(p.ownership?.seq) || 0) + 1;
    const u = user.exists ? user.data() : {};
    tx.update(propertyRef, { userId: toUid, agentId: null, agentName: null, agentAvatar: null, ownership: { userId: toUid, seq, by: actorUid, at: FieldValue.serverTimestamp() } });
    const a = att.data();
    tx.update(attributionRef, {
      agentUid: toUid,
      officeId: part.data().officeId || null,
      officeKey: part.data().officeKey || null,
      declaredOffice: part.data().declaredOffice || null,
      history: historyWith(a.history, { at: nowMs, action: 'reassigned', by: actorUid, fromUid: a.agentUid, toUid }),
    });
    if (sub?.exists) tx.update(subRef, { uid: toUid, updatedAtMs: nowMs, statusHistory: historyWith(sub.data().statusHistory, { at: nowMs, action: 'reassigned', by: actorUid, fromUid: a.agentUid, toUid }) });
    if (charge.exists) {
      // Never touches status/amounts: it stays 'excluded' with its sponsorship block.
      tx.update(chargeRef, { agentUserId: toUid, agentName: `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Unknown agent', agentEmail: u.email || '' });
    }
    auditEntry(db, { eventId, action: 'campaign.reassigned', actorUid, actorRole: 'superAdmin', target: { propertyId, fromUid: a.agentUid, toUid } }, tx);
    return { changed: true, seq };
  });
}
