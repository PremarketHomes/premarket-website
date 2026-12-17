'use client';

import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { HPH_CASE_STUDY, caseStudyView } from '../../_lib/landing';
import { SectionHeading } from './ui';

/**
 * The Harcourts Property Hub launch case study: AGGREGATE FIGURES ONLY (see HPH_CASE_STUDY in _lib/landing.js).
 * No agent names, no leaderboard, no property, vendor or suburb highlights, no HPH logo, no testimonials and no sales or
 * clearance outcomes. "View case study" expands an in-page summary; the case study PDF is never linked or published
 * (it names agents).
 *
 * EXTERNAL USE AWAITS LUKE'S SIGN-OFF on the open case-study decisions. Until then this stays on the gated staging
 * concept only, under the concept notice.
 */
export default function CaseStudy() {
  const cs = caseStudyView(HPH_CASE_STUDY);
  const [open, setOpen] = useState(false);
  const base = useId();
  const panelId = `${base}-summary`;
  const [views, opinions, serious] = ['views', 'opinions', 'serious'].map((k) => cs.stats.find((s) => s.key === k).value);
  const [repeat, conversion, speed] = cs.highlights;

  return (
    <section id="case-study" aria-labelledby="yd-case-study" className="scroll-mt-28 bg-(--yd-navy) text-white">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            id="yd-case-study"
            dark
            eyebrow="Case study"
            title="Real buyer engagement, from a live Harcourts launch."
            intro="Harcourts Property Hub agents began using Premarket in October 2026. These are the aggregate figures from launch to 9 December 2026."
          />
          <p className="inline-flex self-start rounded-full border border-white/25 px-3.5 py-1.5 text-xs font-semibold tracking-[0.04em] text-white/90 lg:self-end" data-testid="yd-case-label">
            {cs.label}
          </p>
        </div>

        <dl className="mt-12 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/15 bg-white/15 sm:grid-cols-3 lg:grid-cols-5" data-testid="yd-case-stats">
          {cs.stats.map((s) => (
            <div key={s.key} className="flex flex-col-reverse justify-end bg-(--yd-navy) p-5 sm:p-6">
              <dt className="mt-1.5 text-sm leading-snug text-white/75">
                {s.label}
                {s.note && <span className="block text-xs text-white/70">({s.note})</span>}
              </dt>
              <dd className="text-[1.9rem] font-semibold leading-none tracking-[-0.03em] tabular-nums sm:text-4xl">{s.value}</dd>
            </div>
          ))}
        </dl>

        <ul className="mt-6 grid gap-4 lg:grid-cols-3" data-testid="yd-case-highlights">
          {cs.highlights.map((h) => (
            <li key={h.key} className="rounded-2xl border border-white/15 bg-white/[0.04] p-6">
              <p className="text-2xl font-semibold tracking-[-0.02em] text-(--yd-blue)">{h.value}</p>
              <p className="mt-1.5 leading-snug text-white/85">{h.label}</p>
            </li>
          ))}
        </ul>

        <div className="mt-8">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex items-center gap-2 rounded-full border border-white/35 px-5 py-2.5 text-sm font-semibold text-white transition hover:border-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {open ? 'Hide case study' : 'View case study'}
            <ChevronDown className={`h-4 w-4 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          <div
            id={panelId}
            role="region"
            aria-label="Case study summary"
            inert={!open}
            className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
          >
            <div className="overflow-hidden">
              <div className="mt-6 max-w-3xl space-y-4 rounded-2xl bg-white p-6 leading-relaxed text-slate-700 sm:p-8" data-testid="yd-case-summary">
                <h3 className="text-xl font-semibold tracking-[-0.015em] text-(--yd-navy)">Summary: {cs.label}</h3>
                <p>
                  Between 22 October and 9 December 2026, {HPH_CASE_STUDY.agents} Harcourts Property Hub agents ran{' '}
                  {HPH_CASE_STUDY.campaigns} Premarket campaigns. Those campaigns recorded {views} property views,{' '}
                  {opinions} anonymous buyer price opinions and {serious} serious buyers, who registered their interest
                  separately from the opinions.
                </p>
                <ul className="list-disc space-y-1.5 pl-5 marker:text-slate-400">
                  <li>{conversion.value} {conversion.label} ({opinions} of {views}).</li>
                  <li>{speed.value} {speed.label}.</li>
                  <li>{repeat.value} {repeat.label}.</li>
                </ul>
                <p>
                  These are engagement figures only. They are not sales results, and they don’t predict how any other
                  campaign will perform.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-8 max-w-4xl text-sm leading-relaxed text-white/70" data-testid="yd-case-method">
          <span className="font-semibold text-white/85">Source and method:</span> {cs.method}
        </p>
      </div>
    </section>
  );
}
