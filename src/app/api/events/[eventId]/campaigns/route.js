import { eventHandler, json } from '../../../services/events/eventRoute';

export const dynamic = 'force-dynamic';

/**
 * POST — retired. Your Day agents no longer build sponsored campaigns themselves: they submit the listing link and
 * Premarket creates the campaign after review (eventSubmissions.approveSubmission). Ordinary Premarket campaigns are
 * unaffected (they never used this route).
 */
export const POST = eventHandler(async () => json({
  error: 'Your Day campaigns are prepared by Premarket. Submit your property’s listing link from your Your Day workspace instead.',
  reason: 'managed',
}, 410));
