import { YOURDAY } from '../../utils/events/yourday';
import { sponsorshipView, heroOffer, HERO_HEADLINE } from './landing';

/**
 * Never indexed, never followed, never cached by search engines, images included. The pages are a private
 * partnership concept (and 404 outside staging), so there is deliberately no canonical URL either.
 */
export const YOURDAY_ROBOTS = Object.freeze({
  index: false,
  follow: false,
  nocache: true,
  googleBot: { index: false, follow: false, noimageindex: true },
});

const offer = heroOffer(sponsorshipView(YOURDAY));
// "Your Day. Your Buyers. Your Advantage."
export const YOURDAY_TAGLINE = HERO_HEADLINE;
// "100 sponsored property campaigns across Australia and New Zealand. Approximately A$20,000 in campaign sponsorship,
// fully managed by Premarket. Exactly 100 × A$199 = A$19,900. $0 payable by agents, offices or vendors."
// The approximate figure never appears without the exact one.
export const YOURDAY_SUMMARY = `${offer.campaigns}. ${offer.sponsorship}. ${offer.exact}`;

export const OG_IMAGE_PATH = `/${YOURDAY.slug}/og-image`;

/**
 * Metadata for a Your Day page. `title` is the page-specific part; the event name always leads. `origin` is this
 * deployment's own origin (from the request), so the preview image points at the deployment that serves it, not at
 * production, where every Your Day URL is a 404.
 */
export function yourDayMetadata({ title, description, origin } = {}) {
  const fullTitle = title ? `${YOURDAY.name} | ${title}` : `${YOURDAY.name} | ${YOURDAY_TAGLINE}`;
  const desc = description || `${YOURDAY_SUMMARY} ${YOURDAY.conceptNotice}`;
  const images = origin ? [{ url: `${origin}${OG_IMAGE_PATH}`, width: 1200, height: 630, alt: `${YOURDAY.name}: ${YOURDAY_TAGLINE} ${YOURDAY_SUMMARY}` }] : undefined;
  return {
    title: { absolute: fullTitle },
    description: desc,
    robots: YOURDAY_ROBOTS,
    openGraph: { title: fullTitle, description: desc, siteName: YOURDAY.name, type: 'website', locale: 'en_AU', ...(images ? { images } : {}) },
    twitter: { card: 'summary_large_image', title: fullTitle, description: desc, ...(images ? { images } : {}) },
  };
}

/** What a disabled deployment says about a Your Day URL: nothing but "don't index". No event name, no tagline. */
export const DISABLED_METADATA = Object.freeze({ robots: YOURDAY_ROBOTS });

/** This request's origin, from the proxy headers Vercel and the dev server set. Null if it can't be read safely. */
export function requestOrigin(h) {
  const host = (h.get('x-forwarded-host') || h.get('host') || '').split(',')[0].trim();
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return null;
  const proto = (h.get('x-forwarded-proto') || '').split(',')[0].trim() || (/^(localhost|127\.)/.test(host) ? 'http' : 'https');
  return `${proto === 'http' ? 'http' : 'https'}://${host}`;
}
