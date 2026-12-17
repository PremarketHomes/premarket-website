'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { REGISTER_PATH, availabilityView, floatingCtaCopy } from '../../_lib/landing';
import { btn } from '../YourDayChrome';

/**
 * The floating registration button, with the live count of sponsored campaigns remaining.
 *
 * - The count comes only from the live public event (`availability.remaining`, else `placesRemaining`): no number
 *   while loading or on error, never a hardcoded one, no countdowns, no "hurry". At 0 it becomes waitlist wording.
 * - It appears only once the hero's buttons have scrolled away, and steps aside whenever an element marked
 *   `data-yd-floating-hide` (the hero buttons, the closing call to action, the footer) is on screen, so it never sits
 *   over those or the legal text. The page's scroll-padding keeps focused content clear of it.
 * - Hidden = inert (out of the tab order and the accessibility tree). Safe-area padding for phones; no movement for
 *   reduced motion. Without IntersectionObserver it stays hidden rather than risk covering anything.
 */
export default function FloatingRegister({ live, cap }) {
  const [show, setShow] = useState(false);
  const detailId = useId();
  const av = availabilityView(live, cap);
  const copy = floatingCtaCopy(av);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const zones = [...document.querySelectorAll('[data-yd-floating-hide]')];
    const hero = zones.find((el) => el.dataset.ydFloatingHide === 'hero');
    if (!hero) return undefined;
    const onScreen = new Map();
    let heroPassed = false;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        onScreen.set(e.target, e.isIntersecting);
        if (e.target === hero) heroPassed = !e.isIntersecting && e.boundingClientRect.bottom <= (e.rootBounds?.top ?? 0);
      }
      setShow(heroPassed && ![...onScreen.values()].some(Boolean));
    });
    zones.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div
      data-testid="yd-floating-cta"
      data-visible={show ? 'true' : 'false'}
      aria-hidden={!show}
      inert={!show}
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-white/15 bg-(--yd-navy)/95 text-white shadow-[0_-12px_30px_-18px_rgba(0,0,0,0.6)] backdrop-blur transition duration-300 ease-out motion-reduce:transition-none ${show ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-full opacity-0'}`}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        <p id={detailId} className="min-w-0 text-sm leading-snug text-white/85" data-testid="yd-floating-detail">
          {copy.detail || 'Fully managed by Premarket. Nothing to pay.'}
        </p>
        <Link href={REGISTER_PATH} aria-describedby={detailId} className={`${btn.primary} shrink-0 px-5 py-2.5 text-sm`}>
          {copy.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
