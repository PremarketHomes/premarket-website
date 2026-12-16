import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { query, where, limit, serverTimestamp } from 'firebase/firestore';
import {
  getTestEnv, getAuthedDb, getUnauthDb, getSuperAdminDb, seedDoc,
  cleanup, teardown,
  assertSucceeds, assertFails,
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs,
} from './helpers.js';

beforeAll(async () => { await getTestEnv(); });
afterAll(async () => { await teardown(); });
beforeEach(async () => { await cleanup(); });

// A private campaign as it sits in the database: vendor contact fields, a suburb-only street address and internal
// account ids. Placeholder values only.
const PRIVATE_CAMPAIGN = {
  userId: 'agent1', managedByUid: 'bso1', createdByUid: 'bso1', title: 'House', visibility: false, active: true,
  showSuburbOnly: true, formattedAddress: '1 Example St, Testville QLD 4000', address: 'Testville QLD',
  clientName: 'Vendor Placeholder', clientEmail: 'vendor@example.invalid', clientPhone: '0400000000',
};

// Every kind of account that is NOT the listing agent. Office staff (office admin, BSO, team manager) work on campaigns
// through the server, which checks their role; the database itself gives them nothing.
const NON_OWNERS = [
  { who: 'a signed-out visitor', db: () => getUnauthDb() },
  { who: 'an account with no profile', db: () => getAuthedDb('noProfile') },
  { who: 'an ordinary buyer account', db: async () => { await seedDoc('users/buyer1', { roles: ['buyer'], isBuyer: true }); return getAuthedDb('buyer1'); } },
  { who: 'another agent', db: async () => { await seedDoc('users/agent2', { roles: ['agent'] }); return getAuthedDb('agent2'); } },
  { who: 'the managing BSO', db: async () => { await seedDoc('users/bso1', { roles: ['agent'], officeId: 'office1' }); return getAuthedDb('bso1'); } },
  { who: 'an office admin', db: async () => { await seedDoc('users/oa1', { roles: ['agent'], officeId: 'office1', isOfficeAdmin: true }); return getAuthedDb('oa1'); } },
  { who: 'a team manager', db: async () => { await seedDoc('users/tm1', { roles: ['agent'], teamId: 'team1' }); return getAuthedDb('tm1'); } },
];

