// Report days and weeks in the campaign's own calendar: Brisbane (fixed UTC+10) for Australia, exactly as before;
// Auckland (with daylight saving, via Intl) for New Zealand. NZ daylight saving 2027: ends Sun 4 April 03:00 NZDT
// (back to 02:00 NZST, UTC+12), starts Sun 26 September 02:00 NZST (forward to 03:00 NZDT, UTC+13).
// Australian report output: nz-compat-au-baseline*.test.js (unchanged). Fictional names.
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import zlib from 'node:zlib';

const sent = [];
vi.mock('resend', () => ({ Resend: class { get emails() { return { send: async (msg) => { sent.push(msg); return { data: { id: 't' }, error: null }; } }; } } }));
let db;
vi.mock('../../src/app/firebase/adminApp', () => ({ adminDb: new Proxy({}, { get: (_, p) => db[p] }) }));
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
function pdfText(buffer) {
  const raw = buffer.toString('latin1');
  const lines = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content;
    try { content = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { content = m[1]; }
    for (const tj of content.matchAll(/\[([^\]]*)\]\s*TJ/g)) lines.push([...tj[1].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => Buffer.from(x[1], 'hex').toString('latin1')).join(''));
  }
  return lines.join('\n');
}

const { reportDay, reportWeek, brisbaneDay, separateOpinions } = await import('../../src/app/api/services/opinionPrivacy');
const { timeZoneForCountry, reportDayDate } = await import('../../src/app/utils/campaignCountry');
const { formatReportDay, formatDate } = await import('../../src/app/utils/formatters');
const AKL = { timeZone: 'Pacific/Auckland' };
const ts = (iso) => ({ _seconds: Math.floor(new Date(iso).getTime() / 1000) });

describe('calendar days', () => {
  it('a New Zealand registration at 00:30 NZDT is that New Zealand day (Brisbane would say the day before)', () => {
    const t = '2026-11-30T11:30:00Z'; // Tue 1 Dec 00:30 NZDT, Mon 30 Nov 21:30 Brisbane
    expect(reportDay(t, AKL)).toBe('2026-12-01');
    expect(reportDay(t)).toBe('2026-11-30');
    expect(reportDay(t)).toBe(brisbaneDay(t)); // Australia: the same function as before
    expect(timeZoneForCountry('NZ')).toBe('Pacific/Auckland');
    expect(timeZoneForCountry(undefined)).toBe('Australia/Brisbane');
    expect(timeZoneForCountry('XX')).toBe('Australia/Brisbane');
  });
  it('daylight saving ends (Sun 4 April 2027): midnight moves from UTC+13 to UTC+12', () => {
    expect(reportDay('2027-04-03T10:59:00Z', AKL)).toBe('2027-04-03'); // Sat 23:59 NZDT
    expect(reportDay('2027-04-03T11:30:00Z', AKL)).toBe('2027-04-04'); // Sun 00:30 NZDT
    expect(reportDay('2027-04-04T11:30:00Z', AKL)).toBe('2027-04-04'); // Sun 23:30 NZST (a fixed +13 would say Monday)
    expect(reportDay('2027-04-04T12:30:00Z', AKL)).toBe('2027-04-05'); // Mon 00:30 NZST
  });
  it('daylight saving starts (Sun 26 September 2027): midnight moves from UTC+12 to UTC+13', () => {
    expect(reportDay('2027-09-25T11:30:00Z', AKL)).toBe('2027-09-25'); // Sat 23:30 NZST
    expect(reportDay('2027-09-25T12:30:00Z', AKL)).toBe('2027-09-26'); // Sun 00:30 NZST
    expect(reportDay('2027-09-26T11:30:00Z', AKL)).toBe('2027-09-27'); // Mon 00:30 NZDT (a fixed +12 would say Sunday)
  });
  it('weeks start on the New Zealand Monday', () => {
    expect(reportWeek('2027-04-04T11:30:00Z', AKL)).toBe('2027-03-29'); // Sun 23:30 NZST: previous week
    expect(reportWeek('2027-04-04T12:30:00Z', AKL)).toBe('2027-04-05'); // Mon 00:30 NZST
    expect(reportWeek('2027-04-04T12:30:00Z')).toBe('2027-03-29'); // Brisbane: still Sunday 22:30
    expect(reportWeek(null, AKL)).toBeNull();
  });
});

