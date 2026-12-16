import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { serverTimestamp, deleteField, arrayUnion, increment, writeBatch, Timestamp } from 'firebase/firestore';
import {
  getTestEnv, getAuthedDb, seedDoc, cleanup, teardown,
  assertSucceeds, assertFails, doc, setDoc, updateDoc, deleteDoc, collection, addDoc,
} from './helpers.js';

// Campaign (properties) field protection — docs/security-fix-property-fields.md.
// The owner keeps every flow the web app uses (each payload below copies a real client write); what they lose is the
// ability to move ownership, back-date or re-stamp createdAt (billing), edit view counters, or set server-owned fields.

beforeAll(async () => { await getTestEnv(); });
afterAll(async () => { await teardown(); });
beforeEach(async () => { await cleanup(); });

const OWNER = 'agent1';
const past = Timestamp.fromDate(new Date('2025-01-01T00:00:00Z'));

// Every key in firestore.rules propertyServerOwnedKeys(), with a plausible value.
const SERVER_OWNED = {
  managedByUid: 'bso1', managedCreation: true, createdByUid: 'bso1', createdByRole: 'officeAdmin', termsAcceptedBy: 'bso1',
  testCampaign: true, testCampaignBy: OWNER, testCampaignApprovedBy: OWNER,
  ownership: { userId: OWNER, seq: 99, by: OWNER },
  campaignLinkSeq: 9, campaignLinkResentAtMs: 1,
  chargeId: 'c1', chargeStatus: 'excluded', charged: false, promoCode: 'HPHNOVEMBER', promoRedemptionId: 'r1',
  billingEntityKey: 'agent:x', eventId: 'yourday-2027', sponsored: true, sponsorship: { valueAmount: 0 }, sponsorshipValue: { amount: 0 },
};

// src/app/dashboard/add/page.js — the Add Campaign wizard's own (non-promo) create, field for field.
function wizardCreate(uid = OWNER) {
  return {
    address: '1 Example St, Testville QLD 4000', formattedAddress: '1 Example St, Testville QLD 4000',
    bathrooms: 2, bedrooms: 3, carSpaces: 1, createdAt: serverTimestamp(), description: 'Nice', imageUrls: [],
    heroFocalPoint: { x: 0.5, y: 0.5 },
    imageUploadProgress: { uploaded: 0, total: 3, inProgress: true },
    features: ['pool'], location: { lat: -28, lng: 153 }, offPlan: false, postcode: '',
    unitNumber: null, streetNumber: '1', streetName: 'Example St', suburb: 'Testville', state: 'QLD',
    addressSource: 'google', googlePlaceId: null, locationSource: 'google-place',
    priceHistory: [], price: 900000, toPrice: null, showPriceRange: false, squareFootage: 600, title: 'House',
    active: true, visibility: false, acceptingOffers: true, campaignId: 'FqMZd0mWlNlSBl66s7BN', isEager: null,
    clientName: null, clientEmail: null, clientPhone: null, propertyType: 'house', listingStatus: 'premarket',
    showSuburbOnly: false, wantsPremiumListing: false, agent: true, vendorUploaded: true, agentManaged: true,
    userId: uid, agentId: null, agentName: null, agentAvatar: null,
    stats: { views: 0 }, termsAcceptedAt: serverTimestamp(),
  };
}

// A campaign as it sits in the database after some life: a managed (BSO-created) campaign with views counted.
const EXISTING = {
  userId: OWNER, createdAt: past, title: 'House', visibility: false, active: true, archived: false, price: 900000,
  imageUrls: ['https://cdn.example/a.jpg'], imageUploadProgress: { uploaded: 1, total: 1, inProgress: false },
  stats: { views: 57, uniqueViews: 40, returnViews: 17 }, agentId: 'roster1',
  managedByUid: 'bso1', managedCreation: true, createdByUid: 'bso1', createdByRole: 'bso', termsAcceptedBy: 'bso1',
  ownership: { userId: OWNER, seq: 1, by: 'root' }, campaignLinkSeq: 1,
};
const ref = (db, id = 'prop1') => doc(db, 'properties', id);

