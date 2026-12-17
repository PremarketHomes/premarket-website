'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../context/AuthContext';
import { authFetch } from '../../../utils/authFetch';
import WorkspaceView, { WorkspaceMessage } from './WorkspaceView';
import {
  ME_URL, SUBMISSIONS_URL, WORKSPACE_PATH, submissionUrl, buildSubmitBody, buildReplyBody, WITHDRAW_BODY, submitOutcome, actionOutcome,
} from './workspace';
import { fixtureSubmit, fixtureAction, FIXTURE_AGENT_NAME } from './fixture';
import { yourDaySignInUrl, LANDING_PATH, ACTIVATE_PATH } from '../../../yourday/_lib/auth';
import { btn } from '../../../yourday/_components/YourDayChrome';

/** The current time, ticking every minute (a webinar can go "Live now" while the page is open). */
function useNow(initialNowMs) {
  const [now, setNow] = useState(() => (Number.isFinite(initialNowMs) ? initialNowMs : Date.now()));
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** POST JSON with the signed-in user's token: { status, body } (status 0 when there was no response). */
async function postJson(url, payload) {
  try {
    const res = await authFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

const agentNameOf = (user, userData) => {
  const full = [userData?.firstName, userData?.lastName].map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean).join(' ');
  return full || (typeof user?.displayName === 'string' ? user.displayName.trim() : '');
};

/**
 * Data container for the agent's Your Day workspace. The server decides everything (eligibility, places, what an
 * agent may see or do); this only asks for the agent's own view and sends the agent's actions (submit a property
 * link, reply to a request for information, withdraw a property), then re-reads the view.
 *
 * Fixture mode (staging design review, ?fixture=1 or ?fixture=<state>): `fixture` is a synthetic /me payload built on
 * the server; no sign-in and no network calls. Actions are simulated (fixture.js); `fixtureSubmitReason` makes Submit
 * answer with that server reason.
 */
export default function YourDayWorkspaceClient({ fixture = null, fixtureSubmitReason = null, initialNowMs = null, timeZone = null }) {
  const router = useRouter();
  const { user, userData, loading: authLoading, signOut } = useAuth();
  const [state, setState] = useState(fixture ? { status: 'ready', data: fixture } : { status: 'loading', data: null });
  const now = useNow(initialNowMs);
  const seq = useRef(0);
  const signingOut = useRef(false);
  const isFixture = !!fixture;
  const fixtureData = isFixture ? state.data : null; // fixture mode: actions are simulated on what's on screen

  /** Read /me. `quiet` keeps what's on screen while re-reading (after an action). */
  const load = useCallback(async ({ quiet = false } = {}) => {
    if (isFixture) return;
    const n = ++seq.current;
    if (!quiet) setState((s) => (s.data ? s : { status: 'loading', data: null }));
    try {
      const res = await authFetch(ME_URL, { cache: 'no-store' });
      if (n !== seq.current) return;
      if (res.status === 404) { setState({ status: 'unavailable', data: null }); return; }
      if (!res.ok) throw new Error(`me ${res.status}`);
      const data = await res.json();
      if (n !== seq.current) return;
      // A roster-prepared agent who hasn't activated yet finishes activation first (photo, terms).
      if (data?.participant?.status === 'invited') { router.replace(ACTIVATE_PATH); return; }
      setState({ status: 'ready', data });
    } catch {
      if (n === seq.current) setState((s) => (s.data ? { ...s, status: 'ready' } : { status: 'error', data: null }));
    }
  }, [isFixture, router]);

  const uid = user?.uid || null;
  useEffect(() => {
    if (isFixture || authLoading) return;
    if (!uid) {
      // Signing out goes to the Your Day landing page (handleSignOut); a signed-out visitor goes to the Your Day sign-in.
      if (signingOut.current) return;
      router.replace(yourDaySignInUrl(WORKSPACE_PATH));
      return;
    }
    load();
    // Runs on sign-in only; re-reads after actions go through load() directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, uid, isFixture]);

  /** Submit a property link. Returns submitOutcome(...) for the form; the list is re-read whatever happened. */
  const submit = useCallback(async ({ url, note }) => {
    if (isFixture) {
      const result = fixtureSubmit(fixtureData, { url, note }, { reason: fixtureSubmitReason, nowMs: Date.now() });
      setState({ status: 'ready', data: result.data });
      return submitOutcome(result.status, result.body);
    }
    const { status, body } = await postJson(SUBMISSIONS_URL, buildSubmitBody({ url, note }));
    const outcome = submitOutcome(status, body);
    if (status !== 0) await load({ quiet: true });
    return outcome;
  }, [isFixture, fixtureData, fixtureSubmitReason, load]);

  /** Reply to Premarket's request for information, or withdraw a property. */
  const act = useCallback(async (id, action, { message } = {}) => {
    const payload = action === 'reply' ? buildReplyBody(message) : WITHDRAW_BODY;
    if (isFixture) {
      const result = fixtureAction(fixtureData, id, payload, { nowMs: Date.now() });
      setState({ status: 'ready', data: result.data });
      return actionOutcome(action, result.status, result.body);
    }
    const { status, body } = await postJson(submissionUrl(id), payload);
    const outcome = actionOutcome(action, status, body);
    if (status !== 0) await load({ quiet: true });
    return outcome;
  }, [isFixture, fixtureData, load]);

  // Signing out of the Your Day workspace returns to the Your Day landing page (the standard dashboard keeps its own).
  const handleSignOut = isFixture ? undefined : () => { signingOut.current = true; return signOut({ redirectTo: LANDING_PATH }); };

  if (state.status === 'ready' && state.data) {
    return (
      <WorkspaceView
        data={state.data}
        now={now}
        onSubmit={submit}
        onAct={act}
        onSignOut={handleSignOut}
        agentName={isFixture ? FIXTURE_AGENT_NAME : agentNameOf(user, userData)}
        timeZone={timeZone}
        sharing={!isFixture /* without links from /me, the QR code needs a real campaign link, which a fixture doesn't have */}
      />
    );
  }
  if (state.status === 'unavailable') {
    return <WorkspaceMessage title="Your Day isn’t available here" body="The Your Day workspace isn’t switched on for this site." onSignOut={handleSignOut} />;
  }
  if (state.status === 'error') {
    return (
      <WorkspaceMessage
        title="We couldn’t load your Your Day workspace"
        body="Your account and campaigns are fine. Please try again in a moment."
        onSignOut={handleSignOut}
        action={<button type="button" onClick={() => load()} className={`${btn.primaryOnLight} mt-6`}>Try again</button>}
      />
    );
  }
  return <WorkspaceMessage busy onSignOut={handleSignOut} />;
}
