// The Confidence Score (Low / Medium / High) is no longer shown in any report:
// the vendor "Send Report" email, its PDF attachment, and the daily Market
// Health Report email (whose "Data confidence: level (score/100)" line and
// summary caveat are gone too). Every other figure and section stays.
//
// Covers a campaign with no opinions, one with a couple, and one with
// substantial engagement. Nothing is sent: Resend is replaced by a stub
// that records the message. Names and addresses are fictional.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import zlib from 'node:zlib';

const sent = [];
vi.mock('resend', () => ({
  Resend: class {
    get emails() { return { send: async (msg) => { sent.push(msg); return { data: { id: 'test' }, error: null }; } }; }
  },
}));

function makeDb(seed) {
  const rowsOf = (name) => Object.entries(seed[name] || {});
  const snap = (rows) => ({ docs: rows.map(([id, d]) => ({ id, data: () => d })), size: rows.length, empty: !rows.length });
  const col = (name) => ({
    doc: (id) => ({ id, async get() { const d = seed[name]?.[id]; return { exists: !!d, id, data: () => d }; } }),
    where() {
      const q = { where: () => q, orderBy: () => q, limit: () => q, async get() { return snap(rowsOf(name)); } };
      return q;
    },
    async get() { return snap(rowsOf(name)); },
  });
  return { collection: col };
}
let db;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => db[p] }) }));

// Text drawn in a pdfkit PDF: inflate each content stream and decode the hex strings of every TJ operator.
function pdfText(buffer) {
  const raw = buffer.toString('latin1');
  const lines = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content;
    try { content = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { content = m[1]; }
    for (const tj of content.matchAll(/\[([^\]]*)\]\s*TJ/g)) {
      lines.push([...tj[1].matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => Buffer.from(h[1], 'hex').toString('latin1')).join(''));
    }
  }
  return lines.join('\n');
}

const ts = (iso) => ({ _seconds: Math.floor(new Date(iso).getTime() / 1000) });
const day = (n) => ts(new Date(Date.UTC(2026, 9, 5) + n * 86400000).toISOString()); // from Mon 5 Oct 2026

// Three campaigns: none, a couple, substantial.
function campaignSeeds() {
  const none = {
    properties: { p0: { title: '3 Example Court', formattedAddress: '3 Example Court, Robina QLD 4226', stats: { views: 14 } } },
    offers: {},
    likes: {},
    users: {},
  };

  const small = {
    properties: { p1: { title: '12 Sample Street', formattedAddress: '12 Sample Street, Mermaid Beach QLD 4218', price: '1,250,000', stats: { views: 63 } } },
    offers: {
      a1: { propertyId: 'p1', type: 'opinion', serious: false, offerAmount: 1180000, sessionId: 's1', createdAt: day(1) },
      a2: { propertyId: 'p1', type: 'opinion', serious: false, offerAmount: 1300000, sessionId: 's2', createdAt: day(2) },
      r1: { propertyId: 'p1', type: 'opinion', serious: true, buyerName: 'Alex Example', buyerEmail: 'alex@example.com', buyerPhone: '0400 111 222', buyerType: 'pre_approval', seriousnessLevel: 'very_interested', createdAt: day(2) },
    },
    likes: { l1: { propertyId: 'p1' }, l2: { propertyId: 'p1' } },
    users: {},
  };

  const offers = {};
  for (let i = 0; i < 30; i++) {
    offers[`o${i}`] = {
      propertyId: 'p2', type: 'opinion', serious: false,
      offerAmount: 1500000 + ((i * 37000) % 400000),
      sessionId: `s${i}`, createdAt: day(Math.floor(i / 6) * 7 + (i % 6)),
      isFirstHomeBuyer: i % 7 === 0, isInvestor: i % 5 === 0,
    };
  }
  for (let i = 0; i < 4; i++) {
    offers[`r${i}`] = { propertyId: 'p2', type: 'opinion', serious: true, buyerName: `Buyer ${i + 1}`, buyerEmail: `buyer${i + 1}@example.com`, buyerType: 'cash', seriousnessLevel: 'ready_to_buy', createdAt: day(3 + i * 7) };
  }
  const likes = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`l${i}`, { propertyId: 'p2' }]));
  const substantial = {
    properties: { p2: { title: '8 Specimen Parade', formattedAddress: '8 Specimen Parade, Broadbeach Waters QLD 4218', price: '1,650,000', stats: { views: 640 } } },
    offers, likes, users: {},
  };

  return { none: ['p0', none], small: ['p1', small], substantial: ['p2', substantial] };
}

