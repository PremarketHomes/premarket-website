import { notFound } from 'next/navigation';
import { eventsEnabled } from '../api/services/environmentGuard';
import { YOURDAY } from '../utils/events/yourday';
import { YOURDAY_ROBOTS } from './_lib/meta';
import { yourDayAccess } from './_lib/access';
import { themeStyle } from './_components/YourDayChrome';

// Evaluated on every request, never at build time, so the gate always reflects this deployment's EVENTS_ENABLED and the
// event's current status.
export const dynamic = 'force-dynamic';

// Default for every Your Day page (each page also sets its own): never indexed.
export const metadata = { robots: YOURDAY_ROBOTS };

export const viewport = { themeColor: YOURDAY.brand.navy };

/**
 * Harcourts Your Day 2027: a proposed partnership concept. Every page under /yourday is a 404 unless EVENTS_ENABLED=1
 * and the event is showing ('preview', the presentation: anyone, no sign-in) or public; 'draft' and 'archived' are a 404
 * (_lib/access.js). Each page checks the gate too, so no page depends on this layout alone. Never indexed.
 */
export default async function YourDayLayout({ children }) {
  if (!eventsEnabled()) notFound();
  if (!(await yourDayAccess()).allowed) notFound();
  return (
    <div className="min-h-screen bg-white font-sans text-slate-800 antialiased" style={themeStyle}>
      {children}
    </div>
  );
}