describe('separateOpinions by campaign country', () => {
  const docs = [
    { id: 'r1', type: 'opinion', serious: true, buyerName: 'Aroha Example', createdAt: '2026-11-30T11:30:00Z' },
    { id: 'a1', type: 'opinion', offerAmount: 900000, createdAt: '2027-04-04T11:30:00Z' },
    { id: 'a2', type: 'opinion', offerAmount: 950000, createdAt: '2027-04-04T12:30:00Z' },
    { id: 'a3', type: 'opinion', offerAmount: 990000, createdAt: '2027-04-05T01:00:00Z' },
  ];
  it('New Zealand: Auckland days and weeks', () => {
    const r = separateOpinions(docs, { country: 'NZ' });
    expect(r.registrations[0].registeredOn).toBe('2026-12-01');
    expect(r.summary.weekly).toEqual([{ weekOf: '2027-03-29', count: 1, median: null }, { weekOf: '2027-04-05', count: 2, median: null }]);
  });
  it('Australia (absent, or AU): Brisbane days and weeks, identical to no country at all', () => {
    const none = separateOpinions(docs);
    expect(none.registrations[0].registeredOn).toBe('2026-11-30');
    expect(none.summary.weekly).toEqual([{ weekOf: '2027-03-29', count: 2, median: null }, { weekOf: '2027-04-05', count: 1, median: null }]);
    expect(separateOpinions(docs, { country: 'AU' })).toEqual(none);
  });
});

describe('showing a report day', () => {
  let tz;
  beforeAll(() => { tz = process.env.TZ; });
  afterAll(() => { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; });
  it.each(['UTC', 'Pacific/Auckland', 'America/Los_Angeles', 'Australia/Perth'])('New Zealand: the same calendar day for a viewer in %s', (zone) => {
    process.env.TZ = zone;
    expect(formatReportDay('2027-04-04', 'NZ')).toBe('4 Apr 2027');
    expect(formatReportDay('2026-12-01', 'NZ')).toBe('1 Dec 2026');
  });
  it.each(['UTC', 'Australia/Brisbane', 'Pacific/Auckland'])('Australia: exactly the previous expression (viewer in %s)', (zone) => {
    process.env.TZ = zone;
    expect(formatReportDay('2026-11-10')).toBe(formatDate('2026-11-10T00:00:00+10:00'));
    expect(formatReportDay('2026-11-10', 'AU')).toBe(formatDate('2026-11-10T00:00:00+10:00'));
    expect(reportDayDate('2026-11-10', 'AU').getTime()).toBe(new Date('2026-11-10T00:00:00+10:00').getTime());
  });
});

describe('vendor report (PDF + email) for a New Zealand campaign', () => {
  let tz;
  beforeAll(() => { tz = process.env.TZ; process.env.TZ = 'UTC'; });
  afterAll(() => { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; });
  beforeEach(() => { sent.length = 0; process.env.RESEND_API_KEY = 're_test_stub'; vi.stubGlobal('fetch', async () => ({ ok: false })); });
  afterEach(() => vi.unstubAllGlobals());

  it('registration days and week labels are New Zealand days, shown as those days on a UTC server', async () => {
    db = makeDb({
      properties: { nz1: { title: '12 Example Street', formattedAddress: '12 Example Street, Ponsonby, Auckland 1011, New Zealand', address: 'Ponsonby, Auckland, New Zealand', price: '1250000', country: 'NZ', currency: 'NZD', stats: { views: 10 } } },
      offers: {
        r1: { propertyId: 'nz1', type: 'opinion', serious: true, buyerName: 'Aroha Example', buyerEmail: 'aroha@example.com', createdAt: ts('2026-11-30T11:30:00Z') }, // Tue 1 Dec 00:30 NZDT
        a1: { propertyId: 'nz1', type: 'opinion', offerAmount: 1200000, createdAt: ts('2027-04-04T12:30:00Z') }, // Mon 5 Apr 00:30 NZST
        a2: { propertyId: 'nz1', type: 'opinion', offerAmount: 1250000, createdAt: ts('2027-04-05T01:00:00Z') },
        a3: { propertyId: 'nz1', type: 'opinion', offerAmount: 1300000, createdAt: ts('2027-04-06T01:00:00Z') },
        a4: { propertyId: 'nz1', type: 'opinion', offerAmount: 1100000, createdAt: ts('2027-04-04T11:30:00Z') }, // Sun 4 Apr 23:30 NZST
      },
      likes: {}, users: {},
    });
    const { buildReport, gatherReport } = await import('../../src/app/api/services/reportService');
    const r = await buildReport('nz1');
    expect(r.seriousBuyerDetails.map((b) => b.registeredOn)).toEqual(['2026-12-01']);
    expect(r.weekly).toEqual([{ weekOf: '2027-03-29', count: 1, median: null }, { weekOf: '2027-04-05', count: 3, median: 1250000 }]);
    await gatherReport('vendor@example.com', 'nz1', 'Pat');
    const { html, attachments } = sent[0];
    expect([...html.matchAll(/Registered ([^<]+)</g)].map((m) => m[1])).toEqual(['1 Dec 2026']);
    expect(pdfText(attachments[0].content)).toContain('Registered 1 Dec 2026');
    expect([...html.matchAll(/<td style="padding:8px 12px; color:#1E293B;">(\d+ \w+)<\/td>/g)].map((m) => m[1])).toEqual(['29 Mar', '5 Apr']);
  });
});
