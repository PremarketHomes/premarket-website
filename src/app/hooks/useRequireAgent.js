'use client';

import { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '../context/AuthContext';
import { isBuyerOnly, isLeadershipOnly, BUYER_HOME } from '../utils/roles';
import { loginUrlForCurrentPage } from '../utils/loginRedirect';

/**
 * Hook that redirects buyer-only users off agent-only pages.
 * Call at the top of every /dashboard/* route. A logged-out visitor is sent to
 * /login with the current page as `returnTo`, so they come back to it after signing in.
 */
export function useRequireAgent() {
  const { user, userData, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      // Keep the page they were trying to reach (e.g. an emailed deep link) through login.
      router.replace(loginUrlForCurrentPage());
      return;
    }
    if (isBuyerOnly(userData)) {
      router.replace(BUYER_HOME);
      return;
    }
    // Leadership-only accounts have no agent dashboard: keep them within the Leadership Hub (or, where events are
    // switched on, an event's leadership dashboard, which checks its own access).
    const path = pathname || '';
    const eventLeadership = process.env.NEXT_PUBLIC_EVENTS_ENABLED === '1' && path.startsWith('/dashboard/yourday/leadership');
    if (isLeadershipOnly(userData) && !path.startsWith('/dashboard/leadership') && !eventLeadership) {
      router.replace('/dashboard/leadership');
    }
  }, [user, userData, loading, router, pathname]);
}
