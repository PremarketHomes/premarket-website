/**
 * Who may see an event's pages, by event status (Luke, 17 Dec 2026: one clean public URL, no personal links).
 *
 *   'draft'                  hidden from everyone (every page a 404): the console's "Hide".
 *   'preview'                the PRESENTATION: anyone with the URL sees the landing page, terms and the leadership
 *                            demonstration (synthetic data), without signing in. It is still a proposed partnership:
 *                            registration, activation, applications, submissions, event emails and founder alerts all
 *                            stay closed (isPrivateStatus) until the event is opened.
 *   'open' / 'paused' / 'closed'  the event itself is public (agents can take part while 'open').
 *   'archived'               a 404 for everyone.
 *
 * Search engines never index the pages in any status (noindex headers and metadata, absent from the sitemap).
 */

/** Statuses in which nobody can take part yet (no registration, activation, submissions or event emails). */
export const PRIVATE_STATUSES = Object.freeze(['draft', 'preview']);
export const PUBLIC_STATUSES = Object.freeze(['open', 'paused', 'closed']);
/** The cookie personal presentation links once set (links were withdrawn on 17 Dec 2026; old ones are cleared). */
export const PRESENTATION_COOKIE = 'yd_presentation';

export const isPrivateStatus = (status) => PRIVATE_STATUSES.includes(status);
export const isPublicStatus = (status) => PUBLIC_STATUSES.includes(status);
/** The presentation pages (landing, terms, leadership demonstration) are visible to anyone. */
export const isPresentationStatus = (status) => status === 'preview';

/**
 * The access decision for any page or public route of the event, from its status alone:
 * `{ allowed, private, presentation }`. private = nobody can take part yet; presentation = the proposal is being shown
 * (the pages carry the presentation notices, and the leadership demonstration is available).
 */
export function presentationAccess(status) {
  if (isPresentationStatus(status)) return { allowed: true, private: true, presentation: true };
  if (isPublicStatus(status)) return { allowed: true, private: false, presentation: false };
  return { allowed: false, private: true, presentation: false };
}
