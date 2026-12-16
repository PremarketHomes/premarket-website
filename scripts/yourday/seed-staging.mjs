#!/usr/bin/env node
/**
 * Your Day 2027: SYNTHETIC demonstration data for an ISOLATED STAGING project (or the local emulator). Never production.
 *
 *   node node_modules/jiti/lib/jiti-cli.mjs scripts/yourday/seed-staging.mjs --project <staging id>              dry run
 *   node node_modules/jiti/lib/jiti-cli.mjs scripts/yourday/seed-staging.mjs --project <staging id> --execute    writes
 *   … --remove --execute                                         removes everything this script created
 *   … --logins <file>                                            where to write the demo logins (mode 600)
 *
 * Refuses unless: the project is not the live project, FIREBASE_SERVICE_ACCOUNT is for that same project (or the
 * Firestore emulator is the target and the project id starts with "demo-"), and no other project variable disagrees.
 * Everything goes through the real event services (apply → approve → reserve → create sponsored campaign), so the
 * demonstration data is built by the same code it demonstrates. Buyer-side activity (views, price opinions,
 * registrations) is written directly, tagged demoSet 'yourday-2027-demo'. No emails are sent (event emails default
 * OFF; hosted staging records any email in stagingEmailOutbox). Nothing is read from or copied from production.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { assertStagingTarget, LIVE_PROJECT_ID } = require('../lib/stagingSeed.js');
// The app's modules use extensionless imports (bundler style): load them, and firebase-admin, through jiti so they
// all share one firebase-admin instance.
const { createJiti } = require('jiti');
const jiti = createJiti(import.meta.url);
const load = (p) => jiti.import(p);

const EVENT_ID = 'yourday-2027';
const DEMO_SET = 'yourday-2027-demo';
const MAIL = (tag) => `yd-${tag}@premarket-staging.invalid`;
const DAY = 86400000;

/* ───────────── deterministic synthetic data (same every run, so re-running changes nothing) ───────────── */

function prng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const normal = (r) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
const roundTo = (n, step) => Math.round(n / step) * step;

const FIRST = ['Olivia', 'Jack', 'Charlotte', 'Noah', 'Amelia', 'Oliver', 'Isla', 'William', 'Mia', 'Henry', 'Ava', 'Leo',
  'Grace', 'Lucas', 'Chloe', 'Thomas', 'Ella', 'James', 'Zoe', 'Ethan', 'Ruby', 'Harvey', 'Sophie', 'Archie', 'Lily',
  'Hugo', 'Matilda', 'Max', 'Evie', 'Oscar', 'Harper', 'George', 'Willow', 'Arlo', 'Sienna', 'Theo', 'Georgia', 'Finn',
  'Poppy', 'Liam', 'Frankie', 'Ari', 'Maeve', 'Nikau', 'Aria'];
const STREETS = ['Banksia Avenue', 'Wattle Street', 'Ironbark Road', 'Jacaranda Crescent', 'Bottlebrush Drive',
  'Kauri Street', 'Totara Road', 'Rimu Place', 'Harbour View Terrace', 'Seaview Parade', 'Hillcrest Road', 'Parkside Lane'];
