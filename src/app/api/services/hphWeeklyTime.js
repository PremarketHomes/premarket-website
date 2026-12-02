// HPH weekly report: Brisbane clock. Every date decision (is it Thursday 8am? which week is this?) is made in
// Australia/Brisbane time with an explicit time zone, so the server's own time zone (UTC on Vercel) and daylight
// saving elsewhere never matter. Queensland has no daylight saving: Thursday 08:00 Brisbane is always Wednesday
// 22:00 UTC, which is what the Vercel cron schedule uses (see vercel.json).

export const BRISBANE_TZ = 'Australia/Brisbane';
export const DELIVERY_WEEKDAY = 'Thu';
export const DELIVERY_HOUR = 8; // 08:00–08:59 Brisbane: the only hour an automatic delivery may go out
export const FIRST_DELIVERY_DATE = '2026-12-03'; // no automatic delivery before this Thursday
export const EDITION_ONE_DATE = '2026-11-26'; // the approved, manually sent edition 1

const PARTS = new Intl.DateTimeFormat('en-AU', {
  timeZone: BRISBANE_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
});
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** { year, month, day, hour, minute, weekday ('Mon'…'Sun'), dateKey ('YYYY-MM-DD') } in Brisbane time. */
export function brisbaneParts(date = new Date()) {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(date)).map((x) => [x.type, x.value]));
  const hour = Number(p.hour) % 24; // some engines print midnight as 24 under h23
  return {
    year: Number(p.year), month: Number(p.month), day: Number(p.day), hour, minute: Number(p.minute), weekday: p.weekday,
    dateKey: `${p.year}-${p.month}-${p.day}`,
  };
}

/** True only during the delivery hour (Thursday 08:00–08:59 Brisbane). */
export function isDeliveryWindow(date = new Date()) {
  const b = brisbaneParts(date);
  return b.weekday === DELIVERY_WEEKDAY && b.hour === DELIVERY_HOUR;
}

/** 'YYYY-MM-DD' -> '3 December 2026' (the subject line's date). */
export function longDate(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Edition number: edition 1 was 26 Nov 2026; one edition per Thursday since. */
export function editionNumber(dateKey) {
  const days = (Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${EDITION_ONE_DATE}T00:00:00Z`)) / 86400e3;
  return Math.max(1, Math.floor(days / 7) + 1);
}

/** The next scheduled delivery moment (Thursday 08:00 Brisbane) at or after `from`, never before FIRST_DELIVERY_DATE. */
export function nextDeliveryAt(from = new Date()) {
  // Brisbane is a fixed UTC+10: walk forward day by day from the Brisbane date of `from`.
  const start = brisbaneParts(from);
  let t = Date.parse(`${start.dateKey}T08:00:00+10:00`);
  for (let i = 0; i < 15; i += 1, t += 86400e3) {
    const b = brisbaneParts(new Date(t));
    if (b.weekday === DELIVERY_WEEKDAY && b.dateKey >= FIRST_DELIVERY_DATE && t + 3600e3 > new Date(from).getTime()) {
      return new Date(t);
    }
  }
  return null;
}
