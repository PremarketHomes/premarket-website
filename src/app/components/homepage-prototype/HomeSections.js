'use client';

import Link from 'next/link';
import Reveal from './Reveal';
import { CAMPAIGN_PRICE_LINE } from '../marketing/pricingCopy';

const playfair = { fontFamily: 'var(--font-playfair, serif)', fontWeight: 600 };

/**
 * Harcourts Property Hub, November–December 2026.
 * These four figures are the only public proof numbers. Do not add others.
 */
const PROOF = [
  { value: '34', label: 'Campaigns run' },
  { value: '169', label: 'Anonymous buyer price opinions' },
  { value: '2,681', label: 'Property views' },
  { value: '28', label: 'Buyer opinions on one property, best campaign' },
];

const STEPS = [
  {
    n: '01',
    title: 'Add your property',
    body: 'On or off market. It takes minutes.',
  },
  {
    n: '02',
    title: 'Send it to your buyers',
    body: 'Your database, your brand, your relationships.',
  },
  {
    n: '03',
    title: 'Get anonymous price opinions',
    body: 'Share the report with your vendor.',
  },
];

const USES = [
  {
    title: 'Listings that haven’t sold yet',
    body: 'When a campaign is quiet, take the price question back to the buyers who already know you.',
  },
  {
    title: 'Appraisals and pre-market',
    body: 'Walk into the vendor conversation with what those buyers would pay, before the listing is public.',
  },
  {
    title: 'Reserve and auction prep',
    body: 'Use anonymous opinions as one input when you set a reserve or brief the vendor before auction day.',
  },
  {
    title: 'Off-market',
    body: 'Send a property that isn’t on the portals. Buyers only see it because you sent them the link.',
  },
];

/**
 * No approved agent quotes exist. This block is built so it can be turned
 * on later, and it stays out of the page until then.
 * Do not set SHOW_AGENT_QUOTES to true, and do not replace the placeholders
 * with invented names or sentences. Publish only quotes that have been
 * approved in writing.
 */
const SHOW_AGENT_QUOTES = false;

const AGENT_QUOTE_PLACEHOLDERS = [
  {
    quote: '[Placeholder — not an approved quote. Do not publish.]',
    name: '[Agent name]',
    office: '[Office]',
  },
  {
    quote: '[Placeholder — not an approved quote. Do not publish.]',
    name: '[Agent name]',
    office: '[Office]',
  },
  {
    quote: '[Placeholder — not an approved quote. Do not publish.]',
    name: '[Agent name]',
    office: '[Office]',
  },
];

function Eyebrow({ children }) {
  return (
    <p className="text-xs uppercase tracking-[0.2em] text-slate-400 font-semibold mb-4">
      {children}
    </p>
  );
}

export function ProofBar() {
  return (
    <section aria-label="Harcourts Property Hub results" className="bg-[#F8F5F0] border-b border-slate-200/80">
      <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <Reveal>
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500 font-semibold mb-2">
            Harcourts Property Hub
          </p>
          <p className="text-sm text-slate-500 mb-8">Nov–Dec 2026</p>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-8">
            {PROOF.map((item) => (
              <div key={item.label}>
                <dt className="text-3xl sm:text-4xl font-semibold tabular-nums text-slate-900 tracking-tight">
                  {item.value}
                </dt>
                <dd className="mt-2 text-sm text-slate-600 leading-snug max-w-[16rem]">{item.label}</dd>
              </div>
            ))}
          </dl>
        </Reveal>
      </div>
    </section>
  );
}

