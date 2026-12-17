import { describe, it, expect, vi } from 'vitest';
import { persistListingPhotos, validateImage, sniffImage, storageAvailable } from '../../src/app/api/services/listingImport/photos.js';

const STAGING = { PREMARKET_STAGING: '1', FIREBASE_PROJECT_ID: 'premarket-staging' };
const PROD_AUTH = { VERCEL_ENV: 'production', NODE_ENV: 'production', LISTING_IMPORT_AUTHORISED_SOURCES: 'harcourts', BUNNY_STORAGE_ACCESS_KEY: 'test-key' };
const publicLookup = async () => [{ address: '203.0.113.10', family: 4 }];

function png(width, height) {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'ascii'); b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20);
  return b;
}
function jpeg(width, height) {
  // SOI, APP0 (len 16), SOF0 (len 17): height, width
  const app0 = Buffer.concat([Buffer.from([0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14)]);
  const sof = Buffer.alloc(19);
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(17, 2); sof[4] = 8; sof.writeUInt16BE(height, 5); sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])]);
}
function webp(width, height) {
  const b = Buffer.alloc(40);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(32, 4); b.write('WEBP', 8, 'ascii'); b.write('VP8X', 12, 'ascii');
  b.writeUIntLE(width - 1, 24, 3); b.writeUIntLE(height - 1, 27, 3);
  return b;
}
const imageResponse = (buf, type) => new Response(buf, { status: 200, headers: { 'content-type': type } });

