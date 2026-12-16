/**
 * Shared plumbing for the event API routes: the feature flag (every event route is a 404 unless EVENTS_ENABLED=1),
 * auth, and safe error responses.
 */
import { NextResponse } from 'next/server';
import { verifyAuth, verifyAdmin } from '../../middleware/auth';
import { eventsEnabled } from '../environmentGuard';
import { eventDefinition, errorResponse, EventError } from './eventStore';

export const noStore = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
export const json = (body, status = 200) => NextResponse.json(body, { status, headers: noStore });
const notFound = () => json({ error: 'Not found' }, 404);

/** Wraps a handler: flag → known event → (auth) → handler, mapping EventError to its status. */
export function eventHandler(fn, { auth = 'user' } = {}) {
  return async (request, ctx) => {
    if (!eventsEnabled()) return notFound();
    const { eventId, ...rest } = await ctx.params;
    try { eventDefinition(eventId); } catch { return notFound(); }
    let uid = null;
    if (auth === 'user' || auth === 'admin') {
      const a = auth === 'admin' ? await verifyAdmin(request) : await verifyAuth(request);
      if (!a.authenticated) return json({ error: a.error }, a.status);
      uid = a.uid;
    }
    try {
      return await fn({ request, eventId, params: rest, uid });
    } catch (err) {
      const { body, status } = errorResponse(err);
      return json(body, status);
    }
  };
}

export async function readJson(request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new EventError('Invalid request', 400, 'invalid');
  return body;
}
