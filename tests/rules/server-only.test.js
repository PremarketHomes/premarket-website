import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  getTestEnv, getAuthedDb, getUnauthDb, getSuperAdminDb, seedDoc,
  cleanup, teardown,
  assertFails,
  doc, getDoc, setDoc, deleteDoc,
} from './helpers.js';

beforeAll(async () => { await getTestEnv(); });
afterAll(async () => { await teardown(); });
beforeEach(async () => { await cleanup(); });

const SERVER_ONLY_COLLECTIONS = [
  'marketScores',
  'marketTrends',
  'propertyScores',
  'propertyViews',
  'agentboxContacts',
  'rexContacts',
  'coreProperties',
  'invoiceRuns',
  'invoiceRunItems',
  'propertyCharges',
  'billingAgencyOverrides',
  'billingContacts',
  'docLinks',
  'docSessions',
  'phiVerifications',
  'integrationCredentials',
  'officeImports',
  'officeActivations',
  'officeAgentContacts',
  'officeInvites',
  'teams',
  'teamInvites',
  'teamInviteAttempts',
  'officeJoinRequests',
  'officeMembershipHistory',
  'officeAgents',
  'officeTeamAudit',
  'officeCampaignAudit',
  'officeAdminInfo',
  'leadershipInvites',
  'leadershipAudit',
  'xeroContacts',   // billing entity -> Xero contact id link (written only by the invoice send route)
  'shortLinks',         // premarket.homes/p/{code} -> campaign (read and written only by the server)
  'propertyShortLinks', // campaign -> its short-link code (server only)
  'propLinks',          // premarket.homes/prop{number} -> campaign (read and written only by the server)
  'propertyPropLinks',  // campaign -> its prop number (server only)
  'openHomeSessions',      // Open Home pilot: open-home sessions (server only)
  'openHomeAttendance',    // Open Home pilot: buyer check-ins, identity (server only)
  'openHomeOpinions',      // Open Home pilot: anonymous amounts per session, no identity (server only)
  'openHomeOpinionGuards', // Open Home pilot: duplicate-prevention hashes (server only)
  'openHomeActive',        // Open Home pilot: campaign -> its running open home (server only)
  'adminConfig',           // founder notification settings incl. recipient addresses (super-admin route only)
  'founderNotifications',  // one record per notified campaign (server only)
  'emailLog',              // durable per-email send claims, incl. founder notifications (server only)
];

describe.each(
  SERVER_ONLY_COLLECTIONS.map((col) => ({ name: col, col }))
)('$name (server-only, all access denied)', ({ col }) => {
  // --- read ---
  it('denies authenticated read', async () => {
    await seedDoc(`${col}/doc1`, { data: 'test' });
    const db = getAuthedDb('user1');
    await assertFails(getDoc(doc(db, col, 'doc1')));
  });

  it('denies unauthenticated read', async () => {
    await seedDoc(`${col}/doc1`, { data: 'test' });
    const db = getUnauthDb();
    await assertFails(getDoc(doc(db, col, 'doc1')));
  });

  it('denies superAdmin read', async () => {
    await seedDoc(`${col}/doc1`, { data: 'test' });
    const db = await getSuperAdminDb();
    await assertFails(getDoc(doc(db, col, 'doc1')));
  });

  // --- write ---
  it('denies authenticated write', async () => {
    const db = getAuthedDb('user1');
    await assertFails(setDoc(doc(db, col, 'doc1'), { data: 'test' }));
  });

  it('denies unauthenticated write', async () => {
    const db = getUnauthDb();
    await assertFails(setDoc(doc(db, col, 'doc1'), { data: 'test' }));
  });

  it('denies superAdmin write', async () => {
    const db = await getSuperAdminDb();
    await assertFails(setDoc(doc(db, col, 'doc1'), { data: 'test' }));
  });

  // --- delete ---
  it('denies authenticated delete', async () => {
    await seedDoc(`${col}/doc1`, { data: 'test' });
    const db = getAuthedDb('user1');
    await assertFails(deleteDoc(doc(db, col, 'doc1')));
  });

  it('denies unauthenticated delete', async () => {
    await seedDoc(`${col}/doc1`, { data: 'test' });
    const db = getUnauthDb();
    await assertFails(deleteDoc(doc(db, col, 'doc1')));
  });
});
