/**
 * Phone helpers shared between client (dashboard mobile-confirmation
 * flow, admin user management) and server (admin routes).
 *
 * Keeping these pure and dep-free so they can be imported anywhere
 * without pulling in Node-only crypto modules.
 */

// A New Zealand national number without its leading 0: mobiles 20/21/22/27/28/29 + 6-8 digits (9-11 digits with the
// 0), landlines 3/4/6/7/9 + 7 digits (Christchurch, Wellington, Hawke's Bay, Hamilton, Auckland...).
const NZ_NATIONAL = /^(?:2[012789]\d{6,8}|[34679]\d{7})$/;

/**
 * A New Zealand number in E.164 (+64...) when it is written with the country code (+64, 0064 or 64), with or without
 * the national 0 after it ("+64 021 ..." is a common way of writing it). Otherwise null.
 */
export function nzE164(input) {
  const s = String(input ?? '').trim().replace(/[\s\-().]/g, '');
  const m = s.match(/^(?:\+|00)?64(\d+)$/);
  if (!m) return null;
  const national = m[1].replace(/^0/, '');
  return NZ_NATIONAL.test(national) ? '+64' + national : null;
}

/**
 * Normalize a phone number to E.164. Defaults to Australian (+61) when a
 * bare local mobile is provided. Returns null if unparseable.
 *
 *   04xxxxxxxx    → +614xxxxxxxx
 *   4xxxxxxxx     → +614xxxxxxxx
 *   614xxxxxxxx   → +614xxxxxxxx
 *   +61412345678  → +61412345678 (pass-through)
 *   00614... (intl dial prefix) → +614...
 *   +64 021 ...   → +6421... (New Zealand written with its national 0)
 *
 * `country: 'NZ'` (explicit; never assumed): New Zealand local numbers too:
 *   021 123 4567  → +64211234567    09 123 4567 → +6491234567    64211234567 → +64211234567
 * Australian formats above are unchanged with or without it (they never overlap with New Zealand ones).
 */
export function normalizeE164(input, { country } = {}) {
  if (!input) return null;
  let s = String(input).trim().replace(/[\s\-().]/g, '');
  if (!s) return null;
  if (s.startsWith('+')) {
    if (/^\+640\d/.test(s)) return nzE164(s) || (/^\+\d{8,15}$/.test(s) ? s : null);
    return /^\+\d{8,15}$/.test(s) ? s : null;
  }
  if (s.startsWith('00')) {
    const rest = s.slice(2);
    return /^\d{8,15}$/.test(rest) ? '+' + rest : null;
  }
  if (String(country ?? '').toUpperCase() === 'NZ') {
    if (/^0\d+$/.test(s) && NZ_NATIONAL.test(s.slice(1))) return '+64' + s.slice(1);
    if (/^64\d+$/.test(s) && nzE164(s)) return nzE164(s);
    if (NZ_NATIONAL.test(s)) return '+64' + s;
  }
  if (/^04\d{8}$/.test(s)) return '+61' + s.slice(1);
  if (/^614\d{8}$/.test(s)) return '+' + s;
  if (/^4\d{8}$/.test(s)) return '+61' + s;
  return null;
}

/**
 * Human-friendly display: wraps the country code so it's visually
 * obvious in UI cards. E.g. "+61412345678" → "+61 412 345 678",
 * "+64211234567" → "+64 21 123 4567", "+6491234567" → "+64 9 123 4567".
 */
export function formatDisplayPhone(e164) {
  const n = normalizeE164(e164) || e164;
  if (typeof n === 'string' && n.startsWith('+64')) return formatNzDisplay(n);
  if (!n || !n.startsWith('+61') || n.length !== 12) return n || '';
  return `+61 ${n.slice(3, 6)} ${n.slice(6, 9)} ${n.slice(9)}`;
}

function formatNzDisplay(n) {
  const nat = n.slice(3);
  if (!NZ_NATIONAL.test(nat)) return n;
  if (nat.startsWith('2')) return nat.length === 10 ? `+64 ${nat.slice(0, 2)} ${nat.slice(2, 6)} ${nat.slice(6)}` : `+64 ${nat.slice(0, 2)} ${nat.slice(2, 5)} ${nat.slice(5)}`;
  return `+64 ${nat[0]} ${nat.slice(1, 4)} ${nat.slice(4)}`;
}

/** A New Zealand number as it is typed (local format, up to 11 digits): "021 123 4567", "09 123 4567". */
export function formatNzPhoneInput(value) {
  const digits = String(value ?? '').replace(/\D/g, '').slice(0, 11);
  const area = digits.startsWith('0') ? (digits[1] === '2' ? 3 : 2) : (digits[0] === '2' ? 2 : 1);
  return [digits.slice(0, area), digits.slice(area, area + 3), digits.slice(area + 3)].filter(Boolean).join(' ');
}

/** The national digits (no leading 0) of a typed New Zealand number, or null when it isn't a valid one. */
export function nzNationalDigits(value) {
  const national = String(value ?? '').replace(/\D/g, '').replace(/^0/, '');
  return NZ_NATIONAL.test(national) ? national : null;
}
