/**
 * Defence in depth: a sponsored event campaign can never be billed.
 *
 * The primary guarantee is structural: a sponsored campaign's billing record is created 'excluded' in the SAME
 * transaction as the campaign (eventCampaignService.js), and every billing path skips a campaign that already has a
 * record. These guards make sure that, even if a sponsored charge were ever 'pending' or 'queued' by mistake, no
 * invoice run, agency invoice or Xero submission would include it. Each check uses BOTH the charge's own sponsorship
 * block and the independent server-only attribution record (eventCampaigns), so one corrupted record isn't enough.
 */
import { COLL } from './eventStore';

export class SponsoredChargeError extends Error {
  constructor(propertyIds) {
    super(`Refused: ${propertyIds.length} sponsored or New Zealand campaign(s) can never be invoiced (${propertyIds.slice(0, 5).join(', ')}).`);
    this.name = 'SponsoredChargeError';
    this.propertyIds = propertyIds;
  }
}

/**
 * From the charge record alone (no I/O). Also true for a New Zealand campaign's record (countryHold): New Zealand
 * campaigns are never invoiced either (no NZD invoicing), so every guard below treats them the same way.
 */
export const isSponsoredCharge = (charge) => !!charge && (
  (charge.sponsorship && typeof charge.sponsorship === 'object')
  || charge.adjustment?.by === 'sponsorship'
  || (charge.countryHold && typeof charge.countryHold === 'object')
  || charge.adjustment?.by === 'country'
);

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** Reads one document per id (in parallel batches). A read error propagates: the billing action stops (fails closed). */
async function readEach(db, collection, ids, test) {
  const out = new Set();
  for (const batch of chunk(ids, 50)) {
    const snaps = await Promise.all(batch.map((id) => db.collection(collection).doc(id).get()));
    snaps.forEach((s, i) => { if (s.exists && test(s.data())) out.add(batch[i]); });
  }
  return out;
}

/**
 * The subset of `propertyIds` that must never be invoiced, from the server-only event attribution record
 * (eventCampaigns). Deliberately NOT from anything on the campaign document: its owner can write those fields (e.g.
 * `country`), and a field an agent can set must never take a campaign out of billing. A New Zealand hold is recognised
 * from the charge's own server-written `countryHold` (isSponsoredCharge).
 */
export async function sponsoredPropertyIds(db, propertyIds) {
  const ids = [...new Set((propertyIds || []).filter((x) => typeof x === 'string' && x))];
  return readEach(db, COLL.campaigns, ids, (d) => d?.sponsored === true);
}

/** Removes every sponsored charge (by its own record or by attribution). Returns { billable, refused }. */
export async function filterOutSponsored(db, charges) {
  const byRecord = charges.filter((c) => isSponsoredCharge(c));
  const rest = charges.filter((c) => !isSponsoredCharge(c));
  const attributed = await sponsoredPropertyIds(db, rest.map((c) => c.propertyId || c.id));
  const billable = rest.filter((c) => !attributed.has(c.propertyId || c.id));
  const refused = [...byRecord, ...rest.filter((c) => attributed.has(c.propertyId || c.id))];
  if (refused.length) console.error(`Billing guard: refused ${refused.length} sponsored charge(s):`, refused.map((c) => c.propertyId || c.id));
  return { billable, refused };
}

/** Throws SponsoredChargeError if any property is sponsored (checked against attribution and the charges). */
export async function assertNoSponsoredProperties(db, propertyIds) {
  const ids = [...new Set((propertyIds || []).filter(Boolean))];
  if (!ids.length) return;
  const [attributed, byCharge] = await Promise.all([
    sponsoredPropertyIds(db, ids),
    readEach(db, 'propertyCharges', ids, (d) => isSponsoredCharge(d)),
  ]);
  const bad = new Set([...attributed, ...byCharge]);
  if (bad.size) throw new SponsoredChargeError([...bad]);
}

/** True when this one property is a sponsored event campaign (attribution record). */
export async function isSponsoredProperty(db, propertyId) {
  if (!propertyId) return false;
  const snap = await db.collection(COLL.campaigns).doc(propertyId).get();
  return snap.exists && snap.data()?.sponsored === true;
}
