/**
 * Your Day branded authentication journey: pure helpers (no React, no Firebase), unit-tested in
 * tests/unit/yourday-auth.test.js.
 *
 *   Your Day landing ─▶ /yourday/sign-in ─▶ Your Day agent dashboard (or a validated Your Day return path)
 *   Activation email ─▶ /yourday/activate?t=… ─▶ password, photo, terms ─▶ Your Day agent dashboard
 *   "Forgotten your password?" ─▶ /yourday/forgot-password ─▶ email ─▶ /yourday/reset-password?oobCode=… ─▶ dashboard
 *   Sign out inside Your Day ─▶ /yourday   (signing out of the standard Premarket dashboard is unchanged: ─▶ /)
 *
 * Same Firebase Auth accounts and sessions as the rest of Premarket: these are only branded screens and safe redirects.
 */
import { getSafeReturnTo } from '../../utils/safeRedirect';
import { YOURDAY } from '../../utils/events/yourday';

export const LANDING_PATH = `/${YOURDAY.slug}`;
export const SIGN_IN_PATH = `/${YOURDAY.slug}/sign-in`;
export const FORGOT_PATH = `/${YOURDAY.slug}/forgot-password`;
export const RESET_PATH = `/${YOURDAY.slug}/reset-password`;
export const ACTIVATE_PATH = `/${YOURDAY.slug}/activate`;
export const WORKSPACE_PATH = `/dashboard/${YOURDAY.slug}`;
export const LEADERSHIP_PATH = `/dashboard/${YOURDAY.slug}/leadership`;

// Auth pages themselves are never a destination (no loops back into sign-in, activation or recovery).
const AUTH_PAGES = new Set([SIGN_IN_PATH, FORGOT_PATH, RESET_PATH, ACTIVATE_PATH]);

/**
 * A return destination after a Your Day sign-in, or null. On top of getSafeReturnTo (same-origin relative path, no
 * `//`, no `://`, no backslash), it must stay inside Your Day: the landing pages, the agent workspace or the leadership
 * dashboard. Encoded slashes/backslashes and control characters are refused outright, so a value can't be decoded
 * later into something else.
 */
export function safeYourDayReturnTo(raw) {
  if (typeof raw !== 'string' || raw.length > 512) return null;
  if (/%2f|%5c|%00|[\u0000-\u001f\u007f]/i.test(raw)) return null;
  const safe = getSafeReturnTo(raw);
  if (!safe) return null;
  const path = safe.split(/[?#]/)[0];
  if (path.includes('/../') || path.endsWith('/..') || path.includes('/./')) return null;
  if (AUTH_PAGES.has(path) || AUTH_PAGES.has(path.replace(/\/$/, ''))) return null;
  const inside = (base) => path === base || path.startsWith(`${base}/`);
  if (inside(WORKSPACE_PATH) || path === LANDING_PATH || path.startsWith(`${LANDING_PATH}/`)) return safe;
  return null;
}

/** /yourday/sign-in, carrying a validated return path when there is one. */
export function yourDaySignInUrl(returnTo) {
  const safe = safeYourDayReturnTo(returnTo);
  return safe && safe !== WORKSPACE_PATH ? `${SIGN_IN_PATH}?returnTo=${encodeURIComponent(safe)}` : SIGN_IN_PATH;
}

/** Where a successful Your Day sign-in (or activation) goes: the validated return path, else the agent dashboard. */
export function afterSignInDestination(rawReturnTo) {
  return safeYourDayReturnTo(rawReturnTo) || WORKSPACE_PATH;
}

/** True for pages that belong to the Your Day experience (landing pages, workspace, leadership dashboard). */
export function isYourDayPath(pathname) {
  if (typeof pathname !== 'string') return false;
  const p = pathname.split(/[?#]/)[0];
  return p === LANDING_PATH || p.startsWith(`${LANDING_PATH}/`) || p === WORKSPACE_PATH || p.startsWith(`${WORKSPACE_PATH}/`);
}

/** Where signing out leads: the Your Day landing page from inside Your Day; otherwise the standard behaviour (null). */
export function signOutDestination(pathname) {
  return isYourDayPath(pathname) ? LANDING_PATH : null;
}

/** "l•••@harcourts.example": enough for an agent to recognise their address, without spelling it out. */
export function maskEmail(email) {
  const s = String(email || '').trim();
  const at = s.lastIndexOf('@');
  if (at < 1) return '';
  const local = s.slice(0, at);
  return `${local[0]}${'•'.repeat(Math.min(Math.max(local.length - 1, 2), 6))}${s.slice(at)}`;
}

export const MIN_PASSWORD_LENGTH = 8;

/** Plain-English password problems for the new-password forms ({} when fine). */
export function validateNewPassword(password, confirm) {
  const e = {};
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) e.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  else if (password.length > 128) e.password = 'Use 128 characters or fewer.';
  if (!e.password && confirm !== password) e.confirm = 'The two passwords don’t match.';
  return e;
}

/** Firebase password-reset / action-code errors → plain English. */
export function resetErrorCopy(code) {
  switch (code) {
    case 'auth/expired-action-code': return 'This link has expired. Ask for a new one below.';
    case 'auth/invalid-action-code': return 'This link has already been used or isn’t valid. Ask for a new one below.';
    case 'auth/user-disabled': return 'This account can’t be used. Contact Premarket for help.';
    case 'auth/user-not-found': return 'This link isn’t valid any more. Ask for a new one below.';
    case 'auth/weak-password': return 'Choose a stronger password (at least 8 characters).';
    case 'auth/network-request-failed': return 'We couldn’t reach the server. Check your connection and try again.';
    case 'auth/too-many-requests': return 'Too many attempts. Wait a few minutes and try again.';
    default: return 'Something went wrong. Please try again.';
  }
}
