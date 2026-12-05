import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

// Admin SDK stand-ins for the v1 middleware.
const mockVerifyIdToken = vi.fn();
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken: mockVerifyIdToken }) }));
const users = {};
vi.mock('../../src/app/firebase/adminApp', () => ({
  adminDb: {
    collection: () => ({
      doc: (id) => ({ get: async () => ({ exists: !!users[id], id, data: () => users[id] }) }),
      where: () => ({ where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }) }) }),
    }),
  },
}));

const { toPublicCampaign, suburbLine, loadPublicCampaign } = await import('../../src/app/api/services/publicCampaign');
const { validateApiKey } = await import('../../src/app/api/v1/middleware');
const { editFormView } = await import('../../src/app/api/services/managedCampaignService');

const read = (p) => readFileSync(p, 'utf8');

// A campaign document as it sits in the database (placeholder values only).
const DOC = {
  userId: 'agent1', agentId: 'roster1', agentName: 'Agent Placeholder', agentAvatar: 'https://example.invalid/a.png',
  managedByUid: 'bso1', createdByUid: 'bso1', createdByRole: 'bso', termsAcceptedBy: 'agent1', archivedUserId: 'x',
  testCampaignBy: 'y', clientName: 'Vendor Placeholder', clientEmail: 'vendor@example.invalid', clientPhone: '0400000000',
  title: 'Family home', description: 'Lovely', bedrooms: 3, bathrooms: 2, carSpaces: 1, squareFootage: 600, propertyType: 1,
  listingStatus: 'premarket', price: '1200000', priceGuide: null, imageUrls: ['https://example.invalid/1.jpg'],
  heroFocalPoint: { x: 0.5, y: 0.5 }, videoUrl: null, aiVideo: { url: 'https://example.invalid/v.mp4', status: 'done', error: 'e' },
  propertyJob: { property_data: { land_size: 600, year_built: 1990, owner_name: 'secret' }, price_estimate: { low: 1, mid: 2, high: 3 }, raw: 'x' },
  visibility: false, archived: false, hidden: false, active: true,
  formattedAddress: '12 Example Street, Testville QLD 4000, Australia', address: 'Testville QLD Australia',
  unitNumber: '', streetNumber: '12', streetName: 'Example Street', suburb: 'Testville', state: 'QLD', postcode: '4000',
  googlePlaceId: 'place123', location: { latitude: -27.1, longitude: 153.1, geohash: 'abc', geopoint: { _latitude: -27.1 } },
  stats: { views: 10 }, integrations: { rex: { listingId: '1' } }, billing: { charged: true }, priceHistory: [1],
  showSuburbOnly: false,
};

const NEVER_PUBLIC = ['clientName', 'clientEmail', 'clientPhone', 'managedByUid', 'createdByUid', 'createdByRole', 'termsAcceptedBy',
  'archivedUserId', 'testCampaignBy', 'stats', 'integrations', 'billing', 'priceHistory', 'active', 'googlePlaceId',
  'streetNumber', 'streetName', 'unitNumber', 'suburb', 'state', 'postcode'];

