import { CalendarDays, Video } from 'lucide-react';
import { COACHING_TOPICS, nextWebinarView } from '../../_lib/landing';
import { SectionHeading } from './ui';

/**
 * Weekly live coaching webinars: the ten topics, and the next session when the public event names one, shown in the
 * viewer's own time zone. The joining link is never shown here: registered agents get it in their workspace.
 */
export default function Coaching({ nextWebinar = null }) {
  // Rendered on the client after the live event loads, so the viewer's time zone is the browser's.
  const next = nextWebinarView(nextWebinar);
  return (
    <section id="coaching" aria-labelledby="yd-coaching" className="scroll-mt-28 bg-white">
      <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 sm:py-28 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-5">
          <SectionHeading
            id="yd-coaching"
            eyebrow="Weekly live coaching"
            title="Coaching every week, live."
            intro="Premarket runs a live coaching webinar every week for Your Day agents, on getting the most from your database, your campaigns and your buyer feedback."
          />
          <div className="mt-8 rounded-2xl bg-(--yd-navy) p-6 text-white" data-testid="yd-next-webinar">
            {next ? (
              <>
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-(--yd-blue)">
                  <CalendarDays className="h-4 w-4" aria-hidden="true" /> Next webinar
                </p>
                <p className="mt-3 text-lg font-semibold leading-snug">{next.title}</p>
                <p className="mt-1 text-white/85"><time dateTime={next.dateTime}>{next.when}</time></p>
                <p className="mt-1 text-sm text-white/70">{next.zoneLabel}</p>
                <p className="mt-4 text-sm leading-relaxed text-white/75">Registered agents find the joining details in their Your Day dashboard.</p>
              </>
            ) : (
              <>
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-(--yd-blue)">
                  <Video className="h-4 w-4" aria-hidden="true" /> Live, every week
                </p>
                <p className="mt-3 leading-relaxed text-white/85">
                  Webinar times are shared with registered agents in their Your Day dashboard.
                </p>
              </>
            )}
          </div>
        </div>
        <div className="lg:col-span-7">
          <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-slate-600">What the coaching covers</h3>
          <ol className="mt-5 grid gap-3 sm:grid-cols-2" data-testid="yd-coaching-topics">
            {COACHING_TOPICS.map((topic, i) => (
              <li key={topic} className="flex gap-4 rounded-2xl border border-slate-200 p-4">
                <span className="text-sm font-semibold tabular-nums text-(--yd-blue-ink)" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                <span className="font-medium leading-snug text-(--yd-navy)">{topic}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