// [suburb, city, state/region, postcode, base price]
const AU_AREAS = [
  ['Paddington', 'Brisbane', 'QLD', '4064', 1450000], ['Ascot', 'Brisbane', 'QLD', '4007', 1900000],
  ['Burleigh Heads', 'Gold Coast', 'QLD', '4220', 1650000], ['Robina', 'Gold Coast', 'QLD', '4226', 1150000],
  ['Buderim', 'Sunshine Coast', 'QLD', '4556', 1050000], ['Toowong', 'Brisbane', 'QLD', '4066', 1250000],
  ['Balmain', 'Sydney', 'NSW', '2041', 2300000], ['Cronulla', 'Sydney', 'NSW', '2230', 2050000],
  ['Castle Hill', 'Sydney', 'NSW', '2154', 1750000], ['Merewether', 'Newcastle', 'NSW', '2291', 1350000],
  ['Northcote', 'Melbourne', 'VIC', '3070', 1400000], ['Brighton', 'Melbourne', 'VIC', '3186', 2600000],
  ['Geelong West', 'Geelong', 'VIC', '3218', 950000], ['Scarborough', 'Perth', 'WA', '6019', 1250000],
  ['Norwood', 'Adelaide', 'SA', '5067', 1150000],
];
const NZ_AREAS = [
  ['Ponsonby', 'Auckland', 'Auckland', '1011', 1850000], ['Remuera', 'Auckland', 'Auckland', '1050', 2400000],
  ['Takapuna', 'Auckland', 'Auckland', '0622', 1750000], ['Howick', 'Auckland', 'Auckland', '2014', 1350000],
  ['Merivale', 'Christchurch', 'Canterbury', '8014', 1150000], ['Sumner', 'Christchurch', 'Canterbury', '8081', 1250000],
  ['Kelburn', 'Wellington', 'Wellington', '6012', 1450000], ['Petone', 'Lower Hutt', 'Wellington', '5012', 950000],
  ['Mount Maunganui', 'Tauranga', 'Bay of Plenty', '3116', 1300000],
];
const PHOTOS = ['hero-exterior-hd.jpg', 'interior-living.jpg', 'daytime-exterior.jpg', 'hero-exterior.jpg'];

/**
 * Agents prepared from a (synthetic) Harcourts roster, through the real roster import: new Premarket accounts with no
 * password until the agent opens their activation link. The links go in the private logins file.
 */
export const ROSTER_NEW = [
  { firstName: 'Ruby', lastName: 'Roster (synthetic)', tag: 'roster-au', officeName: 'Demo Office Brisbane (synthetic)', officeCity: 'Brisbane', country: 'AU', entitlement: '' },
  { firstName: 'Nikau', lastName: 'Roster (synthetic)', tag: 'roster-nz', officeName: 'Demo Office Auckland (synthetic)', officeCity: 'Auckland', country: 'NZ', entitlement: '' },
];

// Privacy examples among the synthetic agents (both counted in every total, never named on the leaderboard):
// one who switched the leaderboard off on their account, and one who joined under the earlier terms without opting in.
export const LEADERBOARD_OFF_UID = 'yd_au_02';
export const EARLIER_TERMS_UID = 'yd_au_04';

/** The cast. `state`: redeemed (campaign created daysAgo), reserved (place held now), applied, declined, none. */
export function buildCast() {
  const r = prng(2027);
  const cast = [];
  const add = (country, i, state, extra = {}) => {
    const areas = country === 'AU' ? AU_AREAS : NZ_AREAS;
    const area = areas[i % areas.length];
    cast.push({
      uid: `yd_${country.toLowerCase()}_${String(i + 1).padStart(2, '0')}`,
      email: MAIL(`${country.toLowerCase()}-${String(i + 1).padStart(2, '0')}`),
      firstName: FIRST[(country === 'AU' ? i : i + 30) % FIRST.length], lastName: 'Sample',
      country, area, state,
      daysAgo: state === 'redeemed' ? 2 + Math.floor(r() * 40) : null,
      mobile: country === 'AU' ? `+614${String(10000000 + Math.floor(r() * 89999999))}` : `+642${String(1000000 + Math.floor(r() * 8999999))}`,
      ...extra,
    });
  };
  for (let i = 0; i < 30; i++) add('AU', i, i < 25 ? 'redeemed' : i < 28 ? 'reserved' : i === 28 ? 'applied' : 'declined');
  for (let i = 0; i < 15; i++) add('NZ', i, i < 12 ? 'redeemed' : i < 14 ? 'reserved' : 'applied');
  return cast;
}

