import { Suspense } from 'react';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { YOURDAY } from '../../utils/events/yourday';
import { yourDayMetadata, requestOrigin, DISABLED_METADATA } from '../_lib/meta';
import { SignInScreen } from '../_components/YourDayAuth';
import { yourDayAccess } from '../_lib/access';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  if (!eventsEnabled() || !(await yourDayAccess()).allowed) return DISABLED_METADATA;
  return { ...(await yourDayMetadata({ title: 'Sign in', description: `Sign in to ${YOURDAY.name}. ${YOURDAY.conceptNotice}`, origin: requestOrigin(await headers()) })), referrer: 'no-referrer' };
}

/** Your Day branded sign-in: the same Premarket accounts, straight into the Your Day dashboard. */
export default async function YourDaySignInPage() {
  if (!eventsEnabled()) notFound();
  if (!(await yourDayAccess()).allowed) notFound();
  return <Suspense fallback={null}><SignInScreen /></Suspense>;
}