describe('public campaign view (the only campaign data a buyer receives)', () => {
  it('never carries vendor contact details, internal ids or operational fields', () => {
    const view = toPublicCampaign('prop1', DOC);
    for (const k of NEVER_PUBLIC) expect(view, k).not.toHaveProperty(k);
    const json = JSON.stringify(view);
    expect(json).not.toContain('vendor@example.invalid');
    expect(json).not.toContain('0400000000');
    expect(json).not.toContain('Vendor Placeholder');
    expect(json).not.toContain('bso1');
    expect(json).not.toContain('owner_name');
    expect(view.aiVideo).toEqual({ url: 'https://example.invalid/v.mp4' });
    expect(view.propertyJob).toEqual({ property_data: { land_size: 600, year_built: 1990 }, price_estimate: { low: 1, mid: 2, high: 3 } });
  });

  it('keeps what the page needs: details, photos, price for the slider, selling agent, page flags', () => {
    const view = toPublicCampaign('prop1', DOC);
    expect(view).toMatchObject({
      id: 'prop1', title: 'Family home', bedrooms: 3, price: '1200000', imageUrls: ['https://example.invalid/1.jpg'],
      userId: 'agent1', agentId: 'roster1', visibility: false, showSuburbOnly: false,
      formattedAddress: '12 Example Street, Testville QLD 4000, Australia', location: { latitude: -27.1, longitude: 153.1 },
    });
  });

  it('a suburb-only campaign carries no street address, coordinates or street-repeating title', () => {
    const doc = { ...DOC, showSuburbOnly: true, title: '12 Example Street, Testville' };
    const view = toPublicCampaign('prop1', doc);
    expect(view.formattedAddress).toBeNull();
    expect(view).not.toHaveProperty('location');
    expect(view.address).toBe('Testville QLD Australia');
    expect(view.title).toBe('Property in Testville QLD Australia');
    const json = JSON.stringify(view).toLowerCase();
    expect(json).not.toContain('12 example');
    expect(json).not.toContain('example street');
    expect(json).not.toContain('-27.1');
  });

  it('a suburb-only campaign keeps a title that does not repeat the street', () => {
    expect(toPublicCampaign('p', { ...DOC, showSuburbOnly: true }).title).toBe('Family home');
  });

  it('the suburb line never falls back to a street line', () => {
    expect(suburbLine({ address: '12 Example Street', formattedAddress: '12 Example Street, Testville QLD 4000', suburb: 'Testville', state: 'QLD', postcode: '4000' }))
      .toBe('Testville QLD 4000');
    expect(suburbLine({ formattedAddress: '4/21 Main Rd, Testville QLD 4000, Australia' })).toBe('Testville QLD 4000');
    expect(suburbLine({ address: '4/21 Main Rd' })).toBeNull();
  });

  it('a malformed or missing campaign id reads nothing', async () => {
    const db = { collection: vi.fn() };
    expect(await loadPublicCampaign(db, '')).toBeNull();
    expect(await loadPublicCampaign(db, '../users/x')).toBeNull();
    expect(db.collection).not.toHaveBeenCalled();
  });

  it('Firestore timestamps become plain numbers', async () => {
    const ts = { toMillis: () => 123 };
    const db = { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, id: 'prop1', data: () => ({ ...DOC, heroFocalPoint: { at: ts } }) }) }) }) };
    expect((await loadPublicCampaign(db, 'prop1')).heroFocalPoint).toEqual({ at: 123 });
  });
});