describe('properties — create', () => {
  it('the Add Campaign wizard\'s create still works (serverTimestamp createdAt, stats { views: 0 })', async () => {
    await assertSucceeds(addDoc(collection(getAuthedDb(OWNER), 'properties'), wizardCreate()));
  });

  it('a minimal create without stats still works', async () => {
    await assertSucceeds(addDoc(collection(getAuthedDb(OWNER), 'properties'), { userId: OWNER, createdAt: serverTimestamp(), title: 'x' }));
  });

  it('SECURITY: createdAt is required and must be the server time (no back-dating out of billing)', async () => {
    const db = getAuthedDb(OWNER);
    const { createdAt, ...noCreatedAt } = wizardCreate();
    await assertFails(addDoc(collection(db, 'properties'), noCreatedAt));
    await assertFails(addDoc(collection(db, 'properties'), { ...wizardCreate(), createdAt: past }));
    await assertFails(addDoc(collection(db, 'properties'), { ...wizardCreate(), createdAt: new Date(Date.now() - 60_000) }));
    await assertFails(addDoc(collection(db, 'properties'), { ...wizardCreate(), createdAt: Timestamp.fromDate(new Date(Date.now() + 86_400_000)) }));
    await assertFails(addDoc(collection(db, 'properties'), { ...wizardCreate(), createdAt: '2025-01-01' }));
    await assertFails(addDoc(collection(db, 'properties'), { ...wizardCreate(), createdAt: null }));
  });

  it('SECURITY: cannot create a campaign owned by someone else', async () => {
    await assertFails(addDoc(collection(getAuthedDb(OWNER), 'properties'), wizardCreate('agent2')));
  });

  it('SECURITY: cannot start with inflated view counters', async () => {
    const db = getAuthedDb(OWNER);
    await assertFails(addDoc(collection(db, 'properties'), { ...wizardCreate(), stats: { views: 500 } }));
    await assertFails(addDoc(collection(db, 'properties'), { ...wizardCreate(), stats: { views: 0, uniqueViews: 50 } }));
    await assertFails(addDoc(collection(db, 'properties'), { ...wizardCreate(), stats: 'x' }));
  });

  it.each(Object.keys(SERVER_OWNED))('SECURITY: cannot create with server-owned field %s', async (key) => {
    await assertFails(addDoc(collection(getAuthedDb(OWNER), 'properties'), { ...wizardCreate(), [key]: SERVER_OWNED[key] }));
  });
});

describe('properties — every client update the web app makes still works on an existing (managed, viewed) campaign', () => {
  beforeEach(async () => { await seedDoc('properties/prop1', EXISTING); });
  const db = () => getAuthedDb(OWNER);

  it('dashboard: toggle visibility, archive, hide', async () => {
    await assertSucceeds(updateDoc(ref(db()), { visibility: true }));
    await assertSucceeds(updateDoc(ref(db()), { archived: true, visibility: false }));
    await assertSucceeds(updateDoc(ref(db()), { hidden: true }));
  });

  it('property page: mark sold, then restore to active (deleteField of sold fields)', async () => {
    await assertSucceeds(updateDoc(ref(db()), {
      soldPrice: 950000, soldAt: new Date(), archived: true, active: false, visibility: false,
      archivedAt: serverTimestamp(), archivedReason: 'sold', preSoldVisibility: false,
    }));
    await assertSucceeds(updateDoc(ref(db()), {
      archived: false, active: true, visibility: false,
      archivedReason: deleteField(), soldPrice: deleteField(), soldAt: deleteField(), archivedAt: deleteField(), preSoldVisibility: deleteField(),
    }));
    await assertSucceeds(updateDoc(ref(db()), { archived: false }));
  });

  it('sold page: record a sale', async () => {
    await assertSucceeds(updateDoc(ref(db()), {
      soldPrice: 950000, soldAt: new Date('2026-12-01'), soldNotes: null, archived: true, active: false,
      archivedAt: serverTimestamp(), archivedReason: 'sold',
    }));
  });

  it('edit page: save details (incl. vendor contact, listing agent, updatedAt, video, upload progress)', async () => {
    await assertSucceeds(updateDoc(ref(db()), {
      bathrooms: 2, bedrooms: 4, carSpaces: 2, description: 'Updated', imageUrls: ['https://cdn.example/a.jpg'],
      heroFocalPoint: null, features: ['pool'], price: 990000, squareFootage: 650, title: 'Renovated house',
      propertyType: 'house', listingStatus: 'premarket', showSuburbOnly: true,
      clientName: 'Vendor', clientEmail: 'vendor@example.invalid', clientPhone: '0400000000',
      agentId: null, agentName: null, agentAvatar: null, updatedAt: serverTimestamp(), videoUrl: null,
      imageUploadProgress: { uploaded: 0, total: 2, inProgress: true },
    }));
  });

  it('background media upload: arrayUnion photo + dotted progress fields, interrupted flag, video url', async () => {
    await assertSucceeds(updateDoc(ref(db()), {
      imageUrls: arrayUnion('https://cdn.example/b.jpg'), 'imageUploadProgress.uploaded': 1, 'imageUploadProgress.total': 2,
      'imageUploadProgress.inProgress': true, 'imageUploadProgress.interrupted': false,
    }));
    await assertSucceeds(updateDoc(ref(db()), { 'imageUploadProgress.interrupted': true }));
    await assertSucceeds(updateDoc(ref(db()), { videoUrl: 'https://cdn.example/v.mp4' }));
  });

  it('agents page: batch-unassign a deleted roster agent', async () => {
    const d = db();
    const batch = writeBatch(d);
    batch.update(ref(d), { agentId: null });
    await assertSucceeds(batch.commit());
  });

  it('a merge write that repeats userId / createdAt unchanged is fine (unchanged keys are not "affected")', async () => {
    await assertSucceeds(setDoc(ref(db()), { userId: OWNER, createdAt: past, title: 'Same owner' }, { merge: true }));
  });

  it('the owner can still delete their campaign', async () => {
    await assertSucceeds(deleteDoc(ref(db())));
  });
});

