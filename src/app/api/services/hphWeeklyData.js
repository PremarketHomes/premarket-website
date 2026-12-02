// HPH weekly report: READ-ONLY snapshot of the data the report needs. Reads only; never writes.
//
// Buyer privacy: offers are read with type / propertyId / createdAt / serious / offerAmount / reportExclusion only.
// No buyer name, email, phone, account, session or device id is ever selected, so none can reach the report.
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
  for (const ids of chunks(properties.map((p) => p.id))) {
    const [oSnap, vSnap] = await Promise.all([
      sel(db.collection('offers').where('propertyId', 'in', ids), ['type', 'propertyId', 'createdAt', 'serious', 'offerAmount', 'reportExclusion']).get(),
      sel(db.collection('propertyViews').where('propertyId', 'in', ids), ['propertyId', 'timestamp', 'scannerSuspected']).get(),
    ]);
    for (const d of oSnap.docs) {
      const o = d.data() || {};
      if (o.type !== 'opinion') continue;
      opinions.push({ propertyId: o.propertyId, createdAt: toIso(o.createdAt), serious: o.serious === true, offerAmount: o.offerAmount ?? null, excluded: o.reportExclusion?.excluded === true });
    }
    for (const d of vSnap.docs) {
      const v = d.data() || {};
      if (v.scannerSuspected) continue;
      const at = toIso(v.timestamp);
      if (at) views.push({ propertyId: v.propertyId, at });
    }
  }

  return {
    snapshotAt, users, staffUids, properties, opinions, views, testCampaignIds,
    pricing: { retailCampaignPrice: oai.retailCampaignPrice ?? null, retailCampaignPayer: oai.retailCampaignPayer ?? null },
  };
}