export function HowItWorks() {
  return (
    <section id="how-it-works" className="bg-white py-20 sm:py-28">
      <div className="max-w-6xl mx-auto px-5 sm:px-8">
        <Reveal className="max-w-2xl mb-12 sm:mb-16">
          <Eyebrow>How it works</Eyebrow>
          <h2 className="text-3xl sm:text-4xl text-slate-900 leading-tight" style={playfair}>
            Three steps. Then you have something to show.
          </h2>
        </Reveal>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {STEPS.map((step, i) => (
            <Reveal key={step.n} delay={i * 0.06}>
              <li className="h-full rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
                <p className="text-xs font-semibold tracking-[0.18em] text-[#c64500] mb-4">{step.n}</p>
                <h3 className="text-xl text-slate-900 mb-3" style={playfair}>
                  {step.title}
                </h3>
                <p className="text-slate-600 leading-relaxed">{step.body}</p>
              </li>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function WhereAgentsUseIt() {
  return (
    <section className="bg-[#F8F5F0] py-20 sm:py-28">
      <div className="max-w-6xl mx-auto px-5 sm:px-8">
        <Reveal className="max-w-2xl mb-12 sm:mb-16">
          <Eyebrow>Where agents use it</Eyebrow>
          <h2 className="text-3xl sm:text-4xl text-slate-900 leading-tight" style={playfair}>
            Any property you would otherwise price from opinion alone.
          </h2>
        </Reveal>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {USES.map((item, i) => (
            <Reveal key={item.title} delay={i * 0.05}>
              <li className="h-full rounded-2xl bg-white border border-slate-200/80 p-6 sm:p-8">
                <h3 className="text-lg text-slate-900 mb-2" style={playfair}>
                  {item.title}
                </h3>
                <p className="text-slate-600 leading-relaxed">{item.body}</p>
              </li>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function WhyAnonymous() {
  return (
    <section className="bg-white py-20 sm:py-28">
      <div className="max-w-3xl mx-auto px-5 sm:px-8">
        <Reveal>
          <Eyebrow>Why anonymous matters</Eyebrow>
          <h2 className="text-3xl sm:text-4xl text-slate-900 leading-tight mb-6" style={playfair}>
            A named number starts a negotiation. An anonymous one doesn’t.
          </h2>
          <p className="text-lg text-slate-600 leading-relaxed">
            Asked face to face what they would pay, a buyer hedges. The number sounds like an opening bid.
            An anonymous price opinion has no name on it, so there is nothing to haggle from. You take
            honest numbers into the vendor conversation, and the buyer’s identity stays off the price.
          </p>
        </Reveal>
      </div>
    </section>
  );
}

export function AgentQuotes() {
  if (!SHOW_AGENT_QUOTES) return null;

  return (
    <section className="bg-[#F8F5F0] py-20 sm:py-28" aria-hidden="true">
      <div className="max-w-6xl mx-auto px-5 sm:px-8">
        <Eyebrow>From agents</Eyebrow>
        <ul className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {AGENT_QUOTE_PLACEHOLDERS.map((item, i) => (
            <li key={i} className="rounded-2xl bg-white border border-slate-200 p-6">
              <p className="text-slate-700 leading-relaxed">{item.quote}</p>
              <p className="mt-4 text-sm text-slate-500">
                {item.name}
                <span className="text-slate-300"> · </span>
                {item.office}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function PricingSection() {
  return (
    <section id="pricing" className="bg-white py-20 sm:py-28 border-t border-slate-100">
      <div className="max-w-3xl mx-auto px-5 sm:px-8 text-center">
        <Reveal>
          <Eyebrow>Pricing</Eyebrow>
          <h2 className="text-3xl sm:text-5xl text-slate-900 leading-tight" style={playfair}>
            {CAMPAIGN_PRICE_LINE}
          </h2>
          <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/join"
              className="inline-flex justify-center w-full sm:w-auto px-7 py-3.5 rounded-xl bg-[#e48900] text-white font-semibold hover:opacity-90 transition-opacity"
            >
              Launch a campaign
            </Link>
            <Link
              href="/offices"
              className="inline-flex justify-center w-full sm:w-auto px-7 py-3.5 rounded-xl bg-white border border-slate-300 text-slate-800 font-semibold hover:border-slate-400 transition-colors"
            >
              Book a demo for your office
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
