import { useEffect, useState } from 'react';
import { knownEventBrand } from './events/yourdayBranding';

const CHUNK = 25; // = MAX_EVENT_BRAND_IDS / the public id-list cap
const cache = new Map(); // propertyId -> Promise<brand|null>, per page load

/** Event features are a deployment switch: where they are off (production until approval) nothing is ever fetched. */
export const eventBrandingEnabled = () => process.env.NEXT_PUBLIC_EVENTS_ENABLED === '1';

async function load(ids) {
  try {
    const res = await fetch(`/api/public/campaign-event-brand?ids=${encodeURIComponent(ids.join(','))}`);
    if (!res.ok) return {};
    return (await res.json()).brands || {};
  } catch {
    return {};
  }
}

/**
 * { [propertyId]: brand | null }: each campaign's central event brand (utils/events/yourdayBranding.js), decided by the
 * server from the event's own attribution record. Display only and never throws: any failure is "no brand", so the
 * page keeps its normal appearance. Only brands known to this build are returned (looked up by key here).
 */
export async function fetchCampaignEventBrands(propertyIds) {
  const ids = [...new Set((propertyIds || []).filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{6,128}$/.test(id)))];
  if (!eventBrandingEnabled()) return Object.fromEntries(ids.map((id) => [id, null]));
  const missing = ids.filter((id) => !cache.has(id));
  for (let i = 0; i < missing.length; i += CHUNK) {
    const chunk = missing.slice(i, i + CHUNK);
    const request = load(chunk);
    chunk.forEach((id) => cache.set(id, request.then((brands) => knownEventBrand(brands[id]))));
  }
  const entries = await Promise.all(ids.map(async (id) => [id, await cache.get(id)]));
  return Object.fromEntries(entries);
}

/**
 * One campaign's event brand for a React page: undefined while unknown, null for no brand, else the brand. Cleared
 * when the campaign changes, so one campaign's brand never carries over to another.
 */
export function useCampaignEventBrand(propertyId) {
  const [state, setState] = useState({ id: null, brand: undefined });
  useEffect(() => {
    if (!propertyId) return undefined;
    let cancelled = false;
    fetchCampaignEventBrands([propertyId]).then((brands) => {
      if (!cancelled) setState({ id: propertyId, brand: brands[propertyId] || null });
    });
    return () => { cancelled = true; };
  }, [propertyId]);
  return state.id === propertyId ? state.brand : undefined;
}
