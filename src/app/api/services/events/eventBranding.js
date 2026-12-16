/**
 * Event branding (display only): which campaigns take a central event brand (utils/events/yourdayBranding.js).
 *
 * A campaign takes the Your Day brand only when Premarket's server attributed it to the event: its
 * `eventCampaigns/{propertyId}` record exists for a known event and hasn't been withdrawn. Nothing the browser says, no
 * field on the campaign and no agent, office or team setting can opt a campaign in or out. Read-only: nothing is stored
 * or written, and no agent, office, agency or team branding record is touched.
 *
 * With event features switched off (production until approval) it answers null for everything and reads nothing, so
 * every campaign keeps exactly today's appearance.
 */
import { eventsEnabled } from '../environmentGuard';
import { eventBrandForEventId, brandAppliesTo } from '../../../utils/events/yourdayBranding';

export const MAX_EVENT_BRAND_IDS = 25;
const ATTRIBUTIONS = 'eventCampaigns';

/** Pure: the brand reference ({ key } or null) for one attribution record. */
export function brandForAttribution(attribution) {
  if (!attribution || typeof attribution !== 'object') return null;
  if (attribution.status === 'withdrawn') return null;
  const brand = eventBrandForEventId(attribution.eventId);
  return brand && brandAppliesTo(brand, 'buyerPage') ? { key: brand.key } : null;
}

/** { [propertyId]: { key } | null } for up to MAX_EVENT_BRAND_IDS campaigns. Never throws for one bad id. */
export async function resolveCampaignEventBrands(db, propertyIds, { env = process.env } = {}) {
  const ids = [...new Set((propertyIds || []).filter((id) => typeof id === 'string' && id))].slice(0, MAX_EVENT_BRAND_IDS);
  const out = Object.fromEntries(ids.map((id) => [id, null]));
  if (!ids.length || !eventsEnabled(env)) return out;
  try {
    const snaps = await db.getAll(...ids.map((id) => db.collection(ATTRIBUTIONS).doc(id)));
    snaps.forEach((snap) => {
      if (snap && snap.exists && Object.prototype.hasOwnProperty.call(out, snap.id)) out[snap.id] = brandForAttribution(snap.data());
    });
  } catch (err) {
    console.error('event brand lookup failed (non-fatal):', err?.message || err);
  }
  return out;
}