beforeEach(() => {
  sent.length = 0;
  process.env.RESEND_API_KEY = 're_test_stub';
  vi.stubGlobal('fetch', async () => ({ ok: false })); // the PDF logo fetch: skipped offline
});
afterEach(() => vi.unstubAllGlobals());

describe('vendor Send Report: no Confidence Score in the email or the PDF', () => {
  it.each(Object.entries(campaignSeeds()))('%s campaign', async (name, [pid, seed]) => {
    db = makeDb(seed);
    const { gatherReport } = await import('../../src/app/api/services/reportService');
    await gatherReport('vendor@example.com', pid, 'Pat');

    expect(sent).toHaveLength(1);
    const { html, attachments } = sent[0];
    const text = pdfText(attachments[0].content);

    // Gone everywhere: the label, the Low / Medium / High rating, any confidence wording.
    expect(html).not.toMatch(/confidence/i);
    expect(text).not.toMatch(/confidence/i);
    expect(html).not.toMatch(/>\s*(Low|Medium|High)\s*</);
    for (const rating of ['Low', 'Medium', 'High']) expect(text.split('\n')).not.toContain(rating);

    // Everything else is still there (the extractor is proven by finding these).
    for (const s of ['Engagement Overview', 'Median Price Opinions', 'Buyer Breakdown']) expect(html).toContain(s);
    for (const s of ['Engagement Overview', 'Price Intelligence', 'Serious Buyers', 'Passive Buyers', 'Combined']) expect(text).toContain(s);
    const views = seed.properties[pid].stats.views;
    expect(html).toContain(`>${views}</div>`);
    expect(text).toContain(`Total Views: ${views}`);

    if (name === 'none') {
      expect(html).not.toContain('Price Distribution</h3>');
      expect(text).not.toContain('Listing Price');
    } else {
      for (const s of ['Price Distribution', 'Listing Price', 'Combined Median', 'Serious Buyer Details']) expect(html).toContain(s);
      for (const s of ['Listing Price', 'Listing vs Median Comparison', 'Price Range', 'Serious Buyer Details']) expect(text).toContain(s);
    }
    if (name === 'substantial') {
      expect(html).toContain('Opinion Timeline');
      expect(text).toContain('Price Opinion Timeline (weekly median)');
      // Sections after the Price Intelligence table start at the left margin again, so this line is not squeezed
      // into the Median Price column and wrapped.
      expect(text).toMatch(/^First Home Buyers: \d+ +Investors: \d+$/m);
    }
  });

  it('the report service no longer works out a confidence rating at all', () => {
    const src = fs.readFileSync(new URL('../../src/app/api/services/reportService.js', import.meta.url), 'utf8');
    expect(src).not.toMatch(/confidence/i);
  });
});

describe('daily Market Health Report: no data confidence level or score', () => {
  it('drops the confidence line and summary caveat but keeps the scores and data warnings', async () => {
    const now = new Date();
    db = makeDb({
      settings: { invoicing: { marketReportRecipients: ['ops@example.com'] } },
      users: {},
      properties: { p1: { active: true, visibility: true, price: '900000', createdAt: { seconds: now.getTime() / 1000 } } },
      offers: { o1: { propertyId: 'p1', type: 'opinion', offerAmount: 880000, createdAt: { seconds: now.getTime() / 1000 } } },
      likes: {},
      propertyEngagement: {},
    });
    process.env.CRON_SECRET = 'test-cron-secret';
    const { GET } = await import('../../src/app/api/cron/market-report/route.js');
    const res = await GET(new Request('https://premarket.homes/api/cron/market-report', { headers: { authorization: 'Bearer test-cron-secret' } }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).not.toHaveProperty('confidence'); // also shown in the admin Cron Jobs panel
    expect(sent).toHaveLength(1);
    const { html } = sent[0];
    expect(html).not.toMatch(/confidence/i);
    for (const s of ['Overall Market Health', 'Market Summary', 'PHI Scorecard', 'Data Warnings']) expect(html).toContain(s);
  });
});
