import { eventHandler, json } from '../../../services/events/eventRoute';

export const dynamic = 'force-dynamic';

/**
 * POST — retired. Your Day is fully managed: sponsored places belong to property submissions and are held by Premarket
 * when it confirms a property eligible (POST /api/events/{id}/submissions to submit one).
 */
export const POST = eventHandler(async () => json({
  error: 'Your Day campaigns are prepared by Premarket. Submit your property’s listing link from your Your Day workspace instead.',
  reason: 'managed',
}, 410));