/** Named demonstration logins (each one shows a different part of the journey). */
export const DEMO_LOGINS = [
  { uid: 'yd_demo_admin', tag: 'demo-admin', firstName: 'Premarket', lastName: 'Admin (demo)', role: 'superAdmin', note: 'Premarket event console: /dashboard/admin/events' },
  { uid: 'yd_demo_au', tag: 'demo-au', firstName: 'Sarah', lastName: 'Demo (AU)', role: 'agent', country: 'AU', area: AU_AREAS[2], state: 'reserved', note: 'AU agent, place reserved: create the sponsored campaign live' },
  { uid: 'yd_demo_nz', tag: 'demo-nz', firstName: 'Tama', lastName: 'Demo (NZ)', role: 'agent', country: 'NZ', area: NZ_AREAS[0], state: 'reserved', note: 'NZ agent, place reserved: NZ address, NZD, Pacific/Auckland time' },
  { uid: 'yd_demo_live', tag: 'demo-live', firstName: 'Emma', lastName: 'Demo (results)', role: 'agent', country: 'AU', area: AU_AREAS[0], state: 'redeemed', daysAgo: 12, strong: true, note: 'AU agent with a live sponsored campaign and results' },
  { uid: 'yd_demo_office', tag: 'demo-office', firstName: 'Daniel', lastName: 'Demo (office)', role: 'agent', country: 'AU', area: AU_AREAS[3], state: 'none', officeId: 'stg_office', note: 'Existing office agent, not on the roster: the streamlined registration at /yourday/register (office membership unchanged)' },
  { uid: 'yd_demo_existing', tag: 'demo-existing', firstName: 'Grace', lastName: 'Demo (existing agent)', role: 'agent', country: 'AU', area: AU_AREAS[4], state: 'roster', note: 'Existing Premarket agent on the Harcourts roster: activation link below → sign in with THIS password (never reset) → photo → terms' },
  { uid: 'yd_lead_all', tag: 'lead-all', firstName: 'Leadership', lastName: 'AU + NZ (demo)', role: 'leadership', countries: ['AU', 'NZ'], note: 'Harcourts leadership, both countries: /dashboard/yourday/leadership' },
  { uid: 'yd_lead_au', tag: 'lead-au', firstName: 'Leadership', lastName: 'Australia (demo)', role: 'leadership', countries: ['AU'], note: 'Harcourts leadership, Australia only' },
  { uid: 'yd_lead_nz', tag: 'lead-nz', firstName: 'Leadership', lastName: 'New Zealand (demo)', role: 'leadership', countries: ['NZ'], note: 'Harcourts leadership, New Zealand only' },
];

export function campaignInput(person, n, origin) {
  const [suburb, city, state, postcode, base] = person.area;
  const r = prng(n * 7919 + 13);
  const streetNumber = String(3 + Math.floor(r() * 180));
  const streetName = STREETS[Math.floor(r() * STREETS.length)];
  const price = roundTo(base * (0.8 + r() * 0.5), 10000);
  const nz = person.country === 'NZ';
  const formattedAddress = nz
    ? `${streetNumber} ${streetName}, ${suburb}, ${city} ${postcode}, New Zealand`
    : `${streetNumber} ${streetName}, ${suburb} ${state} ${postcode}, Australia`;
  const bedrooms = 2 + Math.floor(r() * 4);
  return {
    address: nz ? `${suburb}, ${city}, New Zealand` : `${streetNumber} ${streetName}, ${suburb} ${state}`,
    formattedAddress, streetNumber, streetName, suburb, state, postcode,
    ...(nz ? { city, country: 'NZ' } : {}),
    addressSource: 'manual',
    price: String(price), bedrooms, bathrooms: Math.max(1, bedrooms - 1 - Math.floor(r() * 2)), carSpaces: 1 + Math.floor(r() * 2),
    propertyType: 1, listingStatus: 'premarket',
    title: `${bedrooms} bedroom home in ${suburb} (synthetic demonstration)`,
    description: 'Synthetic demonstration campaign for the proposed Harcourts Your Day partnership concept. Not a real property.',
    imageUrls: [0, 1, 2].map((k) => `${origin}/prototype-homepage/${PHOTOS[(n + k) % PHOTOS.length]}`),
  };
}

