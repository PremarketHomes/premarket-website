/**
 * A short in-memory cache of the event's campaign figures, so a leadership dashboard (opened by several people and
 * switched between ALL / AU / NZ) doesn't re-read every opinion and view each time. The cached data is the
 * server-side input, never a response: every request still checks its own grant and builds its own allowlisted
 * payload. Figures are therefore up to SNAPSHOT_TTL_MS old, shown as "generatedAt" on the dashboard.
 */
import { loadEventCampaigns } from './eventMetrics';

export const SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const cache = new Map();

export async function getCachedEventCampaigns(db, { eventId, holds = {}, nowMs = Date.now() }) {
  const key = `${eventId}:${JSON.stringify(holds)}`;
  const hit = cache.get(key);
  if (hit && nowMs - hit.at < SNAPSHOT_TTL_MS) return hit.promise;
  const promise = loadEventCampaigns(db, { eventId, holds });
  cache.set(key, { at: nowMs, promise });
  promise.catch(() => cache.delete(key));
  return promise;
}

export const clearEventSnapshot = () => cache.clear();
