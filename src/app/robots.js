export default function robots() {
  // The isolated staging deployment is never crawled (it is also behind Vercel Authentication and sends noindex).
  if (process.env.PREMARKET_STAGING === '1') return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        // /email/ holds images for internal emails (public so mail clients can load them, but never crawled).
        disallow: ['/api/', '/email/'],
      },
    ],
    sitemap: 'https://premarket.homes/sitemap.xml',
  };
}
