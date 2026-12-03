// HPH weekly report: READ-ONLY snapshot of the data the report needs. Reads only; never writes.
//
// Buyer privacy: offers are read with type / propertyId / createdAt / serious / offerAmount / reportExclusion, plus,
// to count each serious buyer once, a registration's email, phone and account id. Those three never leave this
// function: they only decide which registrations came from the same buyer, who gets an opaque reference for this one
// build ('b1', 'b2', … in no meaningful order, not stable from week to week). Buyer names, session and device ids are
// never selected. The snapshot, the figures and the email hold no buyer identity.
// Views: propertyId / timestamp / scannerSuspected only. Vendor contact fields are never selected.
import { HPH_OFFICE_ID } from './hphWeeklyFigures';

const CHUNK = 30; // Firestore 'in' limit

export function toIso(t) {
  if (t === undefined || t === null || t === '') return null;
  if (typeof t.toDate === 'function') return t.toDate().toISOString();
  if (typeof t._seconds === 'number') return new Date(t._seconds * 1000).toISOString();
  if (typeof t.seconds === 'number') return new Date(t.seconds * 1000).toISOString();
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const chunks = (list) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

/**
 * The ways a registration can name its buyer: account, email, mobile/phone (last 9 digits, so 0400… and +61 400…
 * match). Registrations sharing any one of them are the same buyer. Kept only inside loadHphSnapshot.
 */
export function buyerIdentifiers(o) {
  const ids = [];
  if (typeof o?.userId === 'string' && o.userId.trim()) ids.push(`u:${o.userId.trim()}`);
  const email = String(o?.buyerEmail ?? '').trim().toLowerCase();
  if (email) ids.push(`e:${email}`);
  const phone = String(o?.buyerPhone ?? '').replace(/\D/g, '');
  if (phone.length >= 9) ids.push(`p:${phone.slice(-9)}`);
  return ids;
}

/**
 * Groups registrations by buyer: each entry of `idLists` is one registration's identifiers. Returns one opaque reference
 * per registration ('b1', 'b2', …). A registration with no identifier at all can't be matched, so it counts as its own buyer.
 */
export function buyerRefs(idLists) {
  const parent = new Map();
  const find = (x) => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r);
    for (let y = x; parent.get(y) !== r;) { const next = parent.get(y); parent.set(y, r); y = next; }
    return r;
  };
  const add = (x) => { if (!parent.has(x)) parent.set(x, x); };
  idLists.forEach((ids, i) => {
    const own = `#${i}`;
    add(own);
    for (const id of ids) { add(id); parent.set(find(id), find(own)); }
  });
  const label = new Map();
  return idLists.map((_, i) => {
    const root = find(`#${i}`);
    if (!label.has(root)) label.set(root, `b${label.size + 1}`);
    return label.get(root);
  });
}
const sel = (q, fields) => (typeof q.select === 'function' ? q.select(...fields) : q);
// The listing's photos in order (primary first), https only; the first few are kept as hero fallbacks.
const httpsImages = (urls, max = 3) => (Array.isArray(urls) ? urls.filter((x) => typeof x === 'string' && /^https:\/\/[^\s"'<>]+$/.test(x)).slice(0, max) : []);

export async function loadHphSnapshot(db, { now = new Date(), officeId = HPH_OFFICE_ID } = {}) {
  const snapshotAt = new Date(now).toISOString();
  const [usersSnap, oaiSnap, chargesSnap] = await Promise.all([
    sel(db.collection('users').where('officeId', '==', officeId), ['firstName', 'lastName', 'agent', 'isAgent', 'roles']).get(),
    db.collection('officeAdminInfo').doc(officeId).get(),
    sel(db.collection('propertyCharges').where('officeId', '==', officeId), ['propertyId', 'testCampaign']).get(),
  ]);
  const users = usersSnap.docs.map((d) => {
    const u = d.data() || {};
    return { id: d.id, firstName: u.firstName || '', lastName: u.lastName || '', agent: u.agent === true, isAgent: u.isAgent === true, roles: Array.isArray(u.roles) ? u.roles : [] };
  });
  const oai = oaiSnap.exists ? oaiSnap.data() || {} : {};
  const staffUids = [...(Array.isArray(oai.bsoUids) ? oai.bsoUids : []), ...(Array.isArray(oai.officeAdminUids) ? oai.officeAdminUids : [])];
  const testCampaignIds = chargesSnap.docs.filter((d) => d.data()?.testCampaign === true).map((d) => d.data()?.propertyId || d.id);

  const properties = [];
  for (const ids of chunks(users.map((u) => u.id))) {
    const snap = await sel(db.collection('properties').where('userId', 'in', ids), [
      'userId', 'formattedAddress', 'address', 'price', 'toPrice', 'showPriceRange', 'priceGuide', 'propertyJob.price_estimate',
      'stats.views', 'createdAt', 'hidden', 'testCampaign', 'agentId', 'agentName', 'imageUrls',
    ]).get();
    for (const d of snap.docs) {
      const p = d.data() || {};
      properties.push({
        id: d.id, userId: p.userId, formattedAddress: p.formattedAddress || '', address: p.address || '',
        price: p.price ?? null, toPrice: p.toPrice ?? null, showPriceRange: p.showPriceRange === true, priceGuide: p.priceGuide ?? null,
        priceEstimate: p.propertyJob?.price_estimate || null, statsViews: p.stats?.views ?? null, createdAt: toIso(p.createdAt),
        hidden: p.hidden === true, testCampaign: p.testCampaign === true, agentId: p.agentId || null, agentName: p.agentName || null,
        imageUrl: httpsImages(p.imageUrls)[0] || null,
        imageUrls: httpsImages(p.imageUrls),
      });
    }
  }

  const opinions = [];
  const views = [];
  const registrations = []; // [opinion entry, its buyer identifiers]: local to this function
  for (const ids of chunks(properties.map((p) => p.id))) {
    const [oSnap, vSnap] = await Promise.all([
      sel(db.collection('offers').where('propertyId', 'in', ids), ['type', 'propertyId', 'createdAt', 'serious', 'offerAmount', 'reportExclusion', 'buyerEmail', 'buyerPhone', 'userId']).get(),
      sel(db.collection('propertyViews').where('propertyId', 'in', ids), ['propertyId', 'timestamp', 'scannerSuspected']).get(),
    ]);
    for (const d of oSnap.docs) {
      const o = d.data() || {};
      if (o.type !== 'opinion') continue;
      const entry = { propertyId: o.propertyId, createdAt: toIso(o.createdAt), serious: o.serious === true, offerAmount: o.offerAmount ?? null, excluded: o.reportExclusion?.excluded === true };
      opinions.push(entry);
      if (entry.serious) registrations.push([entry, buyerIdentifiers(o)]);
    }
    for (const d of vSnap.docs) {
      const v = d.data() || {};
      if (v.scannerSuspected) continue;
      const at = toIso(v.timestamp);
      if (at) views.push({ propertyId: v.propertyId, at });
    }
  }
  // Each serious registration gets its buyer's opaque reference; the identifiers themselves are dropped here.
  buyerRefs(registrations.map(([, idList]) => idList)).forEach((ref, i) => { registrations[i][0].buyerRef = ref; });

  return {
    snapshotAt, users, staffUids, properties, opinions, views, testCampaignIds,
    pricing: { retailCampaignPrice: oai.retailCampaignPrice ?? null, retailCampaignPayer: oai.retailCampaignPayer ?? null },
  };
}

/**
 * The snapshot as it stood at `at` (an ISO time): price opinions, registrations and views recorded after it, and
 * campaigns created after it, are dropped, and snapshotAt becomes `at`. Used to rebuild a past edition from its own
 * reporting cutoff, so nothing that happened later can reach it. Records without a time are dropped too (a campaign
 * without a creation time is kept: it can't have been created after the cutoff in any way we can tell).
 */
export function snapshotAsOf(snap, at) {
  const end = Date.parse(at);
  if (!Number.isFinite(end)) throw new Error('snapshotAsOf: invalid cutoff');
  const notAfter = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) && t <= end; };
  return {
    ...snap,
    snapshotAt: new Date(end).toISOString(),
    properties: (snap.properties || []).filter((p) => !p.createdAt || notAfter(p.createdAt)),
    opinions: (snap.opinions || []).filter((o) => notAfter(o.createdAt)),
    views: (snap.views || []).filter((v) => notAfter(v.at)),
  };
}
