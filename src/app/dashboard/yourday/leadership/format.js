// Display helpers for the Your Day leadership dashboard. Presentation only: every figure comes from the server payload.
// Money is NOT formatted here: always use formatMoney(amount, currency) from utils/events/yourday.js, in the figure's own
// currency (AUD and NZD are never added together or shown as one number).

export const NAVY = '#001f49';
export const BLUE = '#00aeef';
export const INK = '#0b1b33';

const MINUS = '−';

export const fmtInt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-AU') : '–');

/** Compact count for axis ticks: 950 / 1,200 / 12K. */
export const fmtTick = (n) => {
  if (!Number.isFinite(n)) return '';
  return Math.abs(n) >= 10000 ? `${Math.round(n / 1000)}K` : n.toLocaleString('en-AU');
};

/**
 * Whole-number percentages for shares of one total (0..1 each) that add up to exactly 100, by largest remainder, so a
 * distribution never reads 101% or 99%. Shares that don't sum to 1 (nothing counted yet) are rounded one by one.
 */
export function wholePercents(shares) {
  const vals = shares.map((s) => (Number.isFinite(s) ? s * 100 : 0));
  const total = vals.reduce((a, b) => a + b, 0);
  if (Math.abs(total - 100) > 0.5) return vals.map((v) => Math.round(v));
  const floors = vals.map(Math.floor);
  let short = 100 - floors.reduce((a, b) => a + b, 0);
  vals.map((v, i) => [v - floors[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => {
    if (short > 0) { floors[i] += 1; short -= 1; }
  });
  return floors;
}

/** A 0..1 ratio as a percentage. */
export function fmtPct(ratio, digits = 1) {
  if (!Number.isFinite(ratio)) return '–';
  return `${(ratio * 100).toFixed(digits)}%`;
}

/** A signed percentage gap that is already in percent units (-3.4 -> "−3.4%"). */
export function fmtGap(pct) {
  if (!Number.isFinite(pct)) return '–';
  const v = Math.abs(pct).toFixed(1);
  if (Number(v) === 0) return '0.0%';
  return `${pct < 0 ? MINUS : '+'}${v}%`;
}

/** Plain-English direction of a median gap, for the sentence under the figure. */
export function gapSentence(pct) {
  if (!Number.isFinite(pct)) return '';
  const v = Math.abs(pct).toFixed(1);
  if (Number(v) === 0) return "Buyers' median view sits level with the agent's reference price.";
  return `Buyers' median view sits ${v}% ${pct < 0 ? 'below' : 'above'} the agent's reference price.`;
}

/** "2027-02-08" -> "8 Feb" (a calendar date, so read as UTC to avoid any timezone shift). */
export function fmtDay(ymd, withYear = false) {
  if (!ymd || typeof ymd !== 'string') return '–';
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

/** "Week of 8 Feb" label for a weekStart. */
export const fmtWeek = (ymd) => `w/c ${fmtDay(ymd)}`;

/**
 * Generated-at stamp in the report's timezone (the zone's name is shown beside it). Always an explicit zone, so the
 * server render and the browser agree (timeZoneName can't be combined with dateStyle/timeStyle: Intl throws).
 */
export function fmtStamp(iso, timezone) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  const fmt = (timeZone) => new Intl.DateTimeFormat('en-AU', { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(d);
  try {
    return fmt(timezone || 'Australia/Sydney');
  } catch {
    return fmt('Australia/Sydney');
  }
}

const TZ_NAMES = { 'Australia/Sydney': 'Sydney', 'Pacific/Auckland': 'New Zealand' };
export const tzLabel = (tz) => TZ_NAMES[tz || 'Australia/Sydney'] || (tz || '').replace(/_/g, ' ');

export const COUNTRY_NAME = { AU: 'Australia', NZ: 'New Zealand' };
export const countryName = (c) => COUNTRY_NAME[c] || c;