describe('validateImage', () => {
  it('accepts real JPEG / PNG / WebP signatures and reads dimensions', () => {
    expect(validateImage(jpeg(1600, 1067), 'image/jpeg')).toMatchObject({ ok: true, kind: 'jpeg', width: 1600, height: 1067 });
    expect(validateImage(png(1200, 800), 'image/png')).toMatchObject({ ok: true, kind: 'png', width: 1200, height: 800 });
    expect(validateImage(webp(2048, 1365), 'image/webp')).toMatchObject({ ok: true, kind: 'webp', width: 2048, height: 1365 });
  });

  it('refuses HTML/SVG/GIF dressed as images, mismatched types, tiny and empty files', () => {
    expect(validateImage(Buffer.from('<html><script>alert(1)</script></html>'), 'image/jpeg').reason).toBe('not-an-image');
    expect(validateImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'), 'image/svg+xml').reason).toBe('not-an-image');
    expect(validateImage(Buffer.from('GIF89a................'), 'image/gif').reason).toBe('not-an-image');
    expect(validateImage(png(1200, 800), 'image/jpeg').reason).toBe('type-mismatch');
    expect(validateImage(png(1, 1), 'image/png').reason).toBe('too-small');
    expect(validateImage(Buffer.alloc(0), 'image/png').reason).toBe('empty');
    expect(sniffImage(Buffer.from('RIFF0000WAVEfmt '))).toBeNull();
  });
});

describe('storageAvailable', () => {
  it('needs a key, and staging must not use the live storage zone', () => {
    expect(storageAvailable({}).ok).toBe(false);
    expect(storageAvailable({ ...STAGING, BUNNY_STORAGE_ACCESS_KEY: 'k' })).toEqual({ ok: false, reason: 'staging-would-use-live-zone' });
    expect(storageAvailable({ ...STAGING, BUNNY_STORAGE_ACCESS_KEY: 'k', BUNNY_STORAGE_ZONE: 'premarket-staging-zone' }).ok).toBe(true);
    expect(storageAvailable({ VERCEL_ENV: 'production', BUNNY_STORAGE_ACCESS_KEY: 'k' }).ok).toBe(true);
  });
});

describe('persistListingPhotos', () => {
  it('fallback: isolated staging without storage returns Premarket sample photos (never the source photos)', async () => {
    const fetchImpl = vi.fn();
    const r = await persistListingPhotos({ photos: [{ url: 'https://harcourts.net/img/1.jpg', order: 0, kind: 'photo' }], source: 'harcourts', env: { ...STAGING, LISTING_IMPORT_AUTHORISED_SOURCES: 'harcourts' }, assetOrigin: 'https://staging.example.app', fetchImpl });
    expect(r.ok).toBe(true);
    expect(r.photos.length).toBeGreaterThan(0);
    for (const p of r.photos) {
      expect(p.origin).toBe('staging-fixture');
      expect(p.url).toMatch(/^https:\/\/staging\.example\.app\/prototype-homepage\//);
    }
    expect(r.warnings[0]).toMatch(/sample photos/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('fixture listings keep their own sample photos, made absolute with the site origin; anything else is dropped', async () => {
    const photos = [{ url: '/prototype-homepage/a.jpg', order: 0, kind: 'photo' }, { url: 'https://elsewhere.example/b.jpg', order: 1, kind: 'photo' }];
    const r = await persistListingPhotos({ photos, source: 'fixture', env: STAGING, assetOrigin: 'https://staging.example.app' });
    expect(r.photos).toEqual([{ url: 'https://staging.example.app/prototype-homepage/a.jpg', order: 0, kind: 'photo', origin: 'staging-fixture' }]);
    const bare = await persistListingPhotos({ photos, source: 'fixture', env: STAGING, assetOrigin: 'javascript:alert(1)' });
    expect(bare.photos[0].url).toBe('/prototype-homepage/a.jpg');
  });

  it('refuses an unauthorised source without any request', async () => {
    const fetchImpl = vi.fn();
    const r = await persistListingPhotos({ photos: [{ url: 'https://harcourts.net/img/1.jpg' }], source: 'harcourts', env: { VERCEL_ENV: 'production', BUNNY_STORAGE_ACCESS_KEY: 'k' }, fetchImpl });
    expect(r).toMatchObject({ ok: false, code: 'not-authorised' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('production without storage: refuses (no hotlinking)', async () => {
    const r = await persistListingPhotos({ photos: [{ url: 'https://harcourts.net/img/1.jpg' }], source: 'harcourts', env: { VERCEL_ENV: 'production', LISTING_IMPORT_AUTHORISED_SOURCES: 'harcourts' } });
    expect(r).toMatchObject({ ok: false, code: 'storage-not-configured' });
  });

  it('downloads, validates and uploads in order; skips bad files; returns stored URLs only', async () => {
    const files = {
      'https://harcourts.net/img/1.jpg': imageResponse(jpeg(1600, 1067), 'image/jpeg'),
      'https://harcourts.net/img/2.html': imageResponse(Buffer.from('<html>not an image</html>'), 'image/jpeg'),
      'https://harcourts.net/img/3.png': imageResponse(png(1200, 800), 'image/png'),
      'https://evil.example/4.jpg': imageResponse(jpeg(1600, 1067), 'image/jpeg'),
    };
    const fetchImpl = vi.fn(async (url) => files[url]);
    const upload = vi.fn(async ({ filename }) => `https://cdn.example.net/${filename}`);
    const r = await persistListingPhotos({
      photos: Object.keys(files).map((url, i) => ({ url, order: i, kind: 'photo' })),
      source: 'harcourts', keyPrefix: 'sub_abc/../x', env: PROD_AUTH, fetchImpl, lookup: publicLookup, upload,
    });
    expect(r.ok).toBe(true);
    expect(r.failed).toBe(2);
    expect(r.photos).toHaveLength(2);
    expect(r.photos.map((p) => p.order)).toEqual([0, 1]);
    expect(r.photos.every((p) => p.origin === 'imported' && p.url.startsWith('https://cdn.example.net/yourday-import-sub_abcx-'))).toBe(true);
    expect(r.photos[0].url).toMatch(/-00-[0-9a-f]{12}\.jpg$/);
    expect(r.photos[1].url).toMatch(/-02-[0-9a-f]{12}\.png$/);
    expect(fetchImpl).not.toHaveBeenCalledWith('https://evil.example/4.jpg', expect.anything()); // not an approved photo host
    expect(upload).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(r.photos)).not.toMatch(/harcourts\.net/);
  });

  it('uses the existing Bunny PUT (AccessKey header, storage URL) by default', async () => {
    const fetchImpl = vi.fn(async (url, init) => {
      if (init?.method === 'PUT') return new Response('', { status: 201 });
      return imageResponse(jpeg(1600, 1067), 'image/jpeg');
    });
    const r = await persistListingPhotos({ photos: [{ url: 'https://harcourts.net/img/1.jpg', order: 0 }], source: 'harcourts', keyPrefix: 's1', env: { ...PROD_AUTH, BUNNY_STORAGE_ZONE: 'zone-x', BUNNY_CDN_BASE: 'https://zone-x.b-cdn.net/' }, fetchImpl, lookup: publicLookup });
    const put = fetchImpl.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(put[0]).toMatch(/^https:\/\/syd\.storage\.bunnycdn\.com\/zone-x\/yourday-import-s1-00-[0-9a-f]{12}\.jpg$/);
    expect(put[1].headers).toMatchObject({ AccessKey: 'test-key', 'Content-Type': 'image/jpeg' });
    expect(r.photos[0].url).toMatch(/^https:\/\/zone-x\.b-cdn\.net\/yourday-import-s1-00-/);
  });

  it('refuses photo hosts resolving to private addresses, and stops on a block', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 403 }));
    const priv = await persistListingPhotos({ photos: [{ url: 'https://harcourts.net/img/1.jpg' }], source: 'harcourts', env: PROD_AUTH, fetchImpl, lookup: async () => [{ address: '10.0.0.1', family: 4 }], upload: vi.fn() });
    expect(priv.photos).toEqual([]);
    expect(priv.warnings[0]).toMatch(/non-public-address/);
    expect(fetchImpl).not.toHaveBeenCalled();
    const blocked = await persistListingPhotos({ photos: [{ url: 'https://harcourts.net/img/1.jpg' }, { url: 'https://harcourts.net/img/2.jpg' }], source: 'harcourts', env: PROD_AUTH, fetchImpl, lookup: publicLookup, upload: vi.fn() });
    expect(blocked.warnings).toHaveLength(1); // stopped after the first refusal
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('size cap on photos', async () => {
    const fetchImpl = vi.fn(async () => new Response('x', { status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': String(16 * 1024 * 1024) } }));
    const r = await persistListingPhotos({ photos: [{ url: 'https://harcourts.net/img/1.jpg' }], source: 'harcourts', env: PROD_AUTH, fetchImpl, lookup: publicLookup, upload: vi.fn() });
    expect(r.warnings[0]).toMatch(/too-large/);
  });
});
