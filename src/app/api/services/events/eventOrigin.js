/**
 * The site address used in Your Day links (activation, password recovery, notification buttons). Pure: reads only the
 * environment, never the request's Host header (so a forged Host can't redirect a link).
 *
 *   - Production (and anything not isolated staging): https://premarket.homes.
 *   - Isolated staging on Vercel: the project's own production alias (VERCEL_PROJECT_PRODUCTION_URL, a *.vercel.app
 *     host), so links in the staging outbox open staging, never the live site.
 *   - Isolated staging on a developer machine: YOURDAY_PUBLIC_ORIGIN, only if it is localhost.
 */
import { isIsolatedStaging } from '../environmentGuard';

export const PRODUCTION_ORIGIN = 'https://premarket.homes';

export function publicOrigin(env = process.env) {
  if (isIsolatedStaging(env)) {
    const host = String(env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/i.test(host)) return `https://${host}`;
    const local = String(env.YOURDAY_PUBLIC_ORIGIN || '').trim();
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(local)) return local;
  }
  return PRODUCTION_ORIGIN;
}
