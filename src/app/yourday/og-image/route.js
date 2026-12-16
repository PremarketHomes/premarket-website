import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { YOURDAY } from '../../utils/events/yourday';
import { sponsorshipView, countriesLabel } from '../_lib/landing';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const OG_SIZE = { width: 1200, height: 630 };

// A plain route (not the opengraph-image file convention) so the image is referenced only by enabled pages' own
// metadata, at this deployment's own host, and is a 404 like every other Your Day URL when events are off.
const PRIVATE_HEADERS = {
  'X-Robots-Tag': 'noindex, nofollow, noimageindex',
  'Cache-Control': 'private, no-store',
};

export async function GET() {
  if (!eventsEnabled()) return new Response('Not Found', { status: 404, headers: PRIVATE_HEADERS });

  const pm = await readFile(path.join(process.cwd(), 'public', 'brand', 'premarket-on-dark.png'));
  const pmUri = `data:image/png;base64,${pm.toString('base64')}`;
  const v = sponsorshipView(YOURDAY);
  const { navy, blue, gold } = YOURDAY.brand;

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: `linear-gradient(135deg, ${navy} 0%, #00142f 100%)`, color: '#fff', padding: '64px 80px' }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ fontSize: 46, fontWeight: 700, letterSpacing: -1.5 }}>Harcourts</div>
          <div style={{ width: 2, height: 40, background: 'rgba(255,255,255,0.3)', margin: '0 24px' }} />
          <div style={{ display: 'flex', fontSize: 22, letterSpacing: 4, textTransform: 'uppercase' }}>
            {YOURDAY.shortName}&nbsp;<span style={{ color: blue }}>2027</span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {v.headline.approximate && <div style={{ fontSize: 36, fontWeight: 500, marginBottom: 6, color: 'rgba(255,255,255,0.8)' }}>Approximately</div>}
          <div style={{ fontSize: 132, fontWeight: 700, lineHeight: 1, letterSpacing: -4, color: blue }}>{v.headline.amount}</div>
          <div style={{ fontSize: 54, fontWeight: 700, lineHeight: 1.15, marginTop: 12 }}>in campaign sponsorship.</div>
          <div style={{ fontSize: 40, lineHeight: 1.2, marginTop: 14, color: 'rgba(255,255,255,0.78)' }}>
            {`${v.cap} properties. ${countriesLabel(v.countries)}.`}
          </div>
          <div style={{ fontSize: 26, marginTop: 12, color: 'rgba(255,255,255,0.65)' }}>{`Exact value ${v.calculation}. ${v.payable} payable.`}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 21, color: 'rgba(255,255,255,0.72)' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <div style={{ width: 10, height: 10, borderRadius: 5, background: gold, marginRight: 12 }} />
            {YOURDAY.conceptNotice}
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pmUri} alt="Premarket" width={150} height={27} style={{ opacity: 0.85 }} />
        </div>
      </div>
    ),
    { ...OG_SIZE, headers: PRIVATE_HEADERS }
  );
}
