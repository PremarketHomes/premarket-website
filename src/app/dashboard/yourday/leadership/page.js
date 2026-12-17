import { notFound } from 'next/navigation';
import YourDayLeadershipClient from './YourDayLeadershipClient';
import { leadershipFixture } from './fixture';
import { isIsolatedStaging } from '../../../api/services/environmentGuard';
import { yourDayDashboardsOpen } from '../../../yourday/_lib/access';

/**
 * Harcourts Your Day 2027: leadership intelligence. All real data comes from /api/events/yourday-2027/leadership, which
 * authorises the caller and scopes the countries server-side; nothing on this page grants access. The page exists only
 * where NEXT_PUBLIC_EVENTS_ENABLED === '1' and the event is public; during the private presentation the leadership
 * demonstration (synthetic data) is /yourday/demo/leadership instead.
 *
 * `?fixture=1` renders INVENTED synthetic data for design review, without sign-in or any API call. It exists only on
 * isolated staging, never in production. Optional fixture extras: `&grant=AU|NZ` previews a single-country grant,
 * `&state=denied` the no-access screen.
 */
export const dynamic = 'force-dynamic';

// Neutral (no event name) unless the page can exist: metadata is computed apart from the page's own 404.
export async function generateMetadata() {
  const robots = { index: false, follow: false };
  if (process.env.NEXT_PUBLIC_EVENTS_ENABLED !== '1') return { robots };
  return isIsolatedStaging() || (await yourDayDashboardsOpen()) ? { title: 'Your Day 2027 leadership', robots } : { robots };
}

export default async function YourDayLeadershipPage({ searchParams }) {
  const eventsEnabled = process.env.NEXT_PUBLIC_EVENTS_ENABLED === '1';
  if (!eventsEnabled) notFound();

  const params = (await searchParams) || {};
  if (params.fixture === '1' && isIsolatedStaging()) {
    const grant = params.grant === 'AU' || params.grant === 'NZ' ? params.grant : 'ALL';
    const fixtures = {
      ALL: leadershipFixture({ country: 'ALL', grant }),
      AU: leadershipFixture({ country: 'AU', grant }),
      NZ: leadershipFixture({ country: 'NZ', grant }),
    };
    return <YourDayLeadershipClient fixtures={fixtures} fixtureState={params.state === 'denied' ? 'denied' : null} />;
  }
  if (!(await yourDayDashboardsOpen())) notFound();
  return <YourDayLeadershipClient />;
}
