/**
 * Sponsored event campaigns: the campaign, its excluded billing record and its event attribution are created in ONE
 * transaction, together with redeeming the agent's reserved place (its place document becomes 'redeemed', for good). There is never a moment
 * where the campaign exists without its exclusion (so no sweep can bill it) or without its attribution (so it can't be
 * missed by event reporting), and a lost response or a double click can't use a second place.
 *
 * The campaign is the ordinary `properties` document, in the same shape the Add Campaign wizard writes for an agent's
 * own campaign (see promoCampaignService.js), so the buyer experience, reports, sharing and every existing dashboard
 * work unchanged. Nothing about the event is stored on the campaign document: the owner's browser can edit that
 * document, so trusted attribution lives only in the server-only `eventCampaigns/{propertyId}`.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import { buildSponsorshipExclusion } from '../billingService';
import { ManagedCampaignError, sanitizePropertyInput, loadUser } from '../managedCampaignService';
import { pickNotificationUser } from '../../../utils/notificationUser';
import { normalizeCountry, campaignCountryFields } from '../../../utils/campaignCountry';
import {
  COLL, EventError, eventDefinition, effectiveConfig, participantDocId, auditEntry,
} from './eventStore';
import { isLiveReservation, TX_ATTEMPTS, reserveAllocation, holdsPlace, PLACES } from './eventLedger';

const MAX_PENDING_PHOTOS = 60;
export const eventPropertyIdFor = ({ eventId, ownerUid, requestId }) =>
  `p_${createHash('sha256').update(`event-campaign:${eventId}:${ownerUid}:${requestId}`).digest('hex').slice(0, 24)}`;

const COUNTRY_CURRENCY = { AU: 'AUD', NZ: 'NZD' };

/**
 * The selling agent `ownerUid` (an approved participant) creates their sponsored campaign. `actorUid` is who pressed the
 * button: the agent themself today (a BSO/office-admin variant can pass its own actor after its access check).
 * Returns { propertyId, duplicate, allocationId }.
 */