/** Buyer-side activity for one campaign, ending at `untilMs` (deterministic). Amounts only; never a real person. */
export function activityFor({ propertyId, price, enrolledMs, untilMs, seed, strong = false }) {
  const r = prng(seed);
  const days = Math.max(1, Math.floor((untilMs - enrolledMs) / DAY));
  const views = []; const opinions = []; const registrations = [];
  const bias = -0.03 + normal(r) * 0.07; // this campaign's buyers sit above or below the agent's expected price
  for (let d = 0; d < days; d++) {
    const perDay = Math.max(0, Math.round((strong ? 14 : 7) * Math.exp(-d / 10) + normal(r) * 1.5));
    for (let k = 0; k < perDay; k++) {
      const at = enrolledMs + d * DAY + Math.floor(r() * DAY);
      if (at > untilMs) continue;
      views.push({ at, scannerSuspected: r() < 0.05 });
      if (r() < (strong ? 0.14 : 0.1)) opinions.push({ at: at + 60000, amount: roundTo(price * (1 + bias + normal(r) * 0.05), 5000) });
      if (r() < (strong ? 0.05 : 0.03)) registrations.push({ at: at + 120000 });
    }
  }
  return {
    views: views.map((v, i) => ({ id: `ydv_${propertyId.slice(2, 14)}_${i}`, propertyId, visitorId: `ydvis_${seed}_${i % 997}`, isReturn: false, timestamp: v.at, scannerSuspected: v.scannerSuspected, userAgent: 'synthetic-demo', demoSet: DEMO_SET })),
    opinions: opinions.map((o, i) => ({ id: `ydo_${propertyId.slice(2, 14)}_${i}`, type: 'opinion', propertyId, offerAmount: o.amount, sessionId: `ydses_${seed}_${i}`, fromWeb: true, createdAt: o.at, updatedAt: o.at, demoSet: DEMO_SET })),
    registrations: registrations.map((g, i) => ({ id: `ydr_${propertyId.slice(2, 14)}_${i}`, type: 'opinion', propertyId, serious: true, buyerName: `Synthetic Buyer ${seed % 1000}-${i + 1}`, buyerEmail: `yd-buyer-${seed % 1000}-${i + 1}@premarket-staging.invalid`, buyerPhone: '+61400000000', nextAction: 'register-interest', timeframe: '3-6 months', buyerType: 'owner-occupier', isFirstHomeBuyer: false, isInvestor: false, fromWeb: true, createdAt: g.at, demoSet: DEMO_SET })),
  };
}

/* ───────────────────────────── run ───────────────────────────── */

// Plain batched writes, committed in order. Firestore's BulkWriter is not used: its rate limiter intermittently throws
// "Request time should not be before the last token refill time" and stops the run part-way.
function batchedWriter(db, size = 400) {
  const ops = [];
  return {
    set: (ref, data, opts) => { ops.push((b) => (opts ? b.set(ref, data, opts) : b.set(ref, data))); },
    delete: (ref) => { ops.push((b) => b.delete(ref)); },
    async close() {
      for (let i = 0; i < ops.length; i += size) {
        const b = db.batch();
        ops.slice(i, i + size).forEach((op) => op(b));
        await b.commit();
      }
    },
  };
}

