'use client';

import Link from 'next/link';
import BrandMark from '../BrandMark';

/**
 * Canonical nav for the redesigned public site — one component, reused
 * everywhere (homepage and every other public page) instead of duplicating
 * nav markup per page. Logo, one contextual "how it works" link, Offices,
 * Contact, Log in, Get started.
 *
 * /find-property is intentionally absent. Without a property id it is an
 * empty campaign page. Campaigns are reached by the link an agent sends,
 * not from this nav. The route itself stays.
 *
 * `howItWorksHref` / `howItWorksLabel` make the middle link contextual:
 *   - on the homepage, pass href="#how-it-works" label="How it works"
 *   - everywhere else, pass href="/features" label="Features"
 *
 * `solid`:
 *   - true (default) — always white/bordered, used on every page except
 *     the homepage hero (which has a full-bleed photo behind it).
 *   - false — a semi-transparent charcoal bar with a backdrop blur, not
 *     fully transparent: plain `bg-transparent` left the nav links
 *     unreadable against a bright hero photo. The photo stays subtly
 *     visible through it. Only the homepage drives this to true once the
 *     visitor scrolls past the hero.
 *
 * Deliberately does not include Browse/Solutions-dropdown/Features-
 * dropdown/"What is Premarket?"/Create account — those remain real,
 * reachable routes, just no longer part of primary navigation.
 */
export default function PublicSiteNav({ solid = true, howItWorksHref = '/features', howItWorksLabel = 'Features' }) {
  return (
    <nav
      className={`fixed top-0 inset-x-0 z-50 transition-colors duration-500 ${
        solid
          ? 'bg-white/95 backdrop-blur-sm border-b border-slate-200'
          : 'bg-slate-950/55 backdrop-blur-md border-b border-white/10'
      }`}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-2">
        <Link href="/" className="flex items-center gap-2 shrink-0">
          <BrandMark size={22} />
          <span
            className={`font-bold text-lg tracking-tight whitespace-nowrap max-[380px]:hidden transition-colors duration-500 ${
              solid ? 'text-slate-900' : 'text-white'
            }`}
          >
            Premarket
          </span>
        </Link>

        <div className="flex items-center gap-2.5 sm:gap-6 shrink-0">
          <Link
            href={howItWorksHref}
            className={`hidden sm:inline text-sm font-medium whitespace-nowrap transition-colors duration-500 ${
              solid ? 'text-slate-600 hover:text-slate-900' : 'text-white/95 hover:text-white'
            }`}
          >
            {howItWorksLabel}
          </Link>
          <Link
            href="/offices"
            className={`text-sm font-medium whitespace-nowrap transition-colors duration-500 ${
              solid ? 'text-slate-600 hover:text-slate-900' : 'text-white/95 hover:text-white'
            }`}
          >
            Offices
          </Link>
          <Link
            href="/contact"
            className={`hidden lg:inline text-sm font-medium whitespace-nowrap transition-colors duration-500 ${
              solid ? 'text-slate-600 hover:text-slate-900' : 'text-white/95 hover:text-white'
            }`}
          >
            Contact
          </Link>
          <Link
            href="/login"
            className={`text-sm font-medium whitespace-nowrap transition-colors duration-500 ${
              solid ? 'text-slate-600 hover:text-slate-900' : 'text-white/95 hover:text-white'
            }`}
          >
            Log in
          </Link>
          <Link
            href="/join"
            className="text-sm font-semibold whitespace-nowrap px-3 sm:px-4 py-2 rounded-xl bg-[#e48900] text-white hover:opacity-90 transition-opacity"
          >
            Get started
          </Link>
        </div>
      </div>
    </nav>
  );
}