export async function createSponsoredCampaign(db, {
  eventId, ownerUid, actorUid = ownerUid, actorRole = 'agent', requestId, allocationId = null, input, acceptTerms,
  agentId = null, pendingPhotos = 0, nowMs = Date.now(),
}) {
  const def = eventDefinition(eventId);
  if (acceptTerms !== true) throw new EventError('The campaign terms must be accepted to continue.', 400, 'terms');
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9-]{16,64}$/.test(requestId)) throw new EventError('Missing request id', 400, 'invalid');

  let fields;
  try { fields = sanitizePropertyInput(input); } catch (e) {
    if (e instanceof ManagedCampaignError) throw new EventError(e.message, e.status || 400, 'invalid-campaign');
    throw e;
  }
  const pending = Number.isInteger(pendingPhotos) && pendingPhotos > 0 ? Math.min(pendingPhotos, MAX_PENDING_PHOTOS) : 0;

  const propertyRef = db.collection('properties').doc(eventPropertyIdFor({ eventId, ownerUid, requestId }));
  if ((await propertyRef.get()).exists) {
    const att = await db.collection(COLL.campaigns).doc(propertyRef.id).get();
    return { propertyId: propertyRef.id, duplicate: true, allocationId: att.data()?.allocationId || null };
  }

  const partRef = db.collection(COLL.participants).doc(participantDocId(eventId, ownerUid));
  const partSnap = await partRef.get();
  const part = partSnap.exists ? partSnap.data() : null;
  if (!part || part.status !== 'approved') throw new EventError('Your Your Day application must be approved first.', 403, 'not-approved');

  // Country: the campaign's address country must match the participant's verified participation country.
  const campaignCountry = normalizeCountry(input?.country); // same rule as every campaign: 'NZ' only when chosen
  if (campaignCountry !== part.country) {
    throw new EventError(`This sponsored place is for a property in ${def.countries[part.country]?.name || part.country}.`, 400, 'country-mismatch');
  }

  // The selling agent's own roster display entry, only if it is theirs (never trusted blindly).
  let roster = null;
  if (typeof agentId === 'string' && agentId) {
    const a = await db.collection('agents').doc(agentId).get();
    if (a.exists && a.data()?.userId === ownerUid) roster = { id: agentId, ...a.data() };
  }

  // Which reservation to use: the one named, or the agent's live one; with none, reserve one now (its own transaction).
  let useAllocationId = allocationId;
  const liveAllocation = async () => {
    const mine = await db.collection(COLL.allocations).where('eventId', '==', eventId).where('uid', '==', ownerUid).get();
    return { live: mine.docs.find((d) => isLiveReservation(d.data(), nowMs)), holding: mine.docs.filter((d) => holdsPlace(d.data(), nowMs)).length };
  };
  if (!useAllocationId) {
    const { live, holding } = await liveAllocation();
    if (live) useAllocationId = live.id;
    else if (holding === 0) {
      try {
        useAllocationId = (await reserveAllocation(db, { eventId, uid: ownerUid, actorUid, actorRole, nowMs })).id;
      } catch (e) {
        // A simultaneous copy of this same request may have just reserved (or used) the place: follow it.
        if (e?.reason !== 'limit-reached') throw e;
        if ((await propertyRef.get()).exists) return { propertyId: propertyRef.id, duplicate: true, allocationId: null };
        const again = await liveAllocation();
        if (!again.live) throw e;
        useAllocationId = again.live.id;
      }
    } else {
      throw new EventError('You have already used your sponsored place for this event.', 409, 'limit-reached');
    }
  }
  const allocationRef = db.collection(COLL.allocations).doc(useAllocationId);

  const data = {
    ...fields,
    createdAt: FieldValue.serverTimestamp(),
    imageUploadProgress: pending ? { uploaded: 0, total: pending, inProgress: true } : { uploaded: fields.imageUrls.length, total: fields.imageUrls.length, inProgress: false },
    offPlan: false, postcode: fields.postcode || '', priceHistory: [], toPrice: null, showPriceRange: false,
    active: true, visibility: false, acceptingOffers: true,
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
    eventId, allocationId: useAllocationId, valueAmount: def.sponsorship.valueAmount, valueCurrency: def.sponsorship.valueCurrency,
    reason: `${def.name}: sponsored campaign (A$${def.sponsorship.valueAmount} value, $0 payable). Not billable.`,
  });

  const attribution = {
    eventId,
    propertyId: propertyRef.id,
    allocationId: useAllocationId,
    agentUid: ownerUid,
    uploadedByUid: actorUid,
    uploadedByRole: actorRole,
    creationPath: 'event-wizard',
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
    history: [{ at: nowMs, action: 'enrolled', by: actorUid, agentUid: ownerUid }],
  };

  const outcome = await db.runTransaction(async (tx) => {
    const eventRef = db.collection(COLL.events).doc(eventId);
    const chargeRef = db.collection('propertyCharges').doc(propertyRef.id);
    const attributionRef = db.collection(COLL.campaigns).doc(propertyRef.id);
    const [propSnap, allocSnap, eventSnap, partNow, chargeSnap] = await Promise.all([
      tx.get(propertyRef), tx.get(allocationRef), tx.get(eventRef), tx.get(partRef), tx.get(chargeRef),
    ]);
    if (propSnap.exists) return 'duplicate';
    const a = allocSnap.exists ? allocSnap.data() : null;
    const placeRef = a?.placeId ? db.collection(PLACES).doc(a.placeId) : null;
    const placeSnap = placeRef ? await tx.get(placeRef) : null;
    const config = effectiveConfig(def, eventSnap.exists ? eventSnap.data() : null);
    if (config.status !== 'open') throw new EventError('Sponsored campaigns are not open right now.', 409, 'event-closed');
    if (!partNow.exists || partNow.data().status !== 'approved') throw new EventError('Your Your Day application must be approved first.', 403, 'not-approved');
    if (!a || a.eventId !== eventId || a.uid !== ownerUid) throw new EventError('That sponsored place isn’t yours.', 403, 'not-your-allocation');
    if (a.status === 'redeemed') throw new EventError('That sponsored place has already been used.', 409, 'already-redeemed');
    if (!isLiveReservation(a, nowMs)) throw new EventError('Your reservation has expired. Reserve your place again to continue.', 409, 'reservation-expired');
    // The place itself must still be this reservation's (the structural cap: one campaign per place, ever).
    const place = placeSnap?.exists ? placeSnap.data() : null;
    if (!place || place.allocationId !== useAllocationId || place.status !== 'reserved') throw new EventError('Your reservation has expired. Reserve your place again to continue.', 409, 'reservation-expired');
    if (chargeSnap.exists) throw new EventError('A billing record already exists for this campaign.', 409, 'charge-exists');

    tx.create(propertyRef, data);
    tx.create(chargeRef, exclusion);
    tx.create(attributionRef, { ...attribution, placeId: a.placeId });
    tx.set(allocationRef, {
      ...a, status: 'redeemed', redeemedAtMs: nowMs, propertyId: propertyRef.id,
      history: [...(a.history || []), { at: nowMs, status: 'redeemed', by: actorUid, propertyId: propertyRef.id }].slice(-20),
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(placeRef, { status: 'redeemed', propertyId: propertyRef.id, expiresAtMs: null, updatedAt: FieldValue.serverTimestamp() });
    auditEntry(db, { eventId, action: 'campaign.created', actorUid, actorRole, target: { uid: ownerUid, propertyId: propertyRef.id, allocationId: useAllocationId }, detail: { country: campaignCountry } }, tx);
    return 'created';
  }, { maxAttempts: TX_ATTEMPTS });

  if (outcome === 'duplicate') return { propertyId: propertyRef.id, duplicate: true, allocationId: useAllocationId };

  // The same side effects the Add Campaign page performs after an agent creates their own campaign (best effort).
  try { await db.collection('draftProperties').doc(propertyRef.id).set({ ...data, override: true }); } catch (e) { console.error('draftProperties write failed', propertyRef.id, e.message); }
  try {
    const owner = await loadUser(db, ownerUid);
    await db.collection('notifications').add({ property: data, createdAt: new Date(), read: false, type: 'newProspect', user: pickNotificationUser(owner, ownerUid) });
  } catch (e) { console.error('notification write failed', propertyRef.id, e.message); }

  return { propertyId: propertyRef.id, duplicate: false, allocationId: useAllocationId, country: campaignCountry };
}

/**
 * Move a sponsored campaign to another approved participant (admin, from the event console). One transaction moves the
 * campaign owner AND its event attribution; the billing record stays 'excluded' (only its agent snapshot is updated),
 * so the move can never make it billable. The redeemed place stays used (it is the campaign's), recorded in history.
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
      history: [...(a.history || []), { at: nowMs, action: 'reassigned', by: actorUid, fromUid: a.agentUid, toUid }].slice(-20),
    });
    if (charge.exists) {
      // Never touches status/amounts: it stays 'excluded' with its sponsorship block.
      tx.update(chargeRef, { agentUserId: toUid, agentName: `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Unknown agent', agentEmail: u.email || '' });
    }
    auditEntry(db, { eventId, action: 'campaign.reassigned', actorUid, actorRole: 'superAdmin', target: { propertyId, fromUid: a.agentUid, toUid } }, tx);
    return { changed: true, seq };
  });
}
