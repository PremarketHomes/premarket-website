/**
 * The central event lockup ("<partner> | <EVENT> <EDITION>") for buyer-facing campaign screens, built entirely from the
 * event brand it is given (utils/events/yourdayBranding.js): nothing about any partner is written into this component.
 * Text wordmark only (no partner logo has been supplied or approved). Colours come from the brand itself (inline), so it
 * needs no page theme and can't pick up an agency's colours.
 *
 *   tone="light"  navy on a white header (the campaign page)
 *   tone="dark"   white on a photo or navy (the iPad kiosk)
 */
export default function EventBrandLockup({ brand, tone = 'light', size = 'md', className = '' }) {
  if (!brand) return null;
  const c = brand.colors;
  const dark = tone === 'dark';
  const big = size === 'lg';
  const main = dark ? c.white : c.navy;
  const accent = dark ? c.blue : c.blueInk;
  return (
    <span
      className={`inline-flex min-w-0 items-center gap-2.5 sm:gap-3 ${className}`}
      aria-label={`${brand.partner.name} ${brand.event.shortName} ${brand.event.edition}`}
      data-testid="event-brand-lockup"
    >
      <span
        aria-hidden="true"
        className={`font-semibold tracking-[-0.035em] ${big ? 'text-[clamp(22px,3vw,34px)]' : 'text-lg sm:text-[1.35rem]'}`}
        style={{ color: main }}
      >
        {brand.partner.wordmark}
      </span>
      <span aria-hidden="true" className="w-px self-stretch opacity-30" style={{ backgroundColor: main }} />
      <span
        aria-hidden="true"
        className={`whitespace-nowrap font-medium uppercase leading-none tracking-[0.16em] ${big ? 'text-[clamp(11px,1.4vw,15px)]' : 'text-[0.66rem] sm:text-xs'}`}
        style={{ color: main }}
      >
        {brand.event.shortName} <span style={{ color: accent }}>{brand.event.edition}</span>
      </span>
    </span>
  );
}
