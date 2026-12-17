import Link from 'next/link';
import { ArrowRight, Lock } from 'lucide-react';
import { YOURDAY } from '../../utils/events/yourday';
import { YourDayHeader, YourDayFooter, btn } from './YourDayChrome';
import { DEMO_LEADERSHIP_PATH } from '../_lib/landing';

const COPY = {
  register: {
    eyebrow: 'Register',
    title: 'Registration opens once the partnership is approved',
    body: `${YOURDAY.name} is a proposed partnership concept, presented privately for Harcourts' review. No agent can register, and no account is created, until Harcourts approves the partnership and Premarket opens registration.`,
  },
  activate: {
    eyebrow: 'Activate',
    title: 'Workspace activation opens once the partnership is approved',
    body: `${YOURDAY.name} is a proposed partnership concept, presented privately for Harcourts' review. Agent workspaces are activated only after Harcourts approves the partnership and Premarket opens the initiative.`,
  },
};

/**
 * Shown instead of registration or activation while the event is a private presentation ('draft' or 'preview'). Renders
 * no form, so nothing can be submitted and no account can be created from these pages before approval.
 */
export default function PresentationNotice({ kind = 'register' }) {
  const c = COPY[kind] || COPY.register;
  return (
    <>
      <YourDayHeader>
        <Link href={`/${YOURDAY.slug}`} className={`${btn.headerLink} inline-flex`}>About Your Day</Link>
      </YourDayHeader>
      <main id="main" className="bg-slate-50">
        <div className="mx-auto max-w-3xl px-5 py-16 sm:py-24">
          <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-[0_20px_50px_-30px_rgba(0,31,73,0.35)] sm:p-10" data-testid="yd-presentation-notice">
            <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-(--yd-blue-ink)">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" /> {c.eyebrow} · Private presentation
            </p>
            <h1 className="mt-4 text-3xl leading-tight font-semibold tracking-[-0.025em] text-(--yd-navy) text-balance sm:text-4xl">{c.title}</h1>
            <p className="mt-5 text-lg leading-relaxed text-slate-600">{c.body}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href={`/${YOURDAY.slug}`} className={btn.primaryOnLight}>Back to the overview</Link>
              <Link href={DEMO_LEADERSHIP_PATH} className={btn.ghostOnLight}>
                Leadership dashboard demonstration <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </main>
      <YourDayFooter />
    </>
  );
}
