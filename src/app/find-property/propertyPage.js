import { cache } from 'react';
import { adminDb } from '../firebase/adminApp';
import { loadPublicCampaign } from '../api/services/publicCampaign';

/**
 * Server-side data for a campaign's buyer page. Shared by all its addresses, which render exactly the same page:
 *   /prop{number}                   the campaign's link (rewritten to p/[code]/page.js)
 *   /p/{code}                       legacy short links (p/[code]/page.js)
 *   /find-property?propertyId=...   the full link (unchanged, valid forever)
 */

// The campaign's BUYER-FACING view (services/publicCampaign.js allowlist), read with the Admin SDK. It seeds the page's
// first render (initialProperty, which is serialised into the page source) and its link-preview metadata, so only the
// allowlisted fields may ever be here: never the raw document (vendor contact details, internal ids, a suburb-only
// campaign's street address). The property document is not publicly readable (firestore.rules).
//
// One read per request (React cache), shared by generateMetadata and the page. PropertyPageClient still refreshes the
// same view from /api/public/campaign right after mount, which drives the view count and the opinion restore as before.
export const getProperty = cache(async (propertyId) => {
  if (!propertyId) return null;
  try {
    return await loadPublicCampaign(adminDb, propertyId);
  } catch (error) {
    console.error('Error fetching property:', error);
    return null;
  }
});

// A campaign search engines must not list: private (link only), archived or hidden. Its page still works for anyone
// with the link, exactly as before; this only keeps it out of search results.
const keepOutOfSearch = (property) => property.visibility !== true || property.archived === true || property.hidden === true;

// Page title and link-preview card (SMS, iMessage, email, social). `absolute` because the root layout's title
// template would otherwise add a second "| Premarket".
//
// `canonical` (the campaign's premarket.homes/prop... link, when the page knows it) is declared as the page's canonical
// address and the preview card's URL, so browsers that share the canonical address (e.g. Chrome on Android) and link
// previews use the prop link too.
export function propertyMetadata(property, { canonical = null } = {}) {
  const canonicalMeta = canonical ? { alternates: { canonical } } : {};
  if (!property) {
    return {
      title: { absolute: 'Property | Premarket' },
      description: 'View this property on Premarket — validate prices with real buyer feedback.',
      ...canonicalMeta,
    };
  }

  const displayAddress = property.showSuburbOnly
    ? (property.address || property.location?.suburb || 'Australia')
    : (property.formattedAddress || property.address);

  const title = property.title || 'Pre-Market Property';
  const description = property.description?.slice(0, 160) || `Property in ${displayAddress} on Premarket. See real buyer price opinions and validate the price with genuine feedback.`;
  const heroImage = property.imageUrls?.[0] || 'https://premarketvideos.b-cdn.net/assets/logo.png';

  return {
    title: { absolute: `${title} | Premarket` },
    description,
    ...canonicalMeta,
    ...(keepOutOfSearch(property) ? { robots: { index: false, follow: false } } : {}),
    openGraph: {
      ...(canonical ? { url: canonical } : {}),
      title: `${title} | Premarket`,
      description,
      images: [
        {
          url: heroImage,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
      type: 'website',
      siteName: 'Premarket',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | Premarket`,
      description,
      images: [heroImage],
    },
  };
}
