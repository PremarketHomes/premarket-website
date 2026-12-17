import { notFound } from 'next/navigation';
import { EVENTS } from '../../../../utils/events/yourday';
import EventConsole from './EventConsole';
import { adminFixture } from '../fixture';
import { isIsolatedStaging } from '../../../../api/services/environmentGuard';

/**
 * Superadmin console for one event. The admin layout enforces sign-in and superAdmin for the shell; every read and write
 * is authorised again by /api/admin/events/{id}. Only exists where NEXT_PUBLIC_EVENTS_ENABLED === '1' (staging).
 * `?fixture=1` renders a synthetic data set for design review (reads from the fixture, writes change nothing).
 * `?tab=` opens a tab directly, `&status=` pre-filters Applications, `&submission=` opens a property submission's review.
 */
export const dynamic = 'force-dynamic';

export default async function EventAdminPage({ params, searchParams }) {
  if (process.env.NEXT_PUBLIC_EVENTS_ENABLED !== '1') notFound();
  const { eventId } = await params;
  if (!EVENTS[eventId]) notFound();
  const q = (await searchParams) || {};
  // Synthetic design-review data only on isolated staging, never in production.
  const fixture = q.fixture === '1' && isIsolatedStaging() ? adminFixture() : null;
  // EventConsole validates both against its own lists.
  return <EventConsole eventId={eventId} fixture={fixture} initialTab={typeof q.tab === 'string' ? q.tab : 'overview'} initialStatus={typeof q.status === 'string' ? q.status : ''} initialSubmission={typeof q.submission === 'string' ? q.submission : ''} />;
}
