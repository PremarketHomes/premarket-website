import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { YOURDAY } from '../../utils/events/yourday';
import { sponsorshipView, heroOffer, HERO_HEADLINE } from '../_lib/landing';
import { accessForCookie } from '../_lib/access';
import { PRESENTATION_COOKIE } from '../../api/services/events/eventPresentation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const OG_SIZE = { width: 1200, height: 630 };

// A plain route (not the opengraph-image file convention) so the image is referenced only by enabled pages' own
// metadata, at this deployment's own host, and is a 404 like every other Your Day URL when events are off.
const PRIVATE_HEADERS = {
  'X-Robots-Tag': 'noindex, nofollow, noimageindex',
  'Cache-Control': 'private, no-store',
};

export async function GET(request) {
  if (!eventsEnabled()) return new Response('Not Found', { status: 404, headers: PRIVATE_HEADERS });
  // Route handlers are outside the /yourday layout, so the presentation gate is applied here too.
  const cookieToken = request?.cookies?.get?.(PRESENTATION_COOKIE)?.value || null;
  if (!(await accessForCookie(cookieToken)).allowed) return new Response('Not Found', { status: 404, headers: PRIVATE_HEADERS });

  const pm = await readFile(path.join(process.cwd(), 'public', 'brand', 'premarket-on-dark.png'));
  const pmUri = `data:image/png;base64,${pm.toString('base64')}`;
  const v = sponsorshipView(YOURDAY);
  const offer = heroOffer(v);
  const { navy, blue, gold } = YOURDAY.brand;
  // "Your Day." / "Your Buyers." / "Your Advantage."
  const phrases = HERO_HEADLINE.split(/(?<=\.)\s+/);

  // Harcourts appears as a text wordmark only (no approved Harcourts or Your Day logo file exists); Premarket is
  // "Powered by", as on the landing page. The approximate figure is always shown with the exact calculation.
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: `linear-gradient(135deg, ${navy} 0%, #00142f 100%)`, color: '#fff', padding: '56px 80px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <div style={{ fontSize: 42, fontWeight: 700, letterSpacing: -1.5 }}>Harcourts</div>
            <div style={{ width: 2, height: 36, background: 'rgba(255,255,255,0.3)', margin: '0 22px' }} />
            <div style={{ display: 'flex', fontSize: 21, letterSpacing: 4, textTransform: 'uppercase' }}>
              {YOURDAY.shortName}&nbsp;<span style={{ color: blue }}>2027</span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', fontSize: 19, color: 'rgba(255,255,255,0.72)' }}>
            <div style={{ marginRight: 12 }}>Powered by</div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pmUri} alt="Premarket" width={140} height={25} style={{ opacity: 0.9 }} />
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', flexDirection: 'column', fontSize: 70, fontWeight: 700, lineHeight: 1.04, letterSpacing: -2.5 }}>
            {phrases.map((p, i) => <div key={p} style={{ color: i === 1 ? blue : '#fff' }}>{p}</div>)}
          </div>
          <div style={{ fontSize: 26, lineHeight: 1.3, marginTop: 24, color: 'rgba(255,255,255,0.9)' }}>{`${offer.campaigns}.`}</div>
          <div style={{ fontSize: 26, lineHeight: 1.3, marginTop: 4, color: 'rgba(255,255,255,0.9)' }}>{`${offer.sponsorship}.`}</div>
          <div style={{ fontSize: 21, marginTop: 10, color: 'rgba(255,255,255,0.68)' }}>{offer.exact}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 20, color: 'rgba(255,255,255,0.72)' }}>
          <div style={{ width: 10, height: 10, borderRadius: 5, background: gold, marginRight: 12 }} />
          {YOURDAY.conceptNotice}
        </div>
      </div>
    ),
    { ...OG_SIZE, headers: PRIVATE_HEADERS }
  );
}
