import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import sharp from 'sharp';

const hero = await import('../../src/app/api/services/hphWeeklyHero');
const route = await import('../../src/app/api/email-image/hero/route');

const SRC = 'https://premarketvideos.b-cdn.net/1796015457398-1.jpg';
const ENV = { CRON_SECRET: 'unit-test-secret' };
const photo = (w, h, opts = {}) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: 160, b: 200 } } }).jpeg().withMetadata(opts).toBuffer();
const imageRes = (body, type = 'image/jpeg', headers = {}) => new Response(body, { status: 200, headers: { 'content-type': type, ...headers } });

let fetchMock;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  process.env.CRON_SECRET = ENV.CRON_SECRET;
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.CRON_SECRET;
});

describe('hero sources and signatures', () => {
  it('accepts only listing photos on the Bunny CDN, over https, without extras', () => {
    expect(hero.isAllowedHeroSource(SRC)).toBe(true);
    for (const bad of [
      'http://premarketvideos.b-cdn.net/a.jpg', 'https://evil.example/a.jpg', 'https://premarketvideos.b-cdn.net.evil.example/a.jpg',
      'https://premarketvideos.b-cdn.net/a.jpg?x=1', 'https://premarketvideos.b-cdn.net/a.jpg#x', 'https://u:p@premarketvideos.b-cdn.net/a.jpg',
      'https://premarketvideos.b-cdn.net:8443/a.jpg', `https://premarketvideos.b-cdn.net/${'a'.repeat(700)}.jpg`, '', null, 42, 'not a url',
    ]) expect(hero.isAllowedHeroSource(bad)).toBe(false);
  });

  it('signs the photo URL with a key derived from CRON_SECRET, and only that URL verifies', () => {
    const url = hero.heroUrl(SRC, { env: ENV });
    expect(url).toMatch(/^https:\/\/premarket\.homes\/api\/email-image\/hero\?src=https%3A%2F%2Fpremarketvideos\.b-cdn\.net%2F1796015457398-1\.jpg&sig=[A-Za-z0-9_-]{32}$/);
    const sig = new URL(url).searchParams.get('sig');
    expect(hero.verifyHeroSignature(SRC, sig, ENV)).toBe(true);
    expect(hero.verifyHeroSignature('https://premarketvideos.b-cdn.net/other.jpg', sig, ENV)).toBe(false);
    expect(hero.verifyHeroSignature(SRC, sig, { CRON_SECRET: 'another-secret' })).toBe(false);
    expect(hero.verifyHeroSignature(SRC, `${sig.slice(0, 31)}${sig[31] === 'A' ? 'B' : 'A'}`, ENV)).toBe(false);
    expect(hero.verifyHeroSignature(SRC, 'short', ENV)).toBe(false);
    expect(hero.heroUrl(SRC, { env: {} })).toBeNull(); // no key: no hero (the email falls back to the original photo)
    expect(hero.heroUrl('https://evil.example/a.jpg', { env: ENV })).toBeNull();
  });
});

describe('the 16:9 crop', () => {
  it('is always 16:9, as large as the source allows (max 1200 wide), and never upscaled', () => {
    expect(hero.heroSize(800, 533)).toEqual({ width: 800, height: 450 }); // this week's listing photos
    expect(hero.heroSize(4000, 3000)).toEqual({ width: 1200, height: 675 });
    expect(hero.heroSize(1000, 400)).toEqual({ width: 711, height: 400 });
    expect(hero.heroSize(600, 900)).toEqual({ width: 600, height: 338 });
    for (const [w, h] of [[800, 533], [4000, 3000], [1000, 400], [640, 480], [1920, 1080]]) {
      const s = hero.heroSize(w, h);
      expect(s.width).toBeLessThanOrEqual(Math.min(w, 1200));
      expect(s.height).toBeLessThanOrEqual(h);
      expect(Math.abs(s.width / s.height - 16 / 9)).toBeLessThan(0.01);
    }
  });

  it('renders a progressive JPEG at the exact crop size, honouring camera rotation', async () => {
    const out = await hero.renderHeroJpeg(await photo(800, 533));
    const m = await sharp(out.buffer).metadata();
    expect(m).toMatchObject({ format: 'jpeg', width: 800, height: 450, isProgressive: true });
    expect(out.buffer.length).toBeLessThan(150 * 1024);
    const turned = await hero.renderHeroJpeg(await photo(800, 533, { orientation: 6 })); // shown as 533 x 800
    expect(await sharp(turned.buffer).metadata()).toMatchObject({ width: 533, height: 300 });
    const big = await hero.renderHeroJpeg(await photo(3000, 2000));
    expect(await sharp(big.buffer).metadata()).toMatchObject({ width: 1200, height: 675 });
  });

  it('has a navy 16:9 placeholder', async () => {
    expect(await sharp(await hero.placeholderJpeg()).metadata()).toMatchObject({ format: 'jpeg', width: 640, height: 360 });
  });
});