describe('properties collection', () => {
  // --- read: the listing agent and superAdmins only ---
  describe.each(NON_OWNERS)('$who', ({ db }) => {
    beforeEach(async () => { await seedDoc('properties/prop1', PRIVATE_CAMPAIGN); });

    it('cannot read a campaign document by id', async () => {
      await assertFails(getDoc(doc(await db(), 'properties', 'prop1')));
    });

    it('cannot list campaigns (no enumeration, private or public)', async () => {
      const d = await db();
      await assertFails(getDocs(collection(d, 'properties')));
      await assertFails(getDocs(query(collection(d, 'properties'), where('active', '==', true))));
      await assertFails(getDocs(query(collection(d, 'properties'), where('visibility', '==', true))));
      await assertFails(getDocs(query(collection(d, 'properties'), where('userId', '==', 'agent1'))));
    });
  });

  it('a public campaign is not readable either (buyers use its link: the server-side allowlisted view)', async () => {
    await seedDoc('properties/pub1', { ...PRIVATE_CAMPAIGN, visibility: true });
    await assertFails(getDoc(doc(getUnauthDb(), 'properties', 'pub1')));
  });

  it('the listing agent reads their own campaign', async () => {
    await seedDoc('properties/prop1', PRIVATE_CAMPAIGN);
    await assertSucceeds(getDoc(doc(getAuthedDb('agent1'), 'properties', 'prop1')));
  });

  it('the listing agent lists their own campaigns only with a userId filter', async () => {
    await seedDoc('properties/prop1', PRIVATE_CAMPAIGN);
    await seedDoc('properties/prop2', { ...PRIVATE_CAMPAIGN, userId: 'agent2' });
    const d = getAuthedDb('agent1');
    await assertSucceeds(getDocs(query(collection(d, 'properties'), where('userId', '==', 'agent1'))));
    await assertSucceeds(getDocs(query(collection(d, 'properties'), where('userId', '==', 'agent1'), where('agentId', '==', 'a1'))));
    await assertSucceeds(getDocs(query(collection(d, 'properties'), where('userId', '==', 'agent1'), limit(1))));
    await assertFails(getDocs(collection(d, 'properties')));
    await assertFails(getDocs(query(collection(d, 'properties'), where('agentId', '==', 'a1'))));
  });

  it('a non-existent campaign is refused like a private one (no existence oracle)', async () => {
    await assertFails(getDoc(doc(getAuthedDb('agent2'), 'properties', 'missing')));
  });

  it('a superAdmin reads and lists every campaign', async () => {
    await seedDoc('properties/prop1', PRIVATE_CAMPAIGN);
    const d = await getSuperAdminDb();
    await assertSucceeds(getDoc(doc(d, 'properties', 'prop1')));
    await assertSucceeds(getDocs(collection(d, 'properties')));
  });

  // --- create ---
  it('allows authenticated create with matching userId', async () => {
    const db = getAuthedDb('user1');
    await assertSucceeds(setDoc(doc(db, 'properties', 'prop1'), { userId: 'user1', createdAt: serverTimestamp(), title: 'House' }));
  });

  it('denies create with mismatched userId', async () => {
    const db = getAuthedDb('user1');
    await assertFails(setDoc(doc(db, 'properties', 'prop1'), { userId: 'user2', createdAt: serverTimestamp(), title: 'House' }));
  });

  it('denies create without userId field', async () => {
    const db = getAuthedDb('user1');
    await assertFails(setDoc(doc(db, 'properties', 'prop1'), { createdAt: serverTimestamp(), title: 'House' }));
  });

  it('denies unauthenticated create', async () => {
    const db = getUnauthDb();
    await assertFails(setDoc(doc(db, 'properties', 'prop1'), { userId: 'user1', createdAt: serverTimestamp(), title: 'House' }));
  });

  // --- update ---
  it('allows owner to update own property', async () => {
    const db = getAuthedDb('user1');
    await setDoc(doc(db, 'properties', 'prop1'), { userId: 'user1', createdAt: serverTimestamp(), title: 'House' });
    await assertSucceeds(updateDoc(doc(db, 'properties', 'prop1'), { title: 'Updated House' }));
  });

  it('denies non-owner update', async () => {
    const ownerDb = getAuthedDb('user1');
    await setDoc(doc(ownerDb, 'properties', 'prop1'), { userId: 'user1', createdAt: serverTimestamp(), title: 'House' });
    const db = getAuthedDb('user2');
    await assertFails(updateDoc(doc(db, 'properties', 'prop1'), { title: 'Hacked' }));
  });

  it('denies unauthenticated update', async () => {
    const ownerDb = getAuthedDb('user1');
    await setDoc(doc(ownerDb, 'properties', 'prop1'), { userId: 'user1', createdAt: serverTimestamp(), title: 'House' });
    const db = getUnauthDb();
    await assertFails(updateDoc(doc(db, 'properties', 'prop1'), { title: 'Hacked' }));
  });

  // --- delete ---
  it('allows owner to delete own property', async () => {
    const db = getAuthedDb('user1');
    await setDoc(doc(db, 'properties', 'prop1'), { userId: 'user1', createdAt: serverTimestamp(), title: 'House' });
    await assertSucceeds(deleteDoc(doc(db, 'properties', 'prop1')));
  });

  it('denies non-owner delete', async () => {
    const ownerDb = getAuthedDb('user1');
    await setDoc(doc(ownerDb, 'properties', 'prop1'), { userId: 'user1', createdAt: serverTimestamp(), title: 'House' });
    const db = getAuthedDb('user2');
    await assertFails(deleteDoc(doc(db, 'properties', 'prop1')));
  });

  it('denies unauthenticated delete', async () => {
    const ownerDb = getAuthedDb('user1');
    await setDoc(doc(ownerDb, 'properties', 'prop1'), { userId: 'user1', createdAt: serverTimestamp(), title: 'House' });
    const db = getUnauthDb();
    await assertFails(deleteDoc(doc(db, 'properties', 'prop1')));
  });
});
