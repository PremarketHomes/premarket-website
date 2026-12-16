import { notFound } from 'next/navigation';
import YourDayWorkspaceClient from './_workspace/YourDayWorkspaceClient';
import { workspaceFixture, fixtureAfterReserve, FIXTURE_STATES, FIXTURE_RESERVE_REASONS } from './_workspace/fixture';

/**
 * Harcourts Your Day 2027: the agent's own workspace (application status, the sponsored place, the sponsored campaign
 * and its results). All real data comes from /api/events/yourday-2027/me and every action is decided by the server;
 * nothing on this page grants anything.
 *
 * `?fixture=<state>` (see FIXTURE_STATES) renders INVENTED synthetic data for design review, without sign-in or any
 * API call; `&reserve=<reason>` makes the Reserve button show that server reason. Fixtures exist only where
 * NEXT_PUBLIC_EVENTS_ENABLED === '1' (staging); everywhere else the whole page is a 404, like the event's API routes.
 */
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Your Day 2027', robots: { index: false, follow: false } };

export default async function YourDayWorkspacePage({ searchParams }) {
  const eventsEnabled = process.env.NEXT_PUBLIC_EVENTS_ENABLED === '1';
  if (!eventsEnabled) notFound();

  const params = (await searchParams) || {};
  const state = typeof params.fixture === 'string' ? params.fixture : null;
  if (state && FIXTURE_STATES.includes(state)) {
    const nowMs = Date.now();
    const reason = FIXTURE_RESERVE_REASONS.includes(params.reserve) ? params.reserve : null;
    return (
      <YourDayWorkspaceClient
        fixture={workspaceFixture(state, { nowMs })}
        fixtureAfterReserve={fixtureAfterReserve(state, { nowMs })}
        fixtureReserveReason={reason}
        initialNowMs={nowMs}
      />
    );
  }
  return <YourDayWorkspaceClient />;
}
