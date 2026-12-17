import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { eventsEnabled } from '../api/services/environmentGuard';
import { yourDayMetadata, requestOrigin, DISABLED_METADATA } from './_lib/meta';
import { yourDayAccess } from './_lib/access';
import YourDayLanding from './_components/YourDayLanding';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  // Metadata is computed apart from the page (and sent in client-navigation payloads): gate it the same way.
  if (!eventsEnabled() || !(await yourDayAccess()).allowed) return DISABLED_METADATA;
  return yourDayMetadata({ origin: requestOrigin(await headers()) });
}

/** The landing page. While the event is private it is the presentation: registration closed, the leadership demo linked. */
export default async function YourDayPage() {
  if (!eventsEnabled()) notFound();
  const access = await yourDayAccess();
  if (!access.allowed) notFound();
  return <YourDayLanding presentation={access.private} />;
}
