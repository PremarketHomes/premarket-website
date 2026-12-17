import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { YOURDAY } from '../../utils/events/yourday';
import { yourDayMetadata, requestOrigin, DISABLED_METADATA } from '../_lib/meta';
import RegisterFlow from '../_components/RegisterFlow';
import PresentationNotice from '../_components/PresentationNotice';
import { yourDayAccess } from '../_lib/access';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  if (!eventsEnabled() || !(await yourDayAccess()).allowed) return DISABLED_METADATA;
  return yourDayMetadata({
    title: 'Register',
    description: `Register for ${YOURDAY.name}. ${YOURDAY.conceptNotice}`,
    origin: requestOrigin(await headers()),
  });
}

export default async function YourDayRegisterPage() {
  if (!eventsEnabled()) notFound();
  const access = await yourDayAccess();
  if (!access.allowed) notFound();
  // Private presentation: no registration form at all (no account can be created before approval).
  if (access.private) return <PresentationNotice kind="register" />;
  return <RegisterFlow />;
}
