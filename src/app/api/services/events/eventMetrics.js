/**
 * Event metrics: ONE set of definitions for the agent workspace, the admin console and the leadership dashboard.
 * Based on the approved weekly HPH report methodology (hphWeeklyFigures.js), applied ONLY to campaigns with trusted
 * server-side event attribution. Existing HPH / office / Leadership Hub figures are not changed by this module.
 *
 *   price opinion   offers type 'opinion', not excluded by Premarket (reportExclusion, incl. kind 'test'), not on hold
 *                   for the event, with a price > 0. Registration-only records are never price opinions.
 *   registration    offers type 'opinion' with serious === true, not excluded, not on hold (the app's "Registered" /
 *                   Serious Buyers figure). Counted per record, as every other screen does.
 *   view            a `propertyViews` row that is NOT flagged scannerSuspected (link scanners and bots are left out).
 *                   NOT the owner-writable `properties.stats.views` counter.
 *   campaign        a campaign with an `eventCampaigns` record for this event, not a test campaign (server-only
 *                   billing record), not removed by its agent (`hidden`), and still existing.
 *
 * Opinion AMOUNTS are read only to build anonymous aggregates (eventLeadership.js); they never leave the server per
 * campaign or per buyer.
 */
import { COLL, toMs } from './eventStore';
import { loadTestCampaignIds } from '../testCampaigns';

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const IN_LIMIT = 30;

export const isPricedOpinion = (o) => {
  const n = Number(o?.offerAmount);
  return o?.type === 'opinion' && o?.reportExclusion?.excluded !== true && Number.isFinite(n) && n > 0;
};
export const isRegistration = (o) => o?.type === 'opinion' && o?.serious === true && o?.reportExclusion?.excluded !== true;

/** Pure: per-campaign figures from raw rows. `holds` = { propertyId: reason } whose opinions don't count. */
export function campaignFigures({ propertyId, offers = [], views = [], holds = {} }) {
  const held = !!holds[propertyId];
  const live = held ? [] : offers;
  const priced = live.filter(isPricedOpinion);
  return {
    views: views.filter((v) => v.scannerSuspected !== true).length,
    priceOpinions: priced.length,
    registrations: live.filter(isRegistration).length,
    opinionAmounts: priced.map((o) => Number(o.offerAmount)), // server-only, for anonymous aggregates
    opinionTimes: priced.map((o) => toMs(o.createdAt)).filter((x) => x != null),
    registrationTimes: live.filter(isRegistration).map((o) => toMs(o.createdAt)).filter((x) => x != null),
    viewTimes: views.filter((v) => v.scannerSuspected !== true).map((v) => toMs(v.timestamp)).filter((x) => x != null),
    held,
  };
}

/** Public-safe subset of campaignFigures (what an agent or admin sees per campaign). */
export const publicFigures = (f) => ({ views: f.views, priceOpinions: f.priceOpinions, registrations: f.registrations });

export function propertyStatus(p) {
  if (!p) return 'deleted';
  if (p.archivedReason === 'sold') return 'sold';
  if (p.archived === true) return 'archived';
  if (p.visibility === true) return 'live';
  return 'hidden';
}

/**
 * Loads everything the event views need, for the event's attributed campaigns only (optionally one agent's).
 * Returns { campaigns: [{ attribution, property, figures }] } — test/hidden/deleted campaigns are kept but flagged, so
 * callers decide (the agent sees their own; analytics count only `counted`).
 */
export async function loadEventCampaigns(db, { eventId, agentUid = null, holds = {} }) {
  let q = db.collection(COLL.campaigns).where('eventId', '==', eventId);
  if (agentUid) q = q.where('agentUid', '==', agentUid);
  const attSnap = await q.get();
  const attributions = attSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (!attributions.length) return { campaigns: [] };
  const ids = attributions.map((a) => a.propertyId || a.id);
  const testIds = await loadTestCampaignIds(db);

  const props = new Map();
  for (const batch of chunk(ids, 100)) {
    const snaps = await db.getAll(...batch.map((id) => db.collection('properties').doc(id)));
    snaps.forEach((s) => { if (s.exists) props.set(s.id, s.data()); });
  }
  const offersBy = new Map(); const viewsBy = new Map();
  await Promise.all(chunk(ids, IN_LIMIT).map(async (batch) => {
    const [oSnap, vSnap] = await Promise.all([
      db.collection('offers').where('propertyId', 'in', batch).select('type', 'propertyId', 'createdAt', 'serious', 'offerAmount', 'reportExclusion').get(),
      db.collection('propertyViews').where('propertyId', 'in', batch).select('propertyId', 'timestamp', 'scannerSuspected').get(),
    ]);
    oSnap.docs.forEach((d) => { const o = d.data(); if (!offersBy.has(o.propertyId)) offersBy.set(o.propertyId, []); offersBy.get(o.propertyId).push(o); });
    vSnap.docs.forEach((d) => { const v = d.data(); if (!viewsBy.has(v.propertyId)) viewsBy.set(v.propertyId, []); viewsBy.get(v.propertyId).push(v); });
  }));

  return {
    campaigns: attributions.map((a) => {
      const id = a.propertyId || a.id;
      const property = props.get(id) || null;
      const isTest = testIds.has(id);
      return {
        attribution: a,
        property,
        status: propertyStatus(property),
        counted: !!property && !isTest && property.hidden !== true && a.status !== 'withdrawn',
        isTest,
        figures: campaignFigures({ propertyId: id, offers: offersBy.get(id) || [], views: viewsBy.get(id) || [], holds }),
      };
    }),
  };
}
