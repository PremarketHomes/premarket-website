import { notFound } from 'next/navigation';
import YourDayLeadershipClient from './YourDayLeadershipClient';
import { leadershipFixture } from './fixture';

/**
 * Harcourts Your Day 2027: leadership intelligence. All real data comes from /api/events/yourday-2027/leadership, which
 * authorises the caller and scopes the countries server-side; nothing on this page grants access.
 *
 * `?fixture=1` renders INVENTED synthetic data for design review, without sign-in or any API call. It exists only where
 * NEXT_PUBLIC_EVENTS_ENABLED === '1' (staging); everywhere else the whole page is a 404, like the event's API routes.
 * Optional fixture extras: `&grant=AU|NZ` previews a single-country grant, `&state=denied` the no-access screen.
 */
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Your Day 2027 leadership', robots: { index: false, follow: false } };

export default async function YourDayLeadershipPage({ searchParams }) {
  const eventsEnabled = process.env.NEXT_PUBLIC_EVENTS_ENABLED === '1';
  if (!eventsEnabled) notFound();

  const params = (await searchParams) || {};
  if (params.fixture === '1') {
    const grant = params.grant === 'AU' || params.grant === 'NZ' ? params.grant : 'ALL';
    const fixtures = {
      ALL: leadershipFixture({ country: 'ALL', grant }),
      AU: leadershipFixture({ country: 'AU', grant }),
      NZ: leadershipFixture({ country: 'NZ', grant }),
    };
    return <YourDayLeadershipClient fixtures={fixtures} fixtureState={params.state === 'denied' ? 'denied' : null} />;
  }
  return <YourDayLeadershipClient />;
}
