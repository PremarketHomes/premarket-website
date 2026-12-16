import { withSentryConfig } from "@sentry/nextjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable compression
  compress: true,

  // Exclude pdfkit from webpack bundling (it uses fs.readFileSync for fonts)
  serverExternalPackages: ['pdfkit'],

  // The shareable property card route renders text via sharp's native
  // text mode using an explicit bundled font file (see
  // src/app/api/services/propertyCardRenderer.js). sharp/libvips opens
  // that file from native code, which Vercel's automatic file tracing
  // can miss since it only sees plain JS import/fs calls — this makes
  // sure the font files are always included in the deployed function.
  outputFileTracingIncludes: {
    '/api/reports/property-card': ['./src/app/api/services/fonts/**'],
  },

  // Optimize images
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'premarketvideos.b-cdn.net',
      },
      {
        protocol: 'https',
        hostname: 'premarket.homes',
      },
      {
        protocol: 'https',
        hostname: 'www.airtasker.com',
      },
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
      },
      // A staging deployment's own image CDN host (build-time variable). Absent in production.
      ...(process.env.NEXT_PUBLIC_EXTRA_IMAGE_HOST
        ? [{ protocol: 'https', hostname: process.env.NEXT_PUBLIC_EXTRA_IMAGE_HOST }]
        : []),
    ],
  },

  // /v2 was a second, competing homepage from before the redesign. Audit
  // confirmed no live code references it (only two fully-orphaned, unused
  // components did) and it isn't part of any product/integration flow —
  // see the redesign report for the dependency check. Temporary redirect
  // (not permanent) since this is a preview-branch decision, not yet a
  // confirmed production change.
  async redirects() {
    return [
      {
        source: '/v2',
        destination: '/',
        permanent: false,
      },
      // Legacy buyer accounts and browsing were retired (private-campaign privacy fix, Dec 2026): buyers reach a
      // campaign only through its link, and price opinions / registrations need no account. Old links, bookmarks and
      // search results land somewhere useful instead of a 404. Agent sign-up is /join (unchanged).
      { source: '/signup', destination: '/join', permanent: false },
      { source: '/buyer-dashboard', destination: '/', permanent: false },
      { source: '/buyer-dashboard/:path*', destination: '/', permanent: false },
      { source: '/listings', destination: '/', permanent: false },
      // The public TV display pages listed campaigns straight from the database (0 visits in the 32 days before
      // retirement).
      { source: '/tv/:path*', destination: '/', permanent: false },
      // The BSO "My Campaigns" page became the BSO's Dashboard. Old links and bookmarks land there (query kept).
      {
        source: '/dashboard/bso',
        destination: '/dashboard',
        permanent: false,
      },
    ];
  },

  async rewrites() {
    return [
      // Mitch Harrop Team's vendor page is shared as /Harropteam; the route lives at /harropteam (one page, both URLs).
      { source: '/Harropteam', destination: '/harropteam' },
      { source: '/HarropTeam', destination: '/harropteam' },
      // A campaign's link, premarket.homes/prop4827319056 (see src/app/utils/shortLinks.js). Rewritten, never
      // redirected, so the prop link stays in the address bar. Strictly "prop" + 10 digits (first digit 1-9), optionally
      // capitalised or followed by a full stop the way phones paste links; nothing else at the root can match it, and no
      // page or folder may be named like this. Anything else (e.g. /property) is untouched.
      // The optional letter is a marketing channel link (e = Email, s = SMS; src/app/utils/campaignChannels.js): the
      // same page, counted under that channel in the campaign report. Any other letter is not rewritten (404).
      { source: '/:slug([Pp][Rr][Oo][Pp][1-9]\\d{9}[EeSs]?\\.?)', destination: '/p/:slug' },
    ];
  },

  // Generate metadata for all pages
  async headers() {
    return [
      // Isolated staging (PREMARKET_STAGING=1): nothing is ever indexed. Production (flag unset) is unchanged.
      ...(process.env.PREMARKET_STAGING === '1' ? [{
        source: '/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noimageindex' }],
      }] : []),
      {
        // Your Day (proposed partnership concept, private until approved): never indexed.
        source: '/yourday/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        source: '/yourday',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        // Open Home Experience concept (demo only): never indexed.
        source: '/concepts/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        // Open Home pilot check-in pages (from an agent's QR code): never indexed.
        source: '/open-home/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        // Images for internal emails (e.g. the weekly HPH leaderboard), served from public/email: never indexed.
        source: '/email/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noimageindex' }],
      },
      {
        source: '/rex-embed/:path*',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'ALLOWALL',
          },
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'self' *.rexsoftware.com",
          },
        ],
      },
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on'
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN'
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff'
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin'
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()'
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload'
          },
        ],
      },
    ];
  },
};

// A staging/test deployment sets NEXT_PUBLIC_SENTRY_DISABLED=1: no runtime reporting, no source-map upload, no release, no build telemetry.
const sentryOff = process.env.NEXT_PUBLIC_SENTRY_DISABLED === '1';

export default withSentryConfig(nextConfig, {
  silent: true,
  hideSourceMaps: true,
  ...(sentryOff ? { sourcemaps: { disable: true }, release: { create: false, finalize: false }, telemetry: false } : {}),
});
