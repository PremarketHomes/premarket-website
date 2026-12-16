'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { authFetch } from '../../../utils/authFetch';
import { YOURDAY_ID } from '../../../utils/events/yourday';
import { yourDaySignInUrl, LANDING_PATH } from '../../../yourday/_lib/auth';
import LeadershipIntelligenceView, { PageChrome } from './LeadershipIntelligenceView';

const COUNTRY = new Set(['ALL', 'AU', 'NZ']);

export function AccessDenied({ onSignOut }) {
  return (
    <PageChrome onSignOut={onSignOut}>
      <main className="max-w-xl mx-auto px-5 py-20 sm:py-28 text-center" data-testid="yourday-leadership-denied">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#001f49]/5">
          <ShieldCheck className="w-6 h-6 text-[#001f49]" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <h1 className="mt-6 text-2xl sm:text-3xl font-semibold tracking-tight text-[#001f49]">You don&apos;t have access to Your Day leadership reporting</h1>
        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          This report is available to Harcourts leaders who have been invited to it. If you think you should have access, please ask your Premarket contact to send you an invitation.
        </p>
      </main>
    </PageChrome>
  );
}

function Notice({ title, body, action, onSignOut }) {
  return (
    <PageChrome onSignOut={onSignOut}>
      <main className="max-w-xl mx-auto px-5 py-20 sm:py-28 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-[#001f49]">{title}</h1>
        {body && <p className="mt-3 text-sm leading-relaxed text-slate-600">{body}</p>}
        {action}
      </main>
    </PageChrome>
  );
}

/**
 * Data container. The server decides everything (who may see which countries); this only asks for a country and renders
 * what comes back. `fixtures` ({ ALL, AU, NZ } synthetic payloads, built on the server) is for design review on staging
 * (?fixture=1): no sign-in and no network calls.
 */
export default function YourDayLeadershipClient({ fixtures = null, fixtureState = null }) {
  const router = useRouter();
  const { user, loading: authLoading, signOut } = useAuth();
  const fixture = fixtures ? (c) => fixtures[c] || fixtures.ALL : null;
  const [country, setCountry] = useState(fixtures?.ALL?.scope?.selected || 'ALL');
  const [state, setState] = useState({ status: fixture ? 'ready' : 'loading', data: fixture ? fixture('ALL') : null });
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const signingOut = useRef(false);

  const load = useCallback(async (wanted) => {
    const n = ++seq.current;
    if (fixtures) {
      setState({ status: 'ready', data: fixtures[wanted] || fixtures.ALL });
      return;
    }
    setBusy(true);
    try {
      const res = await authFetch(`/api/events/${YOURDAY_ID}/leadership?country=${encodeURIComponent(wanted)}`);
      if (n !== seq.current) return;
      if (res.status === 403) return setState({ status: 'denied', data: null });
      if (res.status === 404) return setState({ status: 'unavailable', data: null });
      if (!res.ok) throw new Error('failed');
      const data = await res.json();
      if (n !== seq.current) return;
      setState({ status: 'ready', data });
      // The server clamps the request to what this account may see; follow its choice.
      if (data?.scope?.selected && data.scope.selected !== wanted) setCountry(data.scope.selected);
    } catch {
      if (n === seq.current) setState((s) => (s.data ? { ...s, status: 'ready', stale: true } : { status: 'error', data: null }));
    } finally {
      if (n === seq.current) setBusy(false);
    }
  }, [fixtures]);

  const uid = user?.uid;
  useEffect(() => {
    if (fixtures) return;
    if (authLoading) return;
    if (!uid) {
      // Signing out goes to the Your Day landing page; otherwise a signed-out visitor goes to the Your Day sign-in.
      if (signingOut.current) return;
      router.replace(yourDaySignInUrl(`${window.location.pathname}${window.location.search}`));
      return;
    }
    load(country);
    // country changes go through onCountryChange, so this only runs on sign-in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, uid, fixtures]);

  const onCountryChange = (c) => {
    if (!COUNTRY.has(c)) return;
    setCountry(c);
    load(c);
  };

  const handleSignOut = fixtures ? undefined : () => { signingOut.current = true; return signOut({ redirectTo: LANDING_PATH }); };

  if (fixtureState === 'denied' || state.status === 'denied') return <AccessDenied onSignOut={handleSignOut} />;
  if (state.status === 'ready' && state.data) {
    return <LeadershipIntelligenceView data={state.data} onCountryChange={onCountryChange} onSignOut={handleSignOut} busy={busy} />;
  }
  if (state.status === 'unavailable') {
    return <Notice title="Your Day leadership reporting isn't available" body="This report is not switched on here." onSignOut={handleSignOut} />;
  }
  if (state.status === 'error') {
    return (
      <Notice
        title="We couldn't load the report"
        body="Please try again in a moment."
        onSignOut={handleSignOut}
        action={<button type="button" onClick={() => load(country)} className="mt-6 px-5 py-2.5 rounded-lg bg-[#001f49] hover:bg-[#002d66] text-white text-sm font-semibold">Retry</button>}
      />
    );
  }
  return (
    <div className="min-h-screen bg-[#f5f7fa] flex items-center justify-center" aria-busy="true">
      <div className="animate-spin rounded-full h-10 w-10 border-b-4 border-[#001f49]" role="status" aria-label="Loading" />
    </div>
  );
}
