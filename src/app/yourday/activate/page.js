import { Suspense } from 'react';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { YOURDAY } from '../../utils/events/yourday';
import { yourDayMetadata, requestOrigin, DISABLED_METADATA } from '../_lib/meta';
import ActivationFlow from '../_components/ActivationFlow';
import PresentationNotice from '../_components/PresentationNotice';
import { yourDayAccess } from '../_lib/access';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  if (!eventsEnabled() || !(await yourDayAccess()).allowed) return DISABLED_METADATA;
  // The activation token is in the URL: never send it to another site as a referrer.
  return { ...(await yourDayMetadata({ title: 'Activate', description: `Activate your ${YOURDAY.name} workspace. ${YOURDAY.conceptNotice}`, origin: requestOrigin(await headers()) })), referrer: 'no-referrer' };
}

/** Your Day activation: password (or existing sign-in), profile photo, terms, then the prepared dashboard. */
export default async function YourDayActivatePage() {
  if (!eventsEnabled()) notFound();
  const access = await yourDayAccess();
  if (!access.allowed) notFound();
  if (access.private) return <PresentationNotice kind="activate" />;
  return <Suspense fallback={null}><ActivationFlow /></Suspense>;
}
