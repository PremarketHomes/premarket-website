import { notFound } from 'next/navigation';
import YourDayWorkspaceClient from './_workspace/YourDayWorkspaceClient';
import { workspaceFixture, fixtureStateFor, FIXTURE_SUBMIT_REASONS } from './_workspace/fixture';
import { isIsolatedStaging } from '../../api/services/environmentGuard';
import { yourDayDashboardsOpen } from '../../yourday/_lib/access';

/**
 * Harcourts Your Day 2027: the agent's own workspace (submit property links, follow each property, share live
 * campaigns from the agent's own CRM, coaching and support). All real data comes from /api/events/yourday-2027/me
 * and every action is decided by the server; nothing on this page grants anything.
 *
 * The page exists only where NEXT_PUBLIC_EVENTS_ENABLED === '1' AND the event is public ('open', 'paused', 'closed'):
 * during the private presentation phase it is a 404 for everyone, like /me.
 *
 * `?fixture=1` (the full approved workspace) or `?fixture=<state>` (see FIXTURE_STATES) renders INVENTED synthetic
 * data for design review, without sign-in or any API call; `&submit=<reason>` makes Submit show that server reason.
 * Fixtures exist only on isolated staging (PREMARKET_STAGING=1 with its own Firebase project), never in production.
 */
export const dynamic = 'force-dynamic';

// Neutral (no event name) unless the page can exist: metadata is computed apart from the page's own 404.
export async function generateMetadata() {
  const robots = { index: false, follow: false };
  if (process.env.NEXT_PUBLIC_EVENTS_ENABLED !== '1') return { robots };
  return isIsolatedStaging() || (await yourDayDashboardsOpen()) ? { title: 'Your Day 2027', robots } : { robots };
}

export default async function YourDayWorkspacePage({ searchParams }) {
  const eventsEnabled = process.env.NEXT_PUBLIC_EVENTS_ENABLED === '1';
  if (!eventsEnabled) notFound();

  const params = (await searchParams) || {};
  const state = isIsolatedStaging() ? fixtureStateFor(typeof params.fixture === 'string' ? params.fixture : null) : null;
  if (state) {
    const nowMs = Date.now();
    const reason = FIXTURE_SUBMIT_REASONS.includes(params.submit) ? params.submit : null;
    return <YourDayWorkspaceClient fixture={workspaceFixture(state, { nowMs })} fixtureSubmitReason={reason} initialNowMs={nowMs} />;
  }
  if (!(await yourDayDashboardsOpen())) notFound();
  return <YourDayWorkspaceClient />;
}
