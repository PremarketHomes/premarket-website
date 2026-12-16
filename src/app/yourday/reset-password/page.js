import { Suspense } from 'react';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { YOURDAY } from '../../utils/events/yourday';
import { yourDayMetadata, requestOrigin, DISABLED_METADATA } from '../_lib/meta';
import { ResetPasswordScreen } from '../_components/YourDayAuth';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  if (!eventsEnabled()) return DISABLED_METADATA;
  // The reset code is in the URL: never send it to another site as a referrer.
  return { ...(await yourDayMetadata({ title: 'Choose a new password', description: `${YOURDAY.name}. ${YOURDAY.conceptNotice}`, origin: requestOrigin(await headers()) })), referrer: 'no-referrer' };
}

export default function YourDayResetPasswordPage() {
  if (!eventsEnabled()) notFound();
  return <Suspense fallback={null}><ResetPasswordScreen /></Suspense>;
}
