import Link from 'next/link';
import { Check } from 'lucide-react';
import { INCLUDED_SERVICES, TERMS_PATH } from '../../_lib/landing';
import { btn } from '../YourDayChrome';
import { SectionHeading } from './ui';

function CheckItem({ children }) {
  return (
    <li className="flex gap-3 leading-relaxed text-slate-700">
      <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-(--yd-navy)">
        <Check className="h-3 w-3 text-white" strokeWidth={3} aria-hidden="true" />
      </span>
      {children}
    </li>
  );
}

/** What every sponsored campaign includes ($0 payable), and who can take part. */
export default function IncludedServices({ view, countries }) {
  return (
    <section id="details" aria-labelledby="yd-details" className="scroll-mt-28 bg-slate-50">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
        <SectionHeading id="yd-details" eyebrow="What’s included" title="Everything included. Nothing to pay." />
        <div className="mt-12 grid gap-6 lg:grid-cols-12">
          <div className="flex flex-col rounded-3xl border border-slate-200 bg-white p-7 sm:p-9 lg:col-span-7">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-100 pb-6">
              <h3 className="text-xl font-semibold tracking-[-0.015em] text-(--yd-navy)">Included in every sponsored campaign</h3>
              <p className="text-right" data-testid="yd-payable">
                <span className="block text-4xl font-semibold tracking-[-0.03em] text-(--yd-navy)">{view.payable}</span>
                <span className="text-sm text-slate-600">payable by agents, offices or vendors</span>
              </p>
            </div>
            <ul className="mt-6 grid gap-x-6 gap-y-3.5 sm:grid-cols-2" data-testid="yd-included">
              {INCLUDED_SERVICES.map((s) => <CheckItem key={s}>{s}</CheckItem>)}
            </ul>
            <p className="mt-7 text-sm leading-relaxed text-slate-600">
              Each sponsored campaign has a standard value of {view.value}, covered in full by Premarket: {view.calculation}{' '}
              in total. Nothing converts to a paid campaign.
            </p>
          </div>
          <div className="flex flex-col rounded-3xl border border-slate-200 bg-white p-7 sm:p-9 lg:col-span-5">
            <h3 className="text-xl font-semibold tracking-[-0.015em] text-(--yd-navy)">Who can take part</h3>
            <ul className="mt-6 flex-1 space-y-4">
              <CheckItem>Harcourts agents in {countries}</CheckItem>
              <CheckItem>Subject to verification and approval by Premarket</CheckItem>
              <CheckItem>You can submit several properties</CheckItem>
              <CheckItem>Each eligible property uses one of the {view.cap} sponsored places, shared across both countries, when Premarket confirms it</CheckItem>
              <CheckItem>Registering and activating your account don’t use a place</CheckItem>
            </ul>
            <div className="mt-7 border-t border-slate-100 pt-5">
              <Link href={TERMS_PATH} className={btn.textLink}>Read the draft participation terms</Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