function parseArgs(argv) {
  const out = { project: null, execute: false, remove: false, logins: null, origin: 'https://premarket-yourday-staging.vercel.app' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project') out.project = argv[++i];
    else if (argv[i] === '--execute') out.execute = true;
    else if (argv[i] === '--remove') out.remove = true;
    else if (argv[i] === '--logins') out.logins = argv[++i];
    else if (argv[i] === '--origin') out.origin = argv[++i];
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return out;
}

function assertTarget(args) {
  const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
  if (emulator) {
    if (!/^demo-/.test(args.project || '')) throw new Error('Refusing: with the emulator the project id must start with "demo-"');
    if (!/^(localhost|127\.0\.0\.1)/.test(process.env.FIRESTORE_EMULATOR_HOST)) throw new Error('Refusing: FIRESTORE_EMULATOR_HOST is not local');
    if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Refusing: the Auth emulator is not set (would create real accounts)');
    return { emulator, sa: null };
  }
  let sa = null;
  try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || ''); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT (the STAGING service account JSON) is required'); }
  assertStagingTarget({ projectId: args.project, serviceAccountProjectId: sa.project_id, env: process.env });
  if (sa.project_id === LIVE_PROJECT_ID || /premarket-homes/.test(sa.project_id)) throw new Error('Refusing: live project');
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) throw new Error('Refusing: unset GOOGLE_APPLICATION_CREDENTIALS so only the staging account is used');
  return { emulator, sa };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { emulator, sa } = assertTarget(args);
  const cast = buildCast();
  console.log(`Target: ${args.project}${emulator ? ' (local emulator)' : ' (staging)'}  |  ${args.remove ? 'REMOVE' : 'SEED'}  |  ${args.execute ? 'EXECUTE' : 'DRY RUN'}`);
  console.log(`Agents: ${cast.length} synthetic (${cast.filter((c) => c.country === 'AU').length} AU, ${cast.filter((c) => c.country === 'NZ').length} NZ) + ${DEMO_LOGINS.length} demo logins`);
  if (!args.execute) return console.log('Dry run only. Add --execute to write.');

  // The app's own admin module initialises from FIREBASE_SERVICE_ACCOUNT; initialise it first, explicitly, so the
  // event services below use exactly this project and nothing else.
  const { initializeApp, cert, getApps } = await load('firebase-admin/app');
  const app = getApps()[0] || initializeApp(emulator ? { projectId: args.project } : { credential: cert(sa), projectId: sa.project_id });
  if (app.options.projectId !== args.project) throw new Error(`Refusing: initialised for ${app.options.projectId}`);
  const { getFirestore, Timestamp, FieldValue } = await load('firebase-admin/firestore');
  const { getAuth } = await load('firebase-admin/auth');
  const db = getFirestore(app); const auth = getAuth(app);

  if (args.remove) return removeAll({ db, auth });

  const { applyToEvent, decideParticipant } = await load('../../src/app/api/services/events/eventParticipants.js');
  const { reserveAllocation } = await load('../../src/app/api/services/events/eventLedger.js');
  const { createSponsoredCampaign } = await load('../../src/app/api/services/events/eventCampaignService.js');
  const { updateEventSettings, grantLeadership } = await load('../../src/app/api/services/events/eventAdmin.js');
  const { YOURDAY } = await load('../../src/app/utils/events/yourday.js');
  const { COLL } = await load('../../src/app/api/services/events/eventStore.js');

  const logins = [];
  const ensureUser = async ({ uid, email, firstName, lastName, doc }) => {
    let password = null;
    try { await auth.getUser(uid); } catch (e) {
      if (e?.code !== 'auth/user-not-found') throw e;
      password = crypto.randomBytes(12).toString('base64url');
      await auth.createUser({ uid, email, password, emailVerified: true, displayName: `${firstName} ${lastName}` });
    }
    await db.collection('users').doc(uid).set({ email, firstName, lastName, demoSet: DEMO_SET, ...doc }, { merge: true });
    return password;
  };
  const agentDoc = (p) => ({
    activeCampaigns: 0, availableCampaigns: 9999, buyerMetrics: { budget: 0, cashBuyer: false, investor: false },
    created: Timestamp.now(), phone: p.mobile || '+61400000000', companyName: `Demo Office ${p.area[1]} (synthetic)`,
    // showLeaderboard: true is what every Premarket signup sets; one synthetic agent has it off (see LEADERBOARD_OFF_UID).
    pro: true, agent: true, active: true, roles: ['agent'], showLeaderboard: p.uid !== LEADERBOARD_OFF_UID, tags: ['synthetic'], updatedAt: Timestamp.now(),
    ...(p.officeId ? { officeId: p.officeId } : {}),
  });

  // 1. The event: open, synthetic, price sentiment on, approval required, notifications OFF.
  await updateEventSettings(db, { eventId: EVENT_ID, actorUid: 'yd_demo_admin', patch: { status: 'open', pricingIntelligence: true, sponsorship: { requiresApproval: true, availableNow: YOURDAY.sponsorship.cap } } });
  await db.collection(COLL.events).doc(EVENT_ID).set({ synthetic: true }, { merge: true });

  // 2. Demo logins.
  for (const d of DEMO_LOGINS) {
    const email = MAIL(d.tag);
    const doc = d.role === 'superAdmin' ? { superAdmin: true, roles: ['admin'], agent: false }
      : d.role === 'leadership' ? { roles: ['leadership'], createdVia: `event-leadership:${EVENT_ID}` }
        : agentDoc({ ...d, mobile: d.country === 'NZ' ? '+64211234567' : '+61411222333' });
    const pw = await ensureUser({ uid: d.uid, email, firstName: d.firstName, lastName: d.lastName, doc });
    logins.push(`${email.padEnd(48)} ${pw || '(unchanged: already existed)'}    ${d.note}`);
    // "Leading Your Day Agents" is on for every leadership account (each sees its own countries only).
    if (d.role === 'leadership') await grantLeadership(db, { eventId: EVENT_ID, email, countries: d.countries, namedAgentReporting: true, actorUid: 'yd_demo_admin' });
  }

  // 3. Agents through the real journey. Redeemed campaigns are dated in the past (enrolment time), so the weekly
  //    trend has history; the place / allocation / campaign records are still made by the event services.
  const nowMs = Date.now();
  const people = [...cast, ...DEMO_LOGINS.filter((d) => d.role === 'agent').map((d) => ({ ...d, email: MAIL(d.tag), mobile: d.country === 'NZ' ? '+64211234567' : '+61411222333' }))];
  let n = 0; const created = [];
  for (const p of people) {
    n += 1;
    if (!p.tag) await ensureUser({ uid: p.uid, email: p.email, firstName: p.firstName, lastName: p.lastName, doc: agentDoc(p) });
    if (p.state === 'none' || p.state === 'roster') continue;
    const t0 = p.state === 'redeemed' ? nowMs - p.daysAgo * DAY - 3 * 3600000 : nowMs;
    // Applying accepts the current participation terms, which include leadership reporting (no separate opt-in).
    await applyToEvent(db, { eventId: EVENT_ID, uid: p.uid, nowMs: t0, input: { country: p.country, officeName: `Demo Office ${p.area[1]} (synthetic)`, officeCity: p.area[1], mobile: p.mobile, acceptTerms: true, termsVersion: YOURDAY.termsVersion } });
    // The service stamps appliedAt with the server clock; date it at the recorded (backdated) application time like the
    // rest. Read from the record, so a re-run keeps the first run's date.
    const partRef = db.collection(COLL.participants).doc(`${EVENT_ID}_${p.uid}`);
    const appliedAtMs = (await partRef.get()).data()?.appliedAtMs;
    if (Number.isFinite(appliedAtMs)) await partRef.update({ appliedAt: Timestamp.fromMillis(appliedAtMs) });
    // Synthetic history: this one agent joined under the earlier draft terms and did not opt in to being named.
    if (p.uid === EARLIER_TERMS_UID) await partRef.update({ termsVersion: 'yourday-2027-draft-1', leadershipNameConsent: false });
    if (p.state === 'applied') continue;
    const part = (await db.collection(COLL.participants).doc(`${EVENT_ID}_${p.uid}`).get()).data();
    if (p.state === 'declined') { if (part.status !== 'declined') await decideParticipant(db, { eventId: EVENT_ID, uid: p.uid, action: 'decline', actorUid: 'yd_demo_admin', nowMs: t0, autoReserve: false }); continue; }
    if (part.status !== 'approved') await decideParticipant(db, { eventId: EVENT_ID, uid: p.uid, action: 'approve', actorUid: 'yd_demo_admin', nowMs: t0 + 3600000, autoReserve: false });
    const allocs = (await db.collection(COLL.allocations).where('eventId', '==', EVENT_ID).where('uid', '==', p.uid).get()).docs.map((d) => d.data());
    if (!allocs.some((a) => a.status === 'redeemed' || (a.status === 'reserved' && a.expiresAtMs > (p.state === 'redeemed' ? t0 : nowMs)))) {
      await reserveAllocation(db, { eventId: EVENT_ID, uid: p.uid, actorUid: 'yd_demo_admin', actorRole: 'superAdmin', nowMs: p.state === 'redeemed' ? t0 + 2 * 3600000 : nowMs });
    }
    if (p.state !== 'redeemed') continue;
    const input = campaignInput(p, n, args.origin);
    const res = await createSponsoredCampaign(db, { eventId: EVENT_ID, ownerUid: p.uid, actorUid: p.uid, requestId: `yourday-demo-${p.uid}`.replace(/_/g, '-'), input, acceptTerms: true, nowMs: t0 + 3 * 3600000 });
    created.push({ p, propertyId: res.propertyId, enrolledMs: t0 + 3 * 3600000, price: Number(input.price), seed: n * 104729 });
  }

  // 4. Campaigns go live (as their agents would), tagged; one is hidden by its agent (shown, but not counted).
  const writer = batchedWriter(db);
  let views = 0; let opinions = 0; let registrations = 0;
  created.forEach((c, i) => {
    const hidden = i === 7;
    writer.set(db.collection('properties').doc(c.propertyId), { visibility: !hidden, demoSet: DEMO_SET, createdAt: Timestamp.fromMillis(c.enrolledMs) }, { merge: true });
    const act = activityFor({ propertyId: c.propertyId, price: c.price, enrolledMs: c.enrolledMs, untilMs: nowMs, seed: c.seed, strong: c.p.strong === true });
    // One campaign stays below the price-sentiment threshold (fewer than 3 opinions) to show the rule at work.
    const opinionRows = i === 3 ? act.opinions.slice(0, 2) : act.opinions;
    for (const v of act.views) writer.set(db.collection('propertyViews').doc(v.id), { ...v, timestamp: Timestamp.fromMillis(v.timestamp) });
    for (const o of opinionRows) writer.set(db.collection('offers').doc(o.id), { ...o, createdAt: Timestamp.fromMillis(o.createdAt), updatedAt: Timestamp.fromMillis(o.updatedAt) });
    for (const g of act.registrations) writer.set(db.collection('offers').doc(g.id), { ...g, createdAt: Timestamp.fromMillis(g.createdAt) });
    writer.set(db.collection('properties').doc(c.propertyId), { stats: { views: act.views.length } }, { merge: true });
    views += act.views.length; opinions += opinionRows.length; registrations += act.registrations.length;
  });
  await writer.close();

  // 5. Prepared onboarding: a synthetic Harcourts roster through the real roster import (two new accounts and one
  //    existing Premarket agent). Nothing is reserved until each agent activates. Activation links are shown once by
  //    the import (a re-run issues fresh ones for anyone still waiting) and go only into the private logins file.
  const { importRoster, reissueInvitation } = await load('../../src/app/api/services/events/eventInvitations.js');
  const existingDemo = DEMO_LOGINS.find((d) => d.state === 'roster');
  const rosterRows = [
    ...ROSTER_NEW.map((r, i) => ({ line: i + 2, firstName: r.firstName, lastName: r.lastName, email: MAIL(r.tag), officeName: r.officeName, officeCity: r.officeCity, country: r.country, entitlement: r.entitlement })),
    { line: ROSTER_NEW.length + 2, firstName: existingDemo.firstName, lastName: 'Demo', email: MAIL(existingDemo.tag), officeName: `Demo Office ${existingDemo.area[1]} (synthetic)`, officeCity: existingDemo.area[1], country: existingDemo.country },
  ];
  const roster = await importRoster(db, { eventId: EVENT_ID, rows: rosterRows, actorUid: 'yd_demo_admin', dryRun: false });
  const activation = [];
  for (const r of roster.results) {
    if (!r.uid) { console.warn(`Roster row ${r.line}: ${r.outcome} ${JSON.stringify(r.errors || {})}`); continue; }
    const isExisting = r.email === MAIL(existingDemo.tag);
    // Tag prepared accounts so --remove finds them (their uids are random). The existing agent's account is left as is.
    if (!isExisting) await db.collection('users').doc(r.uid).set({ demoSet: DEMO_SET, tags: ['synthetic', 'new', 'event-roster'] }, { merge: true });
    let url = r.activationUrl || null;
    if (!url && r.status === 'invited') url = (await reissueInvitation(db, { eventId: EVENT_ID, uid: r.uid, actorUid: 'yd_demo_admin' })).url;
    const label = isExisting ? 'existing agent (signs in)' : 'new account (sets a password)';
    activation.push(`${r.email.padEnd(48)} ${url ? `${label}: ${url.replace(/^https:\/\/premarket\.homes/, args.origin)}` : `already ${r.status}`}`);
  }
  await db.collection(COLL.events).doc(EVENT_ID).set({ demoSeededAt: FieldValue.serverTimestamp() }, { merge: true });

  console.log(`Seeded: ${created.length} sponsored campaigns, ${views} views, ${opinions} price opinions, ${registrations} registrations; roster: ${roster.summary.newAccounts} new, ${roster.summary.existingAgents} existing, ${roster.summary.alreadyParticipating} already taking part.`);
  const text = [
    'Your Day 2027 STAGING demo logins (synthetic accounts, staging only; never production). Keep private.',
    `Project: ${args.project}   Created: ${new Date().toISOString()}`,
    'Passwords are shown once, when an account is first created.', '',
    ...logins, '',
    'Activation links (Harcourts roster import; valid 14 days; each link is personal: treat like a password):',
    ...activation, '',
    `Leaderboard privacy examples: ${LEADERBOARD_OFF_UID} (leaderboard switched off on their account) and ${EARLIER_TERMS_UID} (earlier terms, did not opt in) are counted in totals but never named.`, '',
  ].join('\n');
  if (args.logins) { fs.writeFileSync(args.logins, text, { mode: 0o600 }); console.log(`Logins written to ${args.logins}`); } else console.log(text);
}

