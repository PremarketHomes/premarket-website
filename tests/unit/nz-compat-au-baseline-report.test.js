// The vendor report (PDF + "Send Report" email) for an Australian campaign must stay identical when New Zealand support
// is added: same registration dates, same weekly timeline labels, same money. Recorded from origin/main (a4b027a) BEFORE
// any New Zealand change. The server's time zone is pinned to UTC (as on Vercel) so the dates are deterministic.
// Nothing is sent: Resend is replaced by a stub that records the message. Fictional names and addresses.
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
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
    where() { const q = { where: () => q, orderBy: () => q, limit: () => q, async get() { return snap(rowsOf(name)); } }; return q; },
    async get() { return snap(rowsOf(name)); },
  });
  return { collection: col };
}
let db;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => db[p] }) }));

function pdfText(buffer) {
  const raw = buffer.toString('latin1');
  const lines = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content;
    try { content = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { content = m[1]; }
    for (const tj of content.matchAll(/\[([^\]]*)\]\s*TJ/g)) {
      lines.push([...tj[1].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => Buffer.from(x[1], 'hex').toString('latin1')).join(''));
    }
  }
  return lines.join('\n');
}
const ts = (iso) => ({ _seconds: Math.floor(new Date(iso).getTime() / 1000) });

// Opinions straddling Brisbane midnights and week boundaries.
const auSeed = (property = {}) => ({
  properties: { p1: { title: '5 Example Avenue', formattedAddress: '5 Example Avenue, Testville QLD 4226, Australia', address: 'Testville QLD Australia', price: '1000000', stats: { views: 42 }, ...property } },
  offers: {
    a1: { propertyId: 'p1', type: 'opinion', offerAmount: 900000, createdAt: ts('2026-11-08T13:30:00Z') }, // Sun 8 Nov 23:30 Brisbane
    a2: { propertyId: 'p1', type: 'opinion', offerAmount: 950000, createdAt: ts('2026-11-08T14:30:00Z') }, // Mon 9 Nov 00:30 Brisbane
    a3: { propertyId: 'p1', type: 'opinion', offerAmount: 1000000, createdAt: ts('2026-11-10T01:00:00Z') },
    a4: { propertyId: 'p1', type: 'opinion', offerAmount: 1050000, createdAt: ts('2026-11-11T01:00:00Z') },
    a5: { propertyId: 'p1', type: 'opinion', offerAmount: 1100000, createdAt: ts('2026-11-16T01:00:00Z') },
    a6: { propertyId: 'p1', type: 'opinion', offerAmount: 1150000, createdAt: ts('2026-11-17T01:00:00Z') },
    a7: { propertyId: 'p1', type: 'opinion', offerAmount: 1200000, createdAt: ts('2026-11-18T01:00:00Z') },
    r1: { propertyId: 'p1', type: 'opinion', serious: true, buyerName: 'Alex Example', buyerEmail: 'alex@example.com', createdAt: ts('2026-11-09T14:30:00Z') }, // Tue 10 Nov 00:30 Brisbane
    r2: { propertyId: 'p1', type: 'opinion', serious: true, buyerName: 'Sam Example', buyerEmail: 'sam@example.com', createdAt: ts('2026-11-09T13:30:00Z') }, // Mon 9 Nov 23:30 Brisbane
  },
  likes: {},
  users: {},
});

let tz;
beforeAll(() => { tz = process.env.TZ; process.env.TZ = 'UTC'; });
afterAll(() => { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; });
beforeEach(() => {
  sent.length = 0;
  process.env.RESEND_API_KEY = 're_test_stub';
  vi.stubGlobal('fetch', async () => ({ ok: false })); // the PDF logo fetch: skipped offline
});
afterEach(() => vi.unstubAllGlobals());

describe('AU vendor report: unchanged', () => {
  it('report data: Brisbane registration days and weeks', async () => {
    db = makeDb(auSeed());
    const { buildReport } = await import('../../src/app/api/services/reportService');
    const r = await buildReport('p1');
    expect(r.seriousBuyerDetails.map((b) => b.registeredOn)).toEqual(['2026-11-10', '2026-11-09']);
    expect(r.weekly).toEqual([
      { weekOf: '2026-11-02', count: 1, median: null },
      { weekOf: '2026-11-09', count: 3, median: 1000000 },
      { weekOf: '2026-11-16', count: 3, median: 1150000 },
    ]);
  });
  it('email and PDF: same dates, labels and money', async () => {
    db = makeDb(auSeed());
    const { gatherReport } = await import('../../src/app/api/services/reportService');
    await gatherReport('vendor@example.com', 'p1', 'Pat');
    const { html, attachments } = sent[0];
    const text = pdfText(attachments[0].content);
    // Server time zone UTC (as on Vercel): the AU registration day string is parsed at +10:00 and shown in server time.
    expect([...html.matchAll(/Registered ([^<]+)</g)].map((m) => m[1])).toEqual(['9 Nov 2026', '8 Nov 2026']);
    expect(text.split('\n').filter((l) => l.startsWith('Registered'))).toEqual(['Registered 9 Nov 2026', 'Registered 8 Nov 2026']);
    expect([...html.matchAll(/<td style="padding:8px 12px; color:#1E293B;">(\d+ \w+)<\/td>/g)].map((m) => m[1])).toEqual(['2 Nov', '9 Nov', '16 Nov']);
    expect(html).toContain('$1,000,000');
    expect(html).toContain('$1,050,000');
    expect(text).toContain('$1,050,000');
    expect(html).not.toContain('NZ$');
    expect(text).not.toContain('NZ$');
  });
});
