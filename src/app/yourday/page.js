import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { eventsEnabled } from '../api/services/environmentGuard';
import { yourDayMetadata, requestOrigin, DISABLED_METADATA } from './_lib/meta';
import YourDayLanding from './_components/YourDayLanding';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  if (!eventsEnabled()) return DISABLED_METADATA;
  return yourDayMetadata({ origin: requestOrigin(await headers()) });
}

export default function YourDayPage() {
  if (!eventsEnabled()) notFound();
  return <YourDayLanding />;
}