async function removeAll({ db, auth }) {
  const { COLL } = await load('../../src/app/api/services/events/eventStore.js');
  const { PLACES } = await load('../../src/app/api/services/events/eventLedger.js');
  const refs = [];
  const attributed = (await db.collection(COLL.campaigns).where('eventId', '==', EVENT_ID).get()).docs.map((d) => d.data().propertyId || d.id);
  for (const id of attributed) {
    refs.push(db.collection('properties').doc(id), db.collection('propertyCharges').doc(id), db.collection('draftProperties').doc(id));
  }
  for (const c of ['propertyViews', 'offers', 'users']) (await db.collection(c).where('demoSet', '==', DEMO_SET).get()).docs.forEach((d) => refs.push(d.ref));
  for (const c of [COLL.participants, COLL.allocations, COLL.campaigns, COLL.grants, COLL.audit, PLACES, COLL.counters, COLL.invitations]) {
    (await db.collection(c).where('eventId', '==', EVENT_ID).get()).docs.forEach((d) => refs.push(d.ref));
  }
  // Recovery throttle counters (staging-only, short-lived, keyed by hashes): all of them.
  (await db.collection(COLL.throttle).get()).docs.forEach((d) => refs.push(d.ref));
  // Accounts prepared by the roster import have random uids: found through their demoSet tag.
  const rosterUids = (await db.collection('users').where('demoSet', '==', DEMO_SET).get()).docs.map((d) => d.id);
  refs.push(db.collection(COLL.events).doc(EVENT_ID));
  const writer = batchedWriter(db);
  refs.forEach((r) => writer.delete(r));
  await writer.close();
  const uids = [...new Set([...buildCast().map((c) => c.uid), ...DEMO_LOGINS.map((d) => d.uid), ...rosterUids])];
  const out = await auth.deleteUsers(uids);
  console.log(`Removed ${refs.length} documents and ${out.successCount} demo accounts (${out.failureCount} not found).`);
}

if (process.argv[1] && /seed-staging\.mjs$/.test(process.argv[1])) {
  main().then(() => process.exit(0)).catch((err) => { console.error(err?.stack || err?.message || err); process.exit(1); });
}
