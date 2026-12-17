import { Suspense } from 'react';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { YOURDAY } from '../../utils/events/yourday';
import { yourDayMetadata, requestOrigin, DISABLED_METADATA } from '../_lib/meta';
import { ForgotPasswordScreen } from '../_components/YourDayAuth';
import { yourDayAccess } from '../_lib/access';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  if (!eventsEnabled() || !(await yourDayAccess()).allowed) return DISABLED_METADATA;
  return yourDayMetadata({ title: 'Forgotten password', description: `${YOURDAY.name}: reset your password. ${YOURDAY.conceptNotice}`, origin: requestOrigin(await headers()) });
}

/** Your Day branded password recovery (the same Premarket account; Firebase's own reset codes). */
export default async function YourDayForgotPasswordPage() {
  if (!eventsEnabled()) notFound();
  if (!(await yourDayAccess()).allowed) notFound();
  return <Suspense fallback={null}><ForgotPasswordScreen /></Suspense>;
}
