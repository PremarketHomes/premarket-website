import { Gavel, LayoutTemplate, Link2, QrCode, Send, Sparkles } from 'lucide-react';
import { HOW_IT_WORKS } from '../../_lib/landing';
import { SectionHeading } from './ui';

const ICONS = { activate: Sparkles, link: Link2, build: LayoutTemplate, receive: QrCode, database: Send, auction: Gavel };

/** "How Your Day works": the six steps of the fully managed service. Agents never build a campaign. */
export default function HowItWorks() {
  return (
    <section id="how" aria-labelledby="yd-how" className="scroll-mt-28 bg-white">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            id="yd-how"
            eyebrow="How Your Day works"
            title="Fully managed, from property link to auction day."
            intro="You don’t build campaigns. Send us the property link and Premarket does the rest."
          />
          <p className="max-w-xs border-l-2 border-(--yd-blue) pl-4 text-lg font-semibold leading-snug text-(--yd-navy) lg:mb-1" data-testid="yd-how-promise">
            You focus on selling. We take care of the campaign.
          </p>
        </div>
        <ol className="mt-12 grid gap-px overflow-hidden rounded-3xl border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-3" data-testid="yd-how-steps">
          {HOW_IT_WORKS.map(({ key, title, body }, i) => {
            const Icon = ICONS[key];
            return (
              <li key={key} className="bg-white p-7 sm:p-8">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold tabular-nums text-(--yd-blue-ink)">
                    <span className="sr-only">Step </span>{String(i + 1).padStart(2, '0')}
                  </span>
                  {Icon && <Icon className="h-5 w-5 text-slate-400" aria-hidden="true" />}
                </div>
                <h3 className="mt-6 text-lg font-semibold tracking-[-0.01em] text-(--yd-navy)">{title}</h3>
                <p className="mt-2 leading-relaxed text-slate-600">{body}</p>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
