import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, FlaskConical } from 'lucide-react';
import { eventsEnabled } from '../../../api/services/environmentGuard';
import { YOURDAY } from '../../../utils/events/yourday';
import { YOURDAY_ROBOTS, DISABLED_METADATA } from '../../_lib/meta';
import { yourDayAccess } from '../../_lib/access';
import YourDayLeadershipClient from '../../../dashboard/yourday/leadership/YourDayLeadershipClient';
import { leadershipFixture } from '../../../dashboard/yourday/leadership/fixture';

export const dynamic = 'force-dynamic';

// Gated like the page: metadata is computed separately (and sent in client-navigation payloads).
export async function generateMetadata() {
  if (!eventsEnabled()) return DISABLED_METADATA;
  const access = await yourDayAccess();
  if (!access.allowed || !access.presentation) return DISABLED_METADATA;
  return { title: { absolute: `${YOURDAY.name} | Leadership dashboard demonstration` }, robots: YOURDAY_ROBOTS, referrer: 'no-referrer' };
}

/**
 * The leadership dashboard as Harcourts leadership would see it, filled with INVENTED synthetic data (the same fixture
 * the design review uses): no sign-in, no API call, no production data of any kind. Available to anyone while the
 * event is the presentation ('preview'); once the event is public, real leaders use the signed-in dashboard instead.
 */
export default async function YourDayLeadershipDemoPage() {
  if (!eventsEnabled()) notFound();
  const access = await yourDayAccess();
  if (!access.allowed || !access.presentation) notFound();
  const fixtures = {
    ALL: leadershipFixture({ country: 'ALL', grant: 'ALL' }),
    AU: leadershipFixture({ country: 'AU', grant: 'ALL' }),
    NZ: leadershipFixture({ country: 'NZ', grant: 'ALL' }),
  };
  return (
    <>
      <div className="bg-[#c9a227] text-[#1f1600]" role="note" data-testid="yd-demo-bar">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 text-xs font-semibold sm:px-8 sm:text-sm">
          <span className="inline-flex items-center gap-2">
            <FlaskConical className="h-4 w-4" aria-hidden="true" />
            Demonstration: every agent, office and figure on this page is invented. No Harcourts or Premarket customer data is shown.
          </span>
          <Link href={`/${YOURDAY.slug}`} className="inline-flex items-center gap-1.5 underline underline-offset-4 hover:no-underline">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to the overview
          </Link>
        </div>
      </div>
      <YourDayLeadershipClient fixtures={fixtures} fixtureState={null} />
    </>
  );
}
