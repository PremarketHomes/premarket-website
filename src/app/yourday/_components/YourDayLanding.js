'use client';

import { useEffect, useId, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight, BadgeCheck, CalendarDays, Check, ChevronDown, CircleDollarSign, FileText, Gavel,
  MessageSquareText, Send, ShieldCheck, Ticket, UserCheck, UserPlus, Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { YOURDAY } from '../../utils/events/yourday';
import {
  PUBLIC_EVENT_URL, REGISTER_PATH, TERMS_PATH, sponsorshipView, countriesLabel, placesLabel, keyDatesView, TBC,
} from '../_lib/landing';
import { SIGN_IN_PATH } from '../_lib/auth';
import { YourDayHeader, YourDayFooter, YourDayLockup, btn } from './YourDayChrome';

// The Your Day branded sign-in (never the generic Premarket login page).
const SIGN_IN_URL = SIGN_IN_PATH;

// Entrance motion: CSS only (no JavaScript needed to show the content), and none at all for reduced motion.
const MOTION_CSS = `
@keyframes yd-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: no-preference) {
  .yd-rise { animation: yd-rise .8s cubic-bezier(.2,.7,.2,1) both; }
  .yd-d1 { animation-delay: .06s; } .yd-d2 { animation-delay: .14s; } .yd-d3 { animation-delay: .22s; } .yd-d4 { animation-delay: .32s; }
}`;

/** Live event (places remaining, status, dates) from the public route. Absent (404 while being built, offline): null. */
function useLiveEvent() {
  const [live, setLive] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetch(PUBLIC_EVENT_URL, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d?.event && typeof d.event === 'object') setLive(d.event); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return live;
}

const STATUS_PILL = { open: 'Registration open', preview: 'Registration opening soon', paused: 'Registration paused', closed: 'Registration closed' };

function Eyebrow({ children, dark = false }) {
  return (
    <p className={`text-xs font-semibold uppercase tracking-[0.2em] ${dark ? 'text-(--yd-blue)' : 'text-(--yd-blue-ink)'}`}>{children}</p>
  );
}

function SectionHeading({ id, eyebrow, title, intro, dark = false, center = false }) {
  return (
    <div className={center ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}>
      <Eyebrow dark={dark}>{eyebrow}</Eyebrow>
      <h2 id={id} className={`mt-4 text-[2rem] leading-[1.12] font-semibold tracking-[-0.025em] text-balance sm:text-[2.6rem] ${dark ? 'text-white' : 'text-(--yd-navy)'}`}>
        {title}
      </h2>
      {intro && <p className={`mt-5 text-lg leading-relaxed ${dark ? 'text-white/80' : 'text-slate-600'}`}>{intro}</p>}
    </div>
  );
}

export default function YourDayLanding() {
  const live = useLiveEvent();
  const { user } = useAuth();
  const view = sponsorshipView(YOURDAY, live);
  const places = placesLabel(live, view.cap);
  const dates = keyDatesView(YOURDAY, live);
  const countries = countriesLabel(view.countries);
  const statusPill = live && STATUS_PILL[live.status];

  const secondaryCta = user
    // Through the branded sign-in, which sends a signed-in account to its own Your Day home (activation, workspace or
    // leadership dashboard).
    ? { href: SIGN_IN_URL, label: 'Open my Your Day dashboard' }
    : { href: SIGN_IN_URL, label: 'Already on Premarket? Sign in' };

  return (
    <>
      <style>{MOTION_CSS}</style>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-(--yd-navy)">
        Skip to content
      </a>
      <YourDayHeader>
        <Link href={secondaryCta.href} className={`${btn.headerLink} inline-flex`} data-testid="yd-header-sign-in">{user ? 'My dashboard' : 'Sign in'}</Link>
        <Link href={REGISTER_PATH} className={btn.headerCta}>Register</Link>
      </YourDayHeader>

      <main id="main">
        {/* ───────────── Hero ───────────── */}
        <section aria-labelledby="yd-hero-title" className="relative isolate overflow-hidden bg-(--yd-navy) text-white">
          <div aria-hidden="true" className="absolute inset-0 -z-10">
            <Image
              src="/prototype-homepage/hero-exterior-hd.jpg"
              alt=""
              fill
              priority
              sizes="100vw"
              className="object-cover object-[62%_center] lg:object-[85%_center]"
            />
            <div className="absolute inset-0 bg-(--yd-navy)/85 lg:hidden" />
            <div
              className="absolute inset-0 hidden lg:block"
              style={{ background: 'linear-gradient(90deg, #001f49 0%, #001f49 36%, rgba(0,31,73,.78) 58%, rgba(0,31,73,.28) 100%)' }}
            />
            <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-(--yd-navy) to-transparent" />
          </div>

          <div className="mx-auto max-w-6xl px-5 pt-14 pb-12 sm:pt-20 lg:pt-24 lg:pb-16">
            <div className="max-w-3xl">
              <p className="yd-rise inline-flex items-center gap-2.5 rounded-full border border-white/20 bg-white/[0.06] px-3.5 py-1.5 text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-white/90 sm:text-xs">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-(--yd-gold)" />
                A proposed national partnership
              </p>

              <h1 id="yd-hero-title" className="yd-rise yd-d1 mt-7 font-semibold">
                {view.headline.approximate && (
                  <><span data-testid="yd-headline-approx" className="mb-2 block text-xl font-medium tracking-[-0.01em] text-white/80 sm:text-2xl">Approximately</span>{' '}</>
                )}
                <span data-testid="yd-headline-amount" className="block text-[4.4rem] leading-[0.92] tracking-[-0.05em] text-(--yd-blue) sm:text-[7rem] lg:text-[8.5rem]">
                  {view.headline.amount}
                </span>{' '}
                <span className="mt-4 block text-[1.85rem] leading-[1.12] tracking-[-0.025em] sm:text-5xl">in campaign sponsorship.</span>{' '}
                {/* Wraps only between the two phrases, never inside "Australia and New Zealand". */}
                <span className="mt-1.5 block text-[1.85rem] leading-[1.12] tracking-[-0.025em] text-white/75 sm:text-5xl">
                  <span className="whitespace-nowrap">{view.cap} properties.</span>{' '}
                  <span className="sm:whitespace-nowrap">{countries}.</span>
                </span>
              </h1>

              <p className="yd-rise yd-d2 mt-8 max-w-2xl border-l-2 border-(--yd-blue) pl-5 text-xl font-medium leading-snug text-white sm:text-2xl">
                Better informed vendors. More confident agents. Better prepared for auction day.
              </p>

              <div className="yd-rise yd-d3 mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link href={REGISTER_PATH} className={btn.primary}>
                  Register for Your Day <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link href={secondaryCta.href} className={btn.ghostOnDark}>{secondaryCta.label}</Link>
              </div>

              <p className="yd-rise yd-d3 mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/80" aria-live="polite">
                <span aria-hidden="true" className="relative flex h-2 w-2">
                  {places.live && <span className="absolute inline-flex h-full w-full rounded-full bg-(--yd-blue) opacity-60 motion-safe:animate-ping" />}
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-(--yd-blue)" />
                </span>
                {/* The separator stays with the status, so a wrapped line never starts or ends with a lone "·". */}
                {statusPill && <span className="whitespace-nowrap"><span className="font-semibold text-white">{statusPill}</span><span aria-hidden="true" className="ml-3 text-white/40 max-sm:hidden">·</span></span>}
                <span>{places.text}</span>
              </p>
            </div>

            <dl className="yd-rise yd-d4 mt-14 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/15 bg-white/15 lg:mt-20 lg:grid-cols-4">
              {[
                [String(view.cap), 'Sponsored property campaigns'],
                [view.value, 'Standard value of each campaign'],
                [view.payable, 'To vendors, agents and offices'],
                ['AU + NZ', `Harcourts agents in ${countries}`],
              ].map(([value, label]) => (
                <div key={label} className="flex flex-col-reverse justify-end bg-[#00183a]/90 p-5 backdrop-blur sm:p-6">
                  <dt className="mt-1.5 text-sm leading-snug text-white/75">{label}</dt>
                  <dd className="text-[1.9rem] font-semibold leading-none tracking-[-0.03em] text-white sm:text-4xl">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ───────────── The partnership ───────────── */}
        <section id="partnership" aria-labelledby="yd-partnership" className="scroll-mt-28 bg-white">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 sm:py-28 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-5">
              <SectionHeading id="yd-partnership" eyebrow="The partnership" title="A national campaign sponsorship for Harcourts Your Day." />
              <div className="mt-6 space-y-4 text-lg leading-relaxed text-slate-600">
                <p>
                  Your Day is a proposed partnership between Harcourts and Premarket. Premarket would sponsor up
                  to {view.cap} Your Day property campaigns for Harcourts agents across {countries}.
                </p>
                <p>
                  Each sponsored campaign carries Premarket&rsquo;s standard campaign value of {view.value}, and
                  Premarket covers all of it. There is nothing to pay for the vendor, the agent or the office.
                </p>
                <p data-testid="yd-exact-total" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-slate-700">
                  <span className="font-semibold text-(--yd-navy)">Exact sponsorship value: {view.total}</span>
                  <span className="block text-sm text-slate-600">{view.calculation}, with {view.payable} payable per sponsored campaign.</span>
                </p>
              </div>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
              {[
                { Icon: Ticket, title: `Up to ${view.cap} sponsored campaigns`, body: `Shared across ${countries}, allocated to approved agents while places remain.` },
                { Icon: CircleDollarSign, title: `${view.value} standard value each`, body: `${view.total} in campaign sponsorship in total (${view.product}), provided by Premarket.` },
                { Icon: BadgeCheck, title: `${view.payable} to vendors, agents and offices`, body: 'Nothing is charged for a sponsored campaign, to anyone.' },
                { Icon: UserCheck, title: view.perAgentLimit === 1 ? 'One per agent, initially' : `${view.perAgentLimit} per agent, initially`, body: 'Each approved agent can activate one sponsored campaign to start with.' },
              ].map(({ Icon, title, body }) => (
                <li key={title} className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_1px_0_rgba(15,23,42,0.04)] sm:block sm:p-6">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-(--yd-navy)">
                    <Icon className="h-5 w-5 text-(--yd-blue)" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-lg font-semibold tracking-[-0.01em] text-(--yd-navy) sm:mt-5">{title}</h3>
                    <p className="mt-2 leading-relaxed text-slate-600">{body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ───────────── The auction journey ───────────── */}
        <section id="journey" aria-labelledby="yd-journey" className="scroll-mt-28 bg-slate-50">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
            <SectionHeading
              id="yd-journey"
              eyebrow="The auction journey"
              title="How Premarket supports the road to auction day."
              intro="Premarket gives agents a structured way to hear from buyers before auction day, and gives vendors real buyer feedback to plan around instead of guesswork."
            />
            <ol className="mt-14 grid gap-10 lg:grid-cols-3 lg:gap-8">
              {[
                {
                  phase: 'Before the campaign',
                  Icon: Send,
                  title: 'Activate the buyers you already know',
                  body: 'The agent creates a Premarket campaign for the property and shares it with their existing buyer database by email or SMS. The conversation starts with buyers who are already in the market.',
                  points: ['Uses the agent’s own buyer database', 'Shared by the agent, on the agent’s timing'],
                },
                {
                  phase: 'Pre-market buyer feedback',
                  Icon: MessageSquareText,
                  title: 'Hear what buyers think, anonymously',
                  body: 'Buyers share an anonymous price opinion: what they think the property is worth. Buyers who want to take things further register their interest separately, so the agent knows who to follow up.',
                  points: ['Anonymous price opinions inform vendor conversations', 'Interested buyers register separately'],
                },
                {
                  phase: 'Auction day',
                  Icon: Gavel,
                  title: 'Walk in better prepared',
                  body: 'Ahead of auction day, the agent reviews the campaign report with the vendor: how buyers engaged, the spread of price opinions and who registered interest.',
                  points: ['Campaign report ready before auction day', 'Expectations set on real buyer feedback'],
                },
              ].map(({ phase, Icon, title, body, points }, i, all) => (
                <li key={phase} className="relative flex gap-5 lg:block">
                  <div className="flex flex-col items-center lg:flex-row">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-(--yd-navy) text-white ring-8 ring-slate-50">
                      <Icon className="h-5 w-5 text-(--yd-blue)" aria-hidden="true" />
                    </span>
                    {i < all.length - 1 && (
                      <span aria-hidden="true" className="mt-3 w-0.5 flex-1 rounded-full bg-gradient-to-b from-(--yd-blue) to-(--yd-navy)/15 lg:mt-0 lg:ml-4 lg:h-0.5 lg:w-auto lg:bg-gradient-to-r" />
                    )}
                  </div>
                  <div className="pb-2 lg:mt-7 lg:pr-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-(--yd-blue-ink)">
                      <span className="sr-only">Stage {i + 1}: </span>{phase}
                    </p>
                    <h3 className="mt-2 text-xl font-semibold tracking-[-0.015em] text-(--yd-navy)">{title}</h3>
                    <p className="mt-3 leading-relaxed text-slate-600">{body}</p>
                    <ul className="mt-5 space-y-2.5">
                      {points.map((pt) => (
                        <li key={pt} className="flex gap-2.5 text-[0.95rem] text-slate-700">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-(--yd-blue-ink)" aria-hidden="true" />
                          {pt}
                        </li>
                      ))}
                    </ul>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-14 flex gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:items-center sm:p-7">
              <ShieldCheck className="h-6 w-6 shrink-0 text-(--yd-navy)" aria-hidden="true" />
              <p className="leading-relaxed text-slate-700">
                <strong className="font-semibold text-(--yd-navy)">Price opinions are anonymous feedback.</strong>{' '}
                They are not offers, they don&rsquo;t bind the buyer or the vendor, and they are not valuations or
                appraisals. Buyer identities are never shown alongside the prices they suggest.
              </p>
            </div>
          </div>
        </section>

        {/* ───────────── Illustrative report ───────────── */}
        <section id="report" aria-labelledby="yd-report" className="scroll-mt-28 bg-white">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-20 sm:py-28 lg:grid-cols-2 lg:gap-20">
            <IllustrativeReport />
            <div>
              <SectionHeading
                id="yd-report"
                eyebrow="Before auction day"
                title="A clearer picture for the vendor, before the big day."
              />
              <ul className="mt-8 space-y-6">
                {[
                  { Icon: Users, title: 'Buyer engagement', body: 'How many buyers opened the campaign and responded, gathered while the agent works their database.' },
                  { Icon: MessageSquareText, title: 'The spread of price opinions', body: 'The lowest, highest and middle of what buyers anonymously suggest, so expectations are discussed on evidence.' },
                  { Icon: UserPlus, title: 'Registered interest', body: 'Buyers who registered interest, kept separate from price opinions, for the agent to follow up.' },
                ].map(({ Icon, title, body }) => (
                  <li key={title} className="flex gap-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100">
                      <Icon className="h-5 w-5 text-(--yd-navy)" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="font-semibold text-(--yd-navy)">{title}</h3>
                      <p className="mt-1 leading-relaxed text-slate-600">{body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ───────────── Included + eligibility ───────────── */}
        <section id="details" aria-labelledby="yd-details" className="scroll-mt-28 bg-slate-50">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
            <SectionHeading id="yd-details" eyebrow="The details" title="What’s included, and who can take part." />
            <div className="mt-12 grid gap-6 lg:grid-cols-2">
              <DetailCard
                title="What the sponsorship includes"
                items={[
                  `A Premarket campaign for one property, standard value ${view.value}, sponsored in full`,
                  `${view.payable} payable by the vendor, the agent or the office`,
                  'A campaign link to share with your buyer database by email or SMS',
                  'Anonymous buyer price opinions, with buyer registrations kept separate',
                  'A campaign report to review with your vendor ahead of auction day',
                ]}
              />
              <DetailCard
                title="Who is eligible"
                items={[
                  `Harcourts agents in ${countries}`,
                  'Subject to verification and approval by Premarket',
                  `Places are limited to ${view.cap} sponsored campaigns across both countries`,
                  view.perAgentLimit === 1 ? 'One sponsored campaign per agent, initially' : `${view.perAgentLimit} sponsored campaigns per agent, initially`,
                  'The Your Day participation terms apply',
                ]}
                footer={<Link href={TERMS_PATH} className={btn.textLink}>Read the draft participation terms</Link>}
              />
            </div>
          </div>
        </section>

        {/* ───────────── How to take part ───────────── */}
        <section id="how" aria-labelledby="yd-how" className="scroll-mt-28 bg-white">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
            <SectionHeading id="yd-how" eyebrow="How to take part" title="From registration to auction day, in six steps." />
            <ol className="mt-12 grid gap-px overflow-hidden rounded-3xl border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-3">
              {[
                { Icon: UserPlus, title: 'Register', body: 'Create a Premarket account, or sign in if you already have one, and tell us your Harcourts office.' },
                { Icon: BadgeCheck, title: 'Approval', body: `Premarket checks that you’re a Harcourts agent in ${view.countries.join(' or ')} and confirms your registration.` },
                { Icon: Ticket, title: 'Reserve your sponsored place', body: `Reserve your place from your Your Day dashboard. A reservation is held for ${view.reservationTtlHours} hours.` },
                { Icon: FileText, title: 'Create your campaign', body: 'Add the property and create the campaign. Your reserved place is applied, so nothing is charged.' },
                { Icon: Send, title: 'Share with buyers', body: 'Send the campaign link to your buyer database and invite their anonymous price opinions.' },
                { Icon: Gavel, title: 'Report before auction day', body: 'Review engagement, price opinions and registered interest with your vendor before auction day.' },
              ].map(({ Icon, title, body }, i) => (
                <li key={title} className="bg-white p-7 sm:p-8">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold tabular-nums text-(--yd-blue-ink)">
                      <span className="sr-only">Step </span>{String(i + 1).padStart(2, '0')}
                    </span>
                    <Icon className="h-5 w-5 text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-6 text-lg font-semibold tracking-[-0.01em] text-(--yd-navy)">{title}</h3>
                  <p className="mt-2 leading-relaxed text-slate-600">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ───────────── Key dates ───────────── */}
        <section id="dates" aria-labelledby="yd-dates" className="scroll-mt-28 bg-(--yd-navy) text-white">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:py-24">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <SectionHeading
                id="yd-dates"
                dark
                eyebrow="Key dates"
                title="The Your Day 2027 timeline."
                intro={dates.placeholder ? 'Dates are still being finalised and will be confirmed before registration opens.' : undefined}
              />
              {dates.placeholder && (
                <p className="inline-flex items-center gap-2 self-start rounded-full border border-(--yd-gold)/60 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-(--yd-gold) lg:self-end">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> Dates to be confirmed
                </p>
              )}
            </div>
            <ol className="mt-12 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {dates.rows.map((row, i) => (
                <li
                  key={row.key}
                  className={`rounded-2xl p-5 sm:p-6 ${dates.placeholder ? 'border border-dashed border-white/30' : 'border border-white/15 bg-white/[0.04]'}`}
                >
                  <p className="text-sm font-semibold tabular-nums text-(--yd-blue)">{String(i + 1).padStart(2, '0')}</p>
                  <h3 className="mt-3 min-h-[2.75rem] text-base leading-snug font-semibold sm:mt-4 sm:text-lg lg:min-h-[3.1rem]">{row.label}</h3>
                  <dl className="mt-3 space-y-1">
                    {dates.columns.map((col, c) => (
                      <div key={col.code}>
                        <dt className={dates.columns.length > 1 ? 'text-xs text-white/70' : 'sr-only'}>{col.label}</dt>
                        <dd className={row.values[c] === TBC ? 'text-white/75' : 'text-xl font-semibold'}>{row.values[c]}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ───────────── FAQ ───────────── */}
        <section id="faq" aria-labelledby="yd-faq" className="scroll-mt-28 bg-white">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 sm:py-28 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <SectionHeading id="yd-faq" eyebrow="Questions" title="Common questions." />
              <p className="mt-5 leading-relaxed text-slate-600">
                Something not covered here? Ask when you register, or read the{' '}
                <Link href={TERMS_PATH} className={btn.textLink}>draft participation terms</Link>.
              </p>
            </div>
            <div className="lg:col-span-8">
              <Faq items={faqs(view, countries)} />
            </div>
          </div>
        </section>

        {/* ───────────── Final call to action ───────────── */}
        <section aria-labelledby="yd-cta" className="relative isolate overflow-hidden bg-(--yd-navy) text-white">
          <div aria-hidden="true" className="absolute inset-0 -z-10">
            <Image src="/prototype-homepage/daytime-exterior.jpg" alt="" fill sizes="100vw" className="object-cover" />
            <div className="absolute inset-0 bg-(--yd-navy)/90" />
          </div>
          <div className="mx-auto max-w-3xl px-5 py-20 text-center sm:py-28">
            <YourDayLockup size="lg" />
            <h2 id="yd-cta" className="mt-10 text-[2.2rem] leading-[1.1] font-semibold tracking-[-0.03em] text-balance sm:text-6xl">
              Be part of Your Day 2027.
            </h2>
            <p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-white/85">
              Registration takes a few minutes. Places are limited to {view.cap} sponsored campaigns across {countries}.
            </p>
            <div className="mt-10 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href={REGISTER_PATH} className={btn.primary}>
                Register for Your Day <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href={secondaryCta.href} className={btn.ghostOnDark}>{secondaryCta.label}</Link>
            </div>
            <p className="mt-6 text-sm text-white/75">{places.text}</p>
          </div>
        </section>
      </main>

      <YourDayFooter />
    </>
  );
}

function DetailCard({ title, items, footer }) {
  return (
    <div className="flex flex-col rounded-3xl border border-slate-200 bg-white p-7 sm:p-9">
      <h3 className="text-xl font-semibold tracking-[-0.015em] text-(--yd-navy)">{title}</h3>
      <ul className="mt-6 flex-1 space-y-4">
        {items.map((it) => (
          <li key={it} className="flex gap-3 leading-relaxed text-slate-700">
            <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-(--yd-navy)">
              <Check className="h-3 w-3 text-white" strokeWidth={3} aria-hidden="true" />
            </span>
            {it}
          </li>
        ))}
      </ul>
      {footer && <div className="mt-7 border-t border-slate-100 pt-5">{footer}</div>}
    </div>
  );
}

/** A sample campaign report, drawn in CSS. Every number in it is illustrative and labelled as such. */
function IllustrativeReport() {
  // Positions along the range (lowest to highest), illustrative only. The fifth of nine is the median.
  const dots = [2, 15, 25, 33, 40, 46, 53, 66, 98];
  const median = dots[4];
  return (
    <figure className="relative">
      <div aria-hidden="true" className="absolute -inset-4 -z-10 rounded-[2rem] bg-gradient-to-br from-slate-100 to-white sm:-inset-6" />
      <div className="overflow-hidden rounded-3xl bg-white shadow-[0_30px_60px_-20px_rgba(0,31,73,0.35)] ring-1 ring-slate-200">
        <div className="relative aspect-[16/8]">
          <Image src="/prototype-homepage/interior-living.jpg" alt="" fill sizes="(min-width: 1024px) 560px, 100vw" className="object-cover" />
          <span className="absolute left-4 top-4 rounded-full bg-white px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-(--yd-navy) shadow">
            Illustrative example
          </span>
        </div>
        <div className="p-6 sm:p-7">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">Campaign report · sample</p>
          <p className="mt-1 text-lg font-semibold text-(--yd-navy)">Example property, Example Suburb</p>
          <dl className="mt-5 grid grid-cols-3 gap-3">
            {[['Views', '120'], ['Price opinions', '9'], ['Registered buyers', '2']].map(([k, v]) => (
              <div key={k} className="flex flex-col-reverse rounded-xl bg-slate-50 p-3">
                <dt className="mt-1 text-xs leading-tight text-slate-600">{k}</dt>
                <dd className="text-2xl font-semibold tabular-nums text-(--yd-navy)">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-6">
            <p className="text-sm font-medium text-slate-700">Spread of anonymous price opinions</p>
            <div aria-hidden="true" className="relative mx-1.5 mt-4 h-10">
              <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-(--yd-blue)/35" style={{ left: `${dots[0]}%`, right: `${100 - dots[dots.length - 1]}%` }} />
              {dots.map((d) => (
                <span key={d} className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-(--yd-navy)" style={{ left: `${d}%` }} />
              ))}
              <span className="absolute top-0 bottom-0 w-0.5 -translate-x-1/2 rounded-full bg-(--yd-blue)" style={{ left: `${median}%` }} />
            </div>
            <div aria-hidden="true" className="relative mt-1 h-4 text-xs text-slate-600">
              <span className="absolute left-0">Lowest</span>
              <span className="absolute -translate-x-1/2" style={{ left: `${median}%` }}>Median</span>
              <span className="absolute right-0">Highest</span>
            </div>
            <p className="sr-only">A sample spread of nine anonymous price opinions, from lowest to highest, with the median marked.</p>
          </div>
        </div>
      </div>
      <figcaption className="mt-5 text-sm leading-relaxed text-slate-600">
        Illustrative example only: not real campaign data, and not an indication of the results any campaign will achieve.
      </figcaption>
    </figure>
  );
}

const faqs = (view, countries) => [
  [
    'Is it really $0?',
    `Yes. A sponsored Your Day campaign has a standard value of ${view.value}, and Premarket covers all of it. Nothing is payable by the vendor, the agent or the office for that campaign.`,
  ],
  [
    'What happens after Your Day?',
    'Your sponsored campaign stays on Premarket, along with its report. Nothing converts to a paid plan and there are no automatic charges. If you later choose to run a paid Premarket campaign, you’ll be shown the commercial terms first and asked to accept them explicitly.',
  ],
  [
    'Are buyer price opinions offers?',
    'No. A price opinion is a buyer’s anonymous view of what the property is worth. It is not an offer, it doesn’t bind the buyer or the vendor, and it isn’t a valuation or an appraisal. Buyers who want to take things further register their interest separately, and the agent follows up with them directly.',
  ],
  [
    'How is buyer privacy protected?',
    'Buyer identities are never shown alongside the prices they suggest. Price opinions are reported anonymously and buyer registrations are kept as separate records. Any Harcourts leadership reporting shows totals, never individual buyers or individual price opinions.',
  ],
  [
    'Is New Zealand included?',
    `Yes. Harcourts agents in New Zealand can register on the same basis as agents in Australia, and the ${view.cap} places are shared across ${countries}. The New Zealand participation terms are subject to local legal review.`,
  ],
  [
    'I already use Premarket. Does anything change?',
    'No. Sign in with your existing account and register for Your Day. Your account, office, campaigns and billing arrangements stay exactly as they are. Your Day adds a sponsored campaign; it doesn’t change anything you already have.',
  ],
  [
    'How are places allocated?',
    `Places are limited to ${view.cap} and go to approved agents while they remain. Each approved agent can initially activate one sponsored campaign. A reserved place is held for ${view.reservationTtlHours} hours; if it isn’t used in that time, it’s released for another agent.`,
  ],
  [
    'Will Harcourts leadership see my name?',
    'Only if you choose. When you register there’s an optional box allowing Harcourts leadership to see your name in Your Day leaderboards. It’s unticked unless you tick it, and leaving it unticked doesn’t affect your place.',
  ],
];

/** WAI-ARIA accordion: each question is a heading with a button; closed answers are inert (hidden from all users). */
function Faq({ items }) {
  const [open, setOpen] = useState(-1);
  const base = useId();
  return (
    <div className="divide-y divide-slate-200 border-y border-slate-200">
      {items.map(([q, a], i) => {
        const isOpen = open === i;
        const bid = `${base}-q${i}`;
        const pid = `${base}-a${i}`;
        return (
          <div key={q}>
            <h3>
              <button
                id={bid}
                type="button"
                aria-expanded={isOpen}
                aria-controls={pid}
                onClick={() => setOpen(isOpen ? -1 : i)}
                className="group flex w-full items-center justify-between gap-6 rounded-lg py-5 text-left text-lg font-semibold tracking-[-0.01em] text-(--yd-navy) focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--yd-navy)"
              >
                <span>{q}</span>
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${isOpen ? 'border-(--yd-navy) bg-(--yd-navy) text-white' : 'border-slate-300 text-(--yd-navy) group-hover:border-(--yd-navy)'}`}>
                  <ChevronDown className={`h-4 w-4 transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                </span>
              </button>
            </h3>
            <div
              id={pid}
              role="region"
              aria-labelledby={bid}
              inert={!isOpen}
              className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
            >
              <div className="overflow-hidden">
                <p className="pr-2 pb-6 leading-relaxed text-slate-600 sm:pr-16">{a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