describe('properties — blocked updates', () => {
  beforeEach(async () => { await seedDoc('properties/prop1', EXISTING); });
  const db = () => getAuthedDb(OWNER);

  it('SECURITY: cannot transfer ownership or remove userId', async () => {
    await assertFails(updateDoc(ref(db()), { userId: 'agent2' }));
    await assertFails(updateDoc(ref(db()), { userId: deleteField() }));
  });

  it('SECURITY: createdAt is fixed after create (no back-dating, re-stamping or removing)', async () => {
    await assertFails(updateDoc(ref(db()), { createdAt: Timestamp.fromDate(new Date('2020-01-01')) }));
    await assertFails(updateDoc(ref(db()), { createdAt: serverTimestamp() }));
    await assertFails(updateDoc(ref(db()), { createdAt: deleteField() }));
  });

  it('SECURITY: a full overwrite (setDoc without merge) that drops createdAt or stats is refused', async () => {
    const { createdAt, ...noCreatedAt } = EXISTING;
    await assertFails(setDoc(ref(db()), noCreatedAt));
    const { stats, ...noStats } = EXISTING;
    await assertFails(setDoc(ref(db()), noStats));
  });

  it('SECURITY: cannot edit view counters', async () => {
    await assertFails(updateDoc(ref(db()), { 'stats.views': increment(1000) }));
    await assertFails(updateDoc(ref(db()), { 'stats.views': 0 }));
    await assertFails(updateDoc(ref(db()), { stats: { views: 9999 } }));
    await assertFails(updateDoc(ref(db()), { stats: deleteField() }));
  });

  it.each(Object.keys(SERVER_OWNED))('SECURITY: cannot set, change or remove server-owned field %s', async (key) => {
    // On this campaign some of these already exist (change / remove) and some do not (add): all are refused.
    await assertFails(updateDoc(ref(db()), { [key]: 'changed' }));
    if (key in EXISTING) await assertFails(updateDoc(ref(db()), { [key]: deleteField() }));
    else await assertFails(updateDoc(ref(db()), { [key]: SERVER_OWNED[key] }));
  });

  it('SECURITY: hiding a protected change inside an otherwise normal edit is still refused', async () => {
    await assertFails(updateDoc(ref(db()), { title: 'Fine', visibility: true, testCampaign: true }));
    await assertFails(updateDoc(ref(db()), { title: 'Fine', managedByUid: 'otherBso' }));
  });

  it('another account still cannot update at all', async () => {
    await assertFails(updateDoc(ref(getAuthedDb('agent2')), { title: 'Hacked' }));
  });
});
