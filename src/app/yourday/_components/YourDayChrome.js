import Image from 'next/image';
import Link from 'next/link';
import { Info } from 'lucide-react';
import { YOURDAY } from '../../utils/events/yourday';
import { YOURDAY_BRANDING, yourDayThemeStyle, showConceptNotice } from '../../utils/events/yourdayBranding';
import { TERMS_PATH } from '../_lib/landing';

/**
 * Shared Your Day chrome: theme, the partnership lockup, the always-visible concept notice, header and footer.
 * No hooks, so server pages (terms) and client pages (landing, register) both use it.
 *
 * Every colour, name and notice comes from the central brand (utils/events/yourdayBranding.js).
 * Branding rules: Harcourts leads, as a plain text wordmark (Harcourts has not supplied or approved a logo, so none is
 * invented or borrowed from an office page: the only Harcourts images in the repo are individual OFFICE logos, such as
 * /offices/hph/*, which are not the Harcourts brand); Premarket is present but understated ("Powered by Premarket").
 * When Harcourts supplies approved Harcourts and Your Day logo files, they replace the wordmark in YourDayLockup only.
 */

const BRAND = YOURDAY_BRANDING;

// White wordmark with the orange mark, for navy backgrounds.
const PREMARKET_LOGO_ON_DARK = BRAND.poweredBy.logoOnDark;

/** CSS variables used by every Your Day screen. `--yd-blue-ink` is the accent dark enough for text on white (5.9:1). */
export const themeStyle = yourDayThemeStyle(BRAND);

export function HarcourtsWordmark({ className = '' }) {
  return <span className={`font-semibold tracking-[-0.035em] ${className}`}>{BRAND.partner.wordmark}</span>;
}

/** "Harcourts | Your Day 2027", the event's lockup. */
export function YourDayLockup({ size = 'md', className = '' }) {
  const big = size === 'lg';
  return (
    <span className={`inline-flex items-center gap-3 ${big ? 'sm:gap-4' : ''} ${className}`}>
      <HarcourtsWordmark className={big ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-[1.4rem]'} />
      <span aria-hidden="true" className={`w-px self-stretch bg-current opacity-30 ${big ? 'my-1' : 'my-0.5'}`} />
      <span className={`font-medium uppercase leading-none tracking-[0.16em] ${big ? 'text-sm sm:text-base' : 'text-[0.7rem] sm:text-xs'}`}>
        {BRAND.event.shortName} <span className="text-(--yd-blue)">{BRAND.event.edition}</span>
      </span>
    </span>
  );
}

/**
 * "Powered by Premarket", positioned as on the HPH office landing pages (components/office-landing/OfficeLanding.js:
 * the partner leads; Premarket appears with the same white-on-navy mark, /brand/premarket-on-dark.png). For navy
 * backgrounds only.
 */
export function PoweredByPremarket({ className = '', logoClassName = 'h-4' }) {
  return (
    <span className={`inline-flex items-center gap-2 text-xs font-medium text-white/75 ${className}`}>
      Powered by
      <Image
        src={PREMARKET_LOGO_ON_DARK.src}
        alt={BRAND.poweredBy.name}
        width={PREMARKET_LOGO_ON_DARK.width}
        height={PREMARKET_LOGO_ON_DARK.height}
        className={`${logoClassName} w-auto opacity-90`}
      />
    </span>
  );
}

/**
 * The concept notice. Always visible while the branding is a proposal: it sits in the sticky header on every Your Day
 * screen. Disappears only once the central brand records Harcourts' approval.
 */
export function ConceptNotice({ className = '' }) {
  if (!showConceptNotice(BRAND)) return null;
  return (
    <div role="note" aria-label="Concept notice" className={`bg-(--yd-navy-deep) text-white ${className}`}>
      <p className="mx-auto flex max-w-6xl items-start justify-center gap-2 px-5 py-2 text-[0.72rem] leading-snug sm:items-center sm:text-xs">
        <Info className="mt-px h-3.5 w-3.5 shrink-0 text-(--yd-gold) sm:mt-0" aria-hidden="true" />
        <span className="text-white/85">{BRAND.conceptNotice}</span>
      </p>
    </div>
  );
}

/**
 * Sticky header: the concept notice, the lockup ("Powered by Premarket" beside it on wide screens) and any page actions
 * (`children`).
 */
export function YourDayHeader({ children, homeHref = `/${YOURDAY.slug}` }) {
  return (
    <header className="sticky top-0 z-50">
      <ConceptNotice />
      <div className="border-b border-white/10 bg-(--yd-navy) text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-5 sm:h-16">
          <div className="flex min-w-0 items-center gap-5">
            <Link href={homeHref} className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--yd-blue)" aria-label={`${YOURDAY.name}: overview`}>
              <YourDayLockup />
            </Link>
            <span aria-hidden="true" className="hidden h-6 w-px bg-white/20 lg:block" />
            <span className="hidden lg:block"><PoweredByPremarket /></span>
          </div>
          {children && <nav aria-label="Your Day" className="flex items-center gap-2 sm:gap-3">{children}</nav>}
        </div>
      </div>
    </header>
  );
}