describe('the campaign page uses only the public view', () => {
  it('server render and metadata read through the allowlisted view (Admin SDK), never the public REST API', () => {
    const src = read('src/app/find-property/propertyPage.js');
    expect(src).toContain('loadPublicCampaign(adminDb, propertyId)');
    expect(src).not.toContain('firestore.googleapis.com');
    expect(src).not.toContain('AIzaSy');
  });
  it('the browser refreshes it from /api/public/campaign, not from the database', () => {
    const src = read('src/app/components/PropertyPageClient.js');
    expect(src).toContain('/api/public/campaign?propertyId=');
    expect(src).not.toMatch(/doc\(db, 'properties'/);
  });
  it('the public route returns only the view', () => {
    const src = read('src/app/api/public/campaign/route.js');
    expect(src).toContain('loadPublicCampaign(adminDb, propertyId)');
    expect(src).not.toMatch(/\.data\(\)/);
  });
});

describe('office staff load the edit form through the server', () => {
  it('the edit-form view leaves out vendor contact details and internal fields', () => {
    const view = editFormView(DOC);
    for (const k of ['clientName', 'clientEmail', 'clientPhone', 'managedByUid', 'createdByUid', 'billing', 'stats']) expect(view).not.toHaveProperty(k);
    expect(view).toMatchObject({ title: 'Family home', formattedAddress: DOC.formattedAddress, streetName: 'Example Street', location: { latitude: -27.1, longitude: 153.1 } });
  });
  it('the dashboard report page no longer reads the property document directly', () => {
    expect(read('src/app/dashboard/property/[id]/page.js')).not.toMatch(/getDoc\(doc\(db, 'properties'/);
  });
  it("deleting a roster agent only queries the agent's own campaigns", () => {
    expect(read('src/app/dashboard/agents/page.js')).toContain("where('userId', '==', user.uid), where('agentId', '==', agentId)");
  });
});

describe('/api/v1: an ordinary signed-in account unlocks nothing', () => {
  beforeEach(() => { for (const k of Object.keys(users)) delete users[k]; mockVerifyIdToken.mockReset(); });
  const req = (headers) => ({ headers: { get: (k) => headers[k.toLowerCase()] ?? null } });

  it.each([
    ['a buyer', { roles: ['buyer'] }],
    ['an agent', { roles: ['agent'] }],
    ['an office admin', { roles: ['agent'], isOfficeAdmin: true, officeId: 'o1' }],
  ])('refuses a bearer token from %s', async (_who, profile) => {
    users.u1 = profile;
    mockVerifyIdToken.mockResolvedValue({ uid: 'u1' });
    expect((await validateApiKey(req({ authorization: 'Bearer t' }))).valid).toBe(false);
  });

  it('refuses a bearer token from an account with no profile', async () => {
    mockVerifyIdToken.mockResolvedValue({ uid: 'nobody' });
    expect((await validateApiKey(req({ authorization: 'Bearer t' }))).valid).toBe(false);
  });

  it('accepts a superAdmin bearer token (admin Playground / PHI verification)', async () => {
    users.admin = { superAdmin: true };
    mockVerifyIdToken.mockResolvedValue({ uid: 'admin' });
    const out = await validateApiKey(req({ authorization: 'Bearer t' }));
    expect(out).toMatchObject({ valid: true, authType: 'bearer', user: { id: 'admin' } });
  });

  it('an unknown API key is refused', async () => {
    expect((await validateApiKey(req({ 'x-api-key': 'nope' }))).valid).toBe(false);
  });
});

describe('legacy buyer features are retired (accounts and data kept)', () => {
  it.each([
    'src/app/api/buyer', 'src/app/buyer-dashboard', 'src/app/signup', 'src/app/listings', 'src/app/tv',
    'src/app/components/LikeButton.js',
  ])('%s is gone', (p) => { expect(existsSync(p)).toBe(false); });

  it('old buyer addresses redirect instead of 404', () => {
    const cfg = read('next.config.mjs');
    for (const s of ["source: '/signup', destination: '/join'", "source: '/buyer-dashboard/:path*', destination: '/'", "source: '/listings', destination: '/'", "source: '/tv/:path*', destination: '/'"]) {
      expect(cfg).toContain(s);
    }
  });

  it('no page links to buyer sign-up or the listings directory any more', () => {
    for (const p of ['src/app/login/page.js', 'src/app/join/page.js', 'src/app/components/Nav.js', 'src/app/components/FooterLarge.js',
      'src/app/components/PublicFooter.js', 'src/app/contact/ContactClient.js', 'src/app/solutions/buyers/BuyersClient.js',
      'src/app/solutions/buyers-agents/BuyersAgentsClient.js', 'src/app/sitemap.js']) {
      const src = read(p);
      expect(src, p).not.toMatch(/href[=:]\s*["'{]*\/signup|Href="\/signup"|\/listings`/);
    }
  });

  it('agent sign-up, activation and office onboarding are untouched', () => {
    for (const p of ['src/app/join/page.js', 'src/app/activate', 'src/app/office-invite', 'src/app/leadership-invite']) expect(existsSync(p), p).toBe(true);
  });
});
