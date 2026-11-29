'use client';

import { useEffect, useState } from 'react';
import { authFetch } from '../utils/authFetch';

/**
 * Whether the campaign page should show its promo code field: true only when the server reports that an active
 * promotion is available to the campaign's SELLING AGENT (GET /api/promo/availability). The page never learns any code.
 *
 *   userUid    the signed-in user
 *   ownerUid   the selected selling agent ('' = the signed-in user themself)
 *   needsOwner true when the creator must pick an agent first (a BSO), so nothing is shown until they do
 *   ready      false until the page knows the creator's role
 *
 * Hidden while checking, on any error, and whenever the answer is not exactly `true` (fails closed). Re-checked whenever
 * the selling agent changes, so it appears again by itself once a future promotion starts.
 */
export function usePromoAvailability({ userUid, ownerUid, needsOwner = false, ready = true }) {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setAvailable(false);
    if (!ready || !userUid || (needsOwner && !ownerUid)) return () => { cancelled = true; };
    const qs = ownerUid ? `?ownerUid=${encodeURIComponent(ownerUid)}` : '';
    authFetch(`/api/promo/availability${qs}`)
      .then((res) => (res && res.ok ? res.json() : null))
      .then((out) => { if (!cancelled) setAvailable(out?.available === true); })
      .catch(() => { if (!cancelled) setAvailable(false); });
    return () => { cancelled = true; };
  }, [userUid, ownerUid, needsOwner, ready]);

  return available;
}
