import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { YOURDAY } from '../../utils/events/yourday';
import { yourDayMetadata, requestOrigin, DISABLED_METADATA } from '../_lib/meta';
import RegisterFlow from '../_components/RegisterFlow';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  if (!eventsEnabled()) return DISABLED_METADATA;
  return yourDayMetadata({
    title: 'Register',
    description: `Register for ${YOURDAY.name}. ${YOURDAY.conceptNotice}`,
    origin: requestOrigin(await headers()),
  });
}

export default function YourDayRegisterPage() {
  if (!eventsEnabled()) notFound();
  return <RegisterFlow />;
}