/** Buttons and links, shared so focus and contrast are the same everywhere. */
export const btn = {
  // Navy on the Harcourts blue: 6.6:1.
  primary:
    'inline-flex items-center justify-center gap-2 rounded-full bg-(--yd-blue) px-6 py-3 text-[0.95rem] font-semibold text-(--yd-navy) shadow-sm transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60',
  primaryOnLight:
    'inline-flex items-center justify-center gap-2 rounded-full bg-(--yd-navy) px-6 py-3 text-[0.95rem] font-semibold text-white shadow-sm transition hover:bg-(--yd-ink) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--yd-navy) disabled:cursor-not-allowed disabled:opacity-60',
  ghostOnDark:
    'inline-flex items-center justify-center gap-2 rounded-full border border-white/35 px-6 py-3 text-[0.95rem] font-semibold text-white transition hover:border-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
  ghostOnLight:
    'inline-flex items-center justify-center gap-2 rounded-full border border-slate-300 px-6 py-3 text-[0.95rem] font-semibold text-(--yd-navy) transition hover:border-(--yd-navy) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--yd-navy)',
  headerLink:
    'rounded-full px-3 py-2 text-sm font-medium text-white/85 transition hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
  headerCta:
    'inline-flex items-center gap-1.5 rounded-full bg-(--yd-blue) px-4 py-2 text-sm font-semibold text-(--yd-navy) transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
  textLink: 'font-semibold text-(--yd-blue-ink) underline decoration-1 underline-offset-4 hover:text-(--yd-navy) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--yd-navy) rounded-sm',
};

export function YourDayFooter() {
  return (
    // data-yd-floating-hide: the landing's floating registration button steps aside while the footer is in view.
    <footer className="bg-(--yd-navy-deep) text-white" data-yd-floating-hide="footer">
      <div className="mx-auto max-w-6xl px-5 pt-12 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-col gap-8 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <YourDayLockup />
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/70">
              A proposed national partnership between Harcourts and Premarket for Australia and New Zealand. Campaign
              sponsorship and the fully managed service are provided by Premarket.
            </p>
          </div>
          <PoweredByPremarket />
        </div>
        <div className="mt-10 border-t border-white/10 pt-6 text-xs leading-relaxed text-white/70">
          {showConceptNotice(BRAND) && <p className="font-medium text-white/85">{BRAND.conceptNotice}</p>}
          <p className="mt-3 max-w-4xl">
            Premarket is a technology platform and is not a real estate agency. It does not conduct negotiations or
            accept offers. Buyer price opinions are anonymous feedback: they are not offers and not valuations. Nothing
            on this page is a promise of a sale, a price or an auction result.
          </p>
          <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
            <li><Link href={TERMS_PATH} className="underline underline-offset-4 hover:text-white focus-visible:outline-2 focus-visible:outline-white rounded-sm">Your Day participation terms (draft)</Link></li>
            <li><Link href="/privacy" className="underline underline-offset-4 hover:text-white focus-visible:outline-2 focus-visible:outline-white rounded-sm">Premarket privacy policy</Link></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
