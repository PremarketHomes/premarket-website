'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../context/AuthContext';
import { authFetch } from '../../../utils/authFetch';
import WorkspaceView, { WorkspaceMessage } from './WorkspaceView';
import { ME_URL, RESERVE_URL, WORKSPACE_PATH, reserveOutcome } from './workspace';
import { yourDaySignInUrl, LANDING_PATH, ACTIVATE_PATH } from '../../../yourday/_lib/auth';
import { btn } from '../../../yourday/_components/YourDayChrome';

/** The current time, ticking every 30 s so the reservation countdown (and its expiry) stays current. */
function useNow(initialNowMs) {
  const [now, setNow] = useState(() => (Number.isFinite(initialNowMs) ? initialNowMs : Date.now()));
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const RESERVE_FIXTURE_STATUS = { busy: 503, 'not-approved': 403 };

/**
 * Data container for the agent's Your Day workspace. The server decides everything (eligibility, places, limits);
 * this only asks for the agent's own view and sends the one action, "reserve", then re-reads the view.
 *
 * Fixture mode (staging design review, ?fixture=<state>): `fixture` is a synthetic /me payload built on the server;
 * no sign-in and no network calls. Reserving shows `fixtureAfterReserve`, or `fixtureReserveReason`'s error.
 */
export default function YourDayWorkspaceClient({ fixture = null, fixtureAfterReserve = null, fixtureReserveReason = null, initialNowMs = null }) {
  const router = useRouter();
  const { user, loading: authLoading, signOut } = useAuth();
  const [state, setState] = useState(fixture ? { status: 'ready', data: fixture } : { status: 'loading', data: null });
  const [reserving, setReserving] = useState(false);
  const [notice, setNotice] = useState(null);
  const now = useNow(initialNowMs);
  const seq = useRef(0);
  const signingOut = useRef(false);
  const isFixture = !!fixture;

  /** Read /me. `quiet` keeps what's on screen while re-reading (after a reservation attempt). */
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

  const reserve = useCallback(async () => {
    if (reserving) return;
    setReserving(true);
    setNotice(null);
    try {
      if (isFixture) {
        if (fixtureReserveReason) {
          setNotice(reserveOutcome(RESERVE_FIXTURE_STATUS[fixtureReserveReason] || 409, { reason: fixtureReserveReason }).notice);
        } else if (fixtureAfterReserve) {
          setState({ status: 'ready', data: fixtureAfterReserve });
          setNotice(reserveOutcome(201, { allocation: {} }).notice);
        }
        return;
      }
      let status = 0;
      let body = null;
      try {
        const res = await authFetch(RESERVE_URL, { method: 'POST' });
        status = res.status;
        body = await res.json().catch(() => null);
      } catch { /* offline: status 0 */ }
      setNotice(reserveOutcome(status, body).notice);
      // Whatever happened, show the server's current view (a place may now be held, or the status may have changed).
      await load({ quiet: true });
    } finally {
      setReserving(false);
    }
  }, [reserving, isFixture, fixtureReserveReason, fixtureAfterReserve, load]);

  // Signing out of the Your Day workspace returns to the Your Day landing page (the standard dashboard keeps its own).
  const handleSignOut = isFixture ? undefined : () => { signingOut.current = true; return signOut({ redirectTo: LANDING_PATH }); };

  if (state.status === 'ready' && state.data) {
    return (
      <WorkspaceView
        data={state.data}
        now={now}
        onReserve={reserve}
        reserving={reserving}
        notice={notice}
        onDismissNotice={() => setNotice(null)}
        onSignOut={handleSignOut}
        sharing={!isFixture /* the QR code and link need a real campaign link, which a fixture doesn't have */}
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
