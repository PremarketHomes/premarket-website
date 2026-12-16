import { notFound } from 'next/navigation';
import EventsList from './EventsList';
import { adminFixture } from './fixture';

/**
 * Superadmin list of events. The admin layout enforces sign-in and superAdmin for the shell; all data is authorised by
 * /api/admin/events/{id}. Only exists where NEXT_PUBLIC_EVENTS_ENABLED === '1' (staging). `?fixture=1`: synthetic data.
 */
export const dynamic = 'force-dynamic';

export default async function EventsAdminPage({ searchParams }) {
  if (process.env.NEXT_PUBLIC_EVENTS_ENABLED !== '1') notFound();
  const q = (await searchParams) || {};
  return <EventsList fixture={q.fixture === '1' ? adminFixture() : null} />;
}
