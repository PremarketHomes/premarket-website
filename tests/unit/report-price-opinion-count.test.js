// The PDF report and the vendor "Send Report" email count genuine buyer PRICE OPINIONS only:
//   - a registration without a price is a registered buyer (Serious Buyers), never a price opinion
//   - an older record holding both a price and a registration counts once
//   - an opinion a Premarket administrator excluded never counts
// The campaign dashboard's own rule (utils/opinionRecords.countsAsOpinion) is deliberately unchanged.
// Nothing is sent: Resend is replaced by a stub that records the message. Names and addresses are fictional.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
const opinionsTile = (html) => html.match(/>(\d+)<\/div>\s*<div[^>]*>Opinions<\/div>/)?.[1];

// One campaign with every kind of record.
const mixed = () => ({
  properties: { p1: { title: '5 Example Avenue', formattedAddress: '5 Example Avenue, Robina QLD 4226', price: '1,000,000', stats: { views: 120 } } },
  offers: {
    // three anonymous price opinions (since the opinion / registration split)
    a1: { propertyId: 'p1', type: 'opinion', offerAmount: 900000, sessionId: 's1', createdAt: ts('2026-11-20T01:00:00Z') },
    a2: { propertyId: 'p1', type: 'opinion', offerAmount: 980000, sessionId: 's2', createdAt: ts('2026-11-21T01:00:00Z') },
    a3: { propertyId: 'p1', type: 'opinion', offerAmount: 1100000, sessionId: 's3', createdAt: ts('2026-11-22T01:00:00Z') },
    // a registration stored on its own: no price
    r1: { propertyId: 'p1', type: 'opinion', serious: true, buyerName: 'Alex Example', buyerEmail: 'alex@example.com', buyerPhone: '0400 111 222', createdAt: ts('2026-11-23T01:00:00Z') },
    // an older record holding BOTH a price and a registration: one price opinion, one registered buyer
    h1: { propertyId: 'p1', type: 'opinion', serious: true, offerAmount: 1035000, sessionId: 's4', buyerName: 'Sam Example', buyerEmail: 'sam@example.com', createdAt: ts('2026-10-25T01:00:00Z') },
    // an older registration WITHOUT a price (it carries the browser's session id): a registered buyer, not a price opinion
    h2: { propertyId: 'p1', type: 'opinion', serious: true, sessionId: 's5', visitorId: 'v5', buyerName: 'Jo Example', buyerEmail: 'jo@example.com', createdAt: ts('2026-10-26T01:00:00Z') },
    // excluded by a Premarket administrator
    x1: { propertyId: 'p1', type: 'opinion', offerAmount: 750000, sessionId: 's6', reportExclusion: { excluded: true, reason: 'test' }, createdAt: ts('2026-11-24T01:00:00Z') },
  },
  likes: {},
  users: {},
});

beforeEach(() => {
  sent.length = 0;
  process.env.RESEND_API_KEY = 're_test_stub';
  vi.stubGlobal('fetch', async () => ({ ok: false })); // the PDF logo fetch: skipped offline
});
afterEach(() => vi.unstubAllGlobals());

describe('report "Price Opinions": genuine price opinions only', () => {
  it('counts price opinions once each, never registrations without a price or excluded opinions', async () => {
    db = makeDb(mixed());
    const { buildReport } = await import('../../src/app/api/services/reportService');
    const r = await buildReport('p1');
    expect(r.priceOpinionCount).toBe(4); // a1, a2, a3 and the older combined record h1 (once)
    expect(r.seriousCount).toBe(3); // r1, h1, h2: registered buyers, unchanged
    expect(r.combinedMedian).toBe(1007500); // from the same four prices: 900K, 980K, 1.035M, 1.1M
  });

  it('the PDF and the Send Report email show that count, with the layout and other figures unchanged', async () => {
    db = makeDb(mixed());
    const { gatherReport } = await import('../../src/app/api/services/reportService');
    await gatherReport('vendor@example.com', 'p1', 'Pat');
    expect(sent).toHaveLength(1);
    const { html, attachments } = sent[0];
    const text = pdfText(attachments[0].content);

    expect(text).toContain('Total Views: 120          Price Opinions: 4          Serious Buyers: 3');
    const table = text.split('\n');
    expect(table[table.indexOf('Combined') + 1]).toBe('4'); // Price Intelligence: Combined count
    expect(table[table.indexOf('Combined') + 2]).toBe('$1,007,500');
    expect(opinionsTile(html)).toBe('4');
    // Every section is still there.
    for (const s of ['Engagement Overview', 'Price Intelligence', 'Serious Buyers', 'Passive Buyers', 'Combined', 'Serious Buyer Details']) expect(text).toContain(s);
    for (const s of ['Engagement Overview', 'Median Price Opinions', 'Buyer Breakdown']) expect(html).toContain(s);

    // Anonymity: registered buyers are listed, but never with a price (the combined record's own price included).
    for (const name of ['Alex Example', 'Sam Example', 'Jo Example']) expect(text).toContain(name);
    expect(text).not.toContain('1,035,000');
    expect(html).not.toContain('1,035,000');
  });

  it('a campaign with only a registration shows 0 price opinions and 1 serious buyer', async () => {
    const seed = mixed();
    seed.offers = { r1: seed.offers.r1 };
    db = makeDb(seed);
    const { gatherReport } = await import('../../src/app/api/services/reportService');
    await gatherReport('vendor@example.com', 'p1', 'Pat');
    const text = pdfText(sent[0].attachments[0].content);
    expect(text).toContain('Price Opinions: 0          Serious Buyers: 1');
    expect(opinionsTile(sent[0].html)).toBe('0');
  });

  it('leaves the campaign dashboard’s own counting rule untouched (older registrations still count there)', async () => {
    const { countsAsOpinion } = await import('../../src/app/utils/opinionRecords');
    const { separateOpinions } = await import('../../src/app/api/services/opinionPrivacy');
    const offers = Object.values(mixed().offers);
    expect(countsAsOpinion(mixed().offers.h2)).toBe(true);
    expect(separateOpinions(offers).summary).toMatchObject({ opinions: 5, priceCount: 4, serious: 3 });
  });
});
