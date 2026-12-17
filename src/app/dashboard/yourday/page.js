import { notFound } from 'next/navigation';
import YourDayWorkspaceClient from './_workspace/YourDayWorkspaceClient';
import { workspaceFixture, fixtureStateFor, FIXTURE_SUBMIT_REASONS } from './_workspace/fixture';

/**
 * Harcourts Your Day 2027: the agent's own workspace (submit property links, follow each property, share live
 * campaigns from the agent's own CRM, coaching and support). All real data comes from /api/events/yourday-2027/me
 * and every action is decided by the server; nothing on this page grants anything.
 *
 * `?fixture=1` (the full approved workspace) or `?fixture=<state>` (see FIXTURE_STATES) renders INVENTED synthetic
 * data for design review, without sign-in or any API call; `&submit=<reason>` makes Submit show that server reason.
 * Fixtures exist only where NEXT_PUBLIC_EVENTS_ENABLED === '1' (staging); everywhere else the whole page is a 404, like
 * the event's API routes.
 */
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Your Day 2027', robots: { index: false, follow: false } };

export default async function YourDayWorkspacePage({ searchParams }) {
  const eventsEnabled = process.env.NEXT_PUBLIC_EVENTS_ENABLED === '1';
  if (!eventsEnabled) notFound();

  const params = (await searchParams) || {};
  const state = fixtureStateFor(typeof params.fixture === 'string' ? params.fixture : null);
  if (state) {
    const nowMs = Date.now();
    const reason = FIXTURE_SUBMIT_REASONS.includes(params.submit) ? params.submit : null;
    return <YourDayWorkspaceClient fixture={workspaceFixture(state, { nowMs })} fixtureSubmitReason={reason} initialNowMs={nowMs} />;
  }
  return <YourDayWorkspaceClient />;
}