describe('checking photos while the report is built', () => {
  it('probeImage: true only for a 200 image that is not the placeholder', async () => {
    fetchMock.mockResolvedValueOnce(imageRes(new Uint8Array([1, 2, 3])));
    expect(await hero.probeImage('https://x.example/a.jpg')).toBe(true);
    fetchMock.mockResolvedValueOnce(new Response('nope', { status: 404, headers: { 'content-type': 'image/jpeg' } }));
    expect(await hero.probeImage('https://x.example/a.jpg')).toBe(false);
    fetchMock.mockResolvedValueOnce(imageRes('<html>', 'text/html'));
    expect(await hero.probeImage('https://x.example/a.jpg')).toBe(false);
    fetchMock.mockResolvedValueOnce(imageRes(new Uint8Array([1]), 'image/jpeg', { 'x-hero-image': 'placeholder' }));
    expect(await hero.probeImage('https://x.example/a.jpg')).toBe(false);
    fetchMock.mockResolvedValueOnce(imageRes(new Uint8Array([])));
    expect(await hero.probeImage('https://x.example/a.jpg')).toBe(false);
    fetchMock.mockRejectedValueOnce(new Error('timeout'));
    expect(await hero.probeImage('https://x.example/a.jpg')).toBe(false);
  });

  it('prefers the 16:9 hero, then the original photo, then the next listing photo, else no photo', async () => {
    const A = 'https://premarketvideos.b-cdn.net/a.jpg';
    const B = 'https://premarketvideos.b-cdn.net/b.jpg';
    const ok = (set) => async (u) => set.has(u.startsWith('https://premarket.homes/') ? `hero:${new URL(u).searchParams.get('src')}` : u);
    const run = async (set, f = { imageUrl: A, imageUrls: [A, B] }, env = ENV) => (await hero.resolveHeroImages([f], { probe: ok(set), env }))[0].hero;

    expect(await run(new Set([`hero:${A}`]))).toEqual({ src: hero.heroUrl(A, { env: ENV }), width: 600, height: 338, kind: 'hero' });
    expect(await run(new Set([A]))).toEqual({ src: A, width: 600, height: null, kind: 'original' }); // hero route unavailable
    expect(await run(new Set([`hero:${B}`]))).toMatchObject({ kind: 'hero', src: hero.heroUrl(B, { env: ENV }) }); // primary photo gone
    expect(await run(new Set())).toBeNull();
    expect(await run(new Set([A]), { imageUrl: A, imageUrls: [A] }, {})).toMatchObject({ kind: 'original' }); // no signing key
    expect(await run(new Set([A]), { imageUrl: null, imageUrls: [] })).toBeNull();
  });

  it('checks both case studies in parallel', async () => {
    let inFlight = 0; let peak = 0;
    const probe = async () => { inFlight += 1; peak = Math.max(peak, inFlight); await new Promise((r) => setTimeout(r, 20)); inFlight -= 1; return true; };
    await hero.resolveHeroImages([{ imageUrl: SRC }, { imageUrl: SRC }], { probe, env: ENV });
    expect(peak).toBe(2);
  });
});

describe('GET /api/email-image/hero', () => {
  const get = (url) => route.GET(new Request(url));

  it('refuses anything the report did not sign', async () => {
    const good = hero.heroUrl(SRC, { env: ENV });
    for (const url of [
      'https://premarket.homes/api/email-image/hero',
      `https://premarket.homes/api/email-image/hero?src=${encodeURIComponent(SRC)}`,
      `https://premarket.homes/api/email-image/hero?src=${encodeURIComponent(SRC)}&sig=${'A'.repeat(32)}`,
      `${good}&extra=1`,
      good.replace(encodeURIComponent('1796015457398-1.jpg'), encodeURIComponent('other.jpg')),
    ]) {
      const res = await get(url);
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    delete process.env.CRON_SECRET;
    expect((await get(good)).status).toBe(404); // fails closed without the key
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves the signed photo as a 16:9 JPEG, cached for a year', async () => {
    fetchMock.mockResolvedValueOnce(imageRes(await photo(800, 533)));
    const res = await get(hero.heroUrl(SRC, { env: ENV }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, s-maxage=31536000, immutable');
    expect(res.headers.get('x-hero-image')).toBe('photo');
    const body = Buffer.from(await res.arrayBuffer());
    expect(Number(res.headers.get('content-length'))).toBe(body.length);
    expect(await sharp(body).metadata()).toMatchObject({ format: 'jpeg', width: 800, height: 450 });
    expect(fetchMock).toHaveBeenCalledWith(SRC, expect.objectContaining({ redirect: 'error' }));
  });

  it('serves a briefly cached navy placeholder, never a broken image, if the photo is unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const url = hero.heroUrl(SRC, { env: ENV });
    for (const answer of [
      async () => new Response('gone', { status: 404 }),
      async () => imageRes('<html>', 'text/html'),
      async () => imageRes(new Uint8Array([1, 2, 3])), // not a decodable image
      async () => imageRes(new Uint8Array([1]), 'image/jpeg', { 'content-length': String(20 * 1024 * 1024) }),
      async () => { throw new Error('timeout'); },
    ]) {
      fetchMock.mockImplementationOnce(answer);
      const res = await get(url);
      expect(res.status).toBe(200);
      expect(res.headers.get('x-hero-image')).toBe('placeholder');
      expect(res.headers.get('cache-control')).toBe('public, max-age=300, s-maxage=300');
      expect(await sharp(Buffer.from(await res.arrayBuffer())).metadata()).toMatchObject({ width: 640, height: 360 });
    }
  });
});
