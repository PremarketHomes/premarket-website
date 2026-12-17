'use client';

import { useEffect, useId, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight, BadgeCheck, CalendarDays, Check, ChevronDown, CircleDollarSign, MessageSquareText, Ticket, UserPlus,
  Users, Wrench,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { YOURDAY } from '../../utils/events/yourday';
import {
  PUBLIC_EVENT_URL, REGISTER_PATH, TERMS_PATH, AGENT_LOGIN_HREF, LEADERSHIP_LOGIN_HREF, DEMO_LEADERSHIP_PATH, HERO_HEADLINE, HERO_SUBHEAD,
  LEADERSHIP_REPORTING_SUMMARY, sponsorshipView, countriesLabel, placesLabel, keyDatesView, heroOffer, TBC,
} from '../_lib/landing';
import { YourDayHeader, YourDayFooter, YourDayLockup, PoweredByPremarket, btn } from './YourDayChrome';
import { SectionHeading } from './landing/ui';
import HowItWorks from './landing/HowItWorks';
import AuctionBenefits from './landing/AuctionBenefits';
import CaseStudy from './landing/CaseStudy';
import Coaching from './landing/Coaching';
import IncludedServices from './landing/IncludedServices';
import FloatingRegister from './landing/FloatingRegister';

// Entrance motion: CSS only (no JavaScript needed to show the content), and none at all for reduced motion.
// scroll-padding-bottom keeps focused or linked-to content clear of the floating registration button.
const PAGE_CSS = `
html { scroll-padding-bottom: 6rem; }
@keyframes yd-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: no-preference) {
  .yd-rise { animation: yd-rise .8s cubic-bezier(.2,.7,.2,1) both; }
  .yd-d1 { animation-delay: .06s; } .yd-d2 { animation-delay: .14s; } .yd-d3 { animation-delay: .22s; } .yd-d4 { animation-delay: .32s; }
}`;

/**
 * Live event (status, availability, dates, next webinar) from the public route. Absent (404 while being built,
 * offline, error): null, and the page shows no live figures at all.
 */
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

/**
 * `presentation`: the event is still a private presentation ('draft' or 'preview', decided on the server). The page
 * says so, and the leadership buttons open the leadership dashboard demonstration (synthetic data) instead of sign-in.
 */
export default function YourDayLanding({ presentation = false }) {
  const live = useLiveEvent();
  const leadership = presentation
    ? { href: DEMO_LEADERSHIP_PATH, label: 'Leadership dashboard demo' }
    : { href: LEADERSHIP_LOGIN_HREF, label: 'Leadership Login' };
  const { user } = useAuth();
  const view = sponsorshipView(YOURDAY, live);
  const offer = heroOffer(view);
  const places = placesLabel(live, view.cap);
  const dates = keyDatesView(YOURDAY, live);
  const countries = countriesLabel(view.countries);
  const statusPill = live && STATUS_PILL[live.status];
  // Both logins go through the branded sign-in, which sends a signed-in account to its own Your Day home.
  const agentLabel = user ? 'My Your Day dashboard' : 'Agent Login';

  return (
    <>
      <style>{PAGE_CSS}</style>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-(--yd-navy)">
        Skip to content
      </a>
      <YourDayHeader>
        <Link href={AGENT_LOGIN_HREF} className={`${btn.headerLink} inline-flex`} data-testid="yd-header-sign-in">{user ? 'My dashboard' : 'Agent Login'}</Link>
        <Link href={leadership.href} className={`${btn.headerLink} hidden md:inline-flex`} data-testid="yd-header-leadership">{leadership.label}</Link>
        <Link href={REGISTER_PATH} className={btn.headerCta}>Register</Link>
      </YourDayHeader>

      {presentation && (
        <div role="note" className="border-b border-(--yd-gold)/40 bg-[#fbf6e6] text-(--yd-navy)" data-testid="yd-presentation-band">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="leading-snug">
              <span className="font-semibold">Private presentation.</span> Prepared for Harcourts leadership&rsquo;s review. Registration
              has not opened and no agent can take part until Harcourts approves the partnership.
            </p>
            <Link href={DEMO_LEADERSHIP_PATH} className="inline-flex shrink-0 items-center gap-1.5 font-semibold underline decoration-1 underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--yd-navy) rounded-sm">
              Explore the leadership dashboard demo <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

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
              style={{ background: 'linear-gradient(90deg, #001f49 0%, #001f49 38%, rgba(0,31,73,.8) 60%, rgba(0,31,73,.3) 100%)' }}
            />
            <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-(--yd-navy) to-transparent" />
          </div>

          <div className="mx-auto max-w-6xl px-5 pt-12 pb-12 sm:pt-16 lg:pt-20 lg:pb-16">
            <div className="max-w-3xl">
              {/* As on the HPH office landing pages: the partner leads, "Powered by Premarket" beside it. */}
              <div className="yd-rise flex flex-wrap items-center gap-x-4 gap-y-3">
                <p className="inline-flex items-center gap-2.5 rounded-full border border-white/20 bg-white/[0.06] px-3.5 py-1.5 text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-white/90 sm:text-xs">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-(--yd-gold)" />
                  A proposed national partnership
                </p>
                <PoweredByPremarket logoClassName="h-4 sm:h-[1.1rem]" />
              </div>

              <h1 id="yd-hero-title" className="yd-rise yd-d1 mt-8 text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.04em] sm:text-7xl lg:text-[5.4rem]">
                {/* "Your Day." / "Your Buyers." / "Your Advantage.", one per line, the middle one in Harcourts blue. */}
                {HERO_HEADLINE.split(/(?<=\.)\s+/).map((phrase, i) => (
                  <span key={phrase}>{i > 0 && ' '}<span className={`block ${i === 1 ? 'text-(--yd-blue)' : ''}`}>{phrase}</span></span>
                ))}
              </h1>

              <p className="yd-rise yd-d2 mt-7 max-w-2xl text-xl font-medium leading-snug text-white sm:text-2xl" data-testid="yd-hero-subhead">
                {HERO_SUBHEAD}
              </p>

              {/* The sponsorship: the approximate headline figure, with the exact calculation right beneath it. */}
              <div className="yd-rise yd-d2 mt-8 max-w-2xl border-l-2 border-(--yd-blue) pl-5" data-testid="yd-hero-offer">
                <p className="text-base font-semibold text-white sm:text-lg">{offer.campaigns}</p>
                <p className="mt-2 leading-snug text-white/90">
                  {view.headline.approximate && <span data-testid="yd-headline-approx">Approximately </span>}
                  <span data-testid="yd-headline-amount" className="text-3xl font-semibold tracking-[-0.03em] text-(--yd-blue) sm:text-4xl">{view.headline.amount}</span>{' '}
                  <span>in campaign sponsorship, fully managed by Premarket</span>
                </p>
                <p data-testid="yd-exact-total" className="mt-2 text-sm text-white/75">{offer.exact}</p>
              </div>

              <div data-yd-floating-hide="hero" className="yd-rise yd-d3 mt-9">
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                  <Link href={REGISTER_PATH} className={btn.primary}>
                    Register for Your Day <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link href={AGENT_LOGIN_HREF} className={btn.ghostOnDark}>{agentLabel}</Link>
                  <Link href={leadership.href} className={btn.ghostOnDark} data-testid="yd-hero-leadership">{leadership.label}</Link>
                </div>
                <p className="mt-5 flex items-start gap-2.5 text-[0.95rem] leading-snug text-white/85" data-testid="yd-no-build">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-(--yd-blue)" aria-hidden="true" />
                  <span>You don’t build your own campaigns. Send us the property link and Premarket builds it for you.</span>
                </p>
              </div>

              <p className="yd-rise yd-d3 mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/80" aria-live="polite">
                <span aria-hidden="true" className="relative flex h-2 w-2">
                  {places.live && <span className="absolute inline-flex h-full w-full rounded-full bg-(--yd-blue) opacity-60 motion-safe:animate-ping" />}
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-(--yd-blue)" />
                </span>
                {/* The separator stays with the status, so a wrapped line never starts or ends with a lone "·". */}
                {statusPill && <span className="whitespace-nowrap"><span className="font-semibold text-white">{statusPill}</span><span aria-hidden="true" className="ml-3 text-white/40 max-sm:hidden">·</span></span>}
                <span>{places.text}</span>
              </p>
            </div>

            <dl className="yd-rise yd-d4 mt-12 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/15 bg-white/15 lg:mt-16 lg:grid-cols-4">
              {[
                [String(view.cap), 'Sponsored property campaigns'],
                [view.value, 'Standard value of each campaign'],
                [view.payable, 'Payable by agents, offices or vendors'],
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
                  to {view.cap} Your Day property campaigns for Harcourts agents across {countries}, and run them as a
                  fully managed service.
                </p>
                <p>
                  Each sponsored campaign carries Premarket&rsquo;s standard campaign value of {view.value}, and
                  Premarket covers all of it. There is nothing to pay for the vendor, the agent or the office.
                </p>
                <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-slate-700">
                  <span className="font-semibold text-(--yd-navy)">Exact sponsorship value: {view.total}</span>
                  <span className="block text-sm text-slate-600">{view.calculation}, with {view.payable} payable per sponsored campaign.</span>
                </p>
              </div>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
              {[
                { Icon: Ticket, title: `Up to ${view.cap} sponsored campaigns`, body: `Shared across ${countries}. Each eligible property uses one place when Premarket confirms it.` },
                { Icon: CircleDollarSign, title: `${view.value} standard value each`, body: `${view.total} in campaign sponsorship in total (${view.product}), provided by Premarket.` },
                { Icon: BadgeCheck, title: `${view.payable} payable by agents, offices or vendors`, body: 'Nothing is charged for a sponsored campaign, to anyone, and nothing converts to a paid campaign.' },
                { Icon: Wrench, title: 'Fully managed by Premarket', body: 'Send the property link. Premarket imports the listing, builds the campaign and applies the Your Day branding.' },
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

        <HowItWorks />

        <AuctionBenefits />

        {/* ───────────── Illustrative report ───────────── */}
        <section id="report" aria-labelledby="yd-report" className="scroll-mt-28 bg-white">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-20 sm:py-28 lg:grid-cols-2 lg:gap-20">
            <IllustrativeReport />
            <div>
              <SectionHeading
                id="yd-report"
                eyebrow="Vendor reporting"
                title="A clearer picture for the vendor, before the big day."
              />
              <ul className="mt-8 space-y-6">
                {[
                  { Icon: Users, title: 'Buyer engagement', body: 'How many buyers opened the campaign and responded, gathered while you work your database.' },
                  { Icon: MessageSquareText, title: 'The spread of price opinions', body: 'The lowest, highest and middle of what buyers anonymously suggest, so expectations are discussed on evidence.' },
                  { Icon: UserPlus, title: 'Registered interest', body: 'Buyers who registered interest, kept separate from price opinions, for you to follow up.' },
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

        <CaseStudy />

        <Coaching nextWebinar={live?.nextWebinar ?? null} />

        <IncludedServices view={view} countries={countries} />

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
        <section aria-labelledby="yd-cta" data-yd-floating-hide="cta" className="relative isolate overflow-hidden bg-(--yd-navy) text-white">
          <div aria-hidden="true" className="absolute inset-0 -z-10">
            <Image src="/prototype-homepage/daytime-exterior.jpg" alt="" fill sizes="100vw" className="object-cover" />
            <div className="absolute inset-0 bg-(--yd-navy)/90" />
          </div>
          <div className="mx-auto max-w-3xl px-5 py-20 text-center sm:py-28">
            <YourDayLockup size="lg" />
            <h2 id="yd-cta" className="mt-10 text-[2.2rem] leading-[1.1] font-semibold tracking-[-0.03em] text-balance sm:text-6xl">
              Be part of Your Day 2027.
            </h2>
            <p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-white/85" data-testid="yd-closing-promise">
              You focus on selling. We take care of the technology, campaign creation, coaching and buyer intelligence.
            </p>
            <div className="mt-10 flex flex-col justify-center gap-3 sm:flex-row sm:flex-wrap">
              <Link href={REGISTER_PATH} className={btn.primary}>
                Register for Your Day <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href={AGENT_LOGIN_HREF} className={btn.ghostOnDark}>{agentLabel}</Link>
              <Link href={leadership.href} className={btn.ghostOnDark} data-testid="yd-closing-leadership">{leadership.label}</Link>
            </div>
            <p className="mt-6 text-sm text-white/75">{places.text}</p>
          </div>
        </section>
      </main>

      <YourDayFooter />
      <FloatingRegister live={live} cap={view.cap} />
    </>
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
    'Do I build the campaign myself?',
    'No. Send us the property link from your Your Day dashboard. Premarket imports the listing, prepares the campaign and applies the Your Day branding, and reviews it before anything is published. You then receive your campaign links and QR code, ready to share.',
  ],
  [
    'Can I submit more than one property?',
    `Yes, you can submit several properties. Each eligible property uses one of the ${view.cap} sponsored places, shared across ${countries}, when Premarket confirms it. Registering and activating your account don’t use a place. If every place has been allocated, a property can join the waitlist.`,
  ],
  [
    'What do I confirm when I submit a property?',
    'That you’re authorised to provide the listing content and photography for reuse in the Premarket campaign, and that the vendor has agreed to the property taking part in Your Day.',
  ],
  [
    'What happens after Your Day?',
    'Your sponsored campaigns stay on Premarket, along with their reports. Nothing converts to a paid plan and there are no automatic charges. If you later choose to run a paid Premarket campaign, you’ll be shown its price first and asked to accept it explicitly.',
  ],
  [
    'Are buyer price opinions offers or valuations?',
    'No. A price opinion is a buyer’s anonymous view of what the property is worth. It is not an offer, it doesn’t bind the buyer or the vendor, and it isn’t a valuation, an appraisal or a price guide. Reserves are set by the vendor with their agent, using buyer feedback alongside comparable sales and the agent’s expertise. You remain responsible for the price-indication and auction rules where you sell.',
  ],
  [
    'How is buyer privacy protected?',
    'Buyer identities are never shown alongside the prices they suggest. Price opinions are reported anonymously and buyer registrations are kept as separate records. Harcourts leadership reporting shows totals, never individual buyers or individual price opinions.',
  ],
  [
    'Is New Zealand included?',
    `Yes. Harcourts agents in New Zealand can register on the same basis as agents in Australia, and the ${view.cap} places are shared across ${countries}. The New Zealand participation terms are subject to local legal review.`,
  ],
  [
    'I already use Premarket. Does anything change?',
    'No. Sign in with your existing account and register for Your Day. Your account, office, campaigns and billing arrangements stay exactly as they are. Your Day adds sponsored campaigns; it doesn’t change anything you already have.',
  ],
  [
    'Will Harcourts leadership see my name?',
    `Yes, as part of taking part, and it’s set out in the participation terms you accept. ${LEADERSHIP_REPORTING_SUMMARY}`,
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
