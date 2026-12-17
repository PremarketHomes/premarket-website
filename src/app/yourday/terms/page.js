import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileWarning } from 'lucide-react';
import { eventsEnabled } from '../../api/services/environmentGuard';
import { YOURDAY } from '../../utils/events/yourday';
import { yourDayMetadata, requestOrigin, DISABLED_METADATA } from '../_lib/meta';
import { sponsorshipView, countriesLabel, REGISTER_PATH } from '../_lib/landing';
import { YourDayHeader, YourDayFooter, btn } from '../_components/YourDayChrome';
import { yourDayAccess } from '../_lib/access';

export const dynamic = 'force-dynamic';

const TERMS_TITLE = 'Your Day 2027 participation terms (draft for legal review)';

export async function generateMetadata() {
  if (!eventsEnabled() || !(await yourDayAccess()).allowed) return DISABLED_METADATA;
  return yourDayMetadata({
    title: 'Participation terms (draft)',
    description: `${TERMS_TITLE}. Not in force. ${YOURDAY.conceptNotice}`,
    origin: requestOrigin(await headers()),
  });
}

/**
 * DRAFT participation terms: a plain-English summary for legal review, not terms anyone has agreed to. Figures come
 * from the event definition so the draft can't drift from the page that links to it.
 *
 * Draft 3 (yourday-2027-draft-3): fully managed service; several properties per agent; a place is used only when
 * Premarket confirms an eligible property (registration and activation use none); the agent's content-rights and vendor
 * confirmation; Premarket review before publication; no automatic paid conversion (explicit price acceptance).
 */
function sections() {
  const v = sponsorshipView(YOURDAY);
  const countries = countriesLabel(v.countries);
  return [
    {
      id: 'status',
      title: 'Status of these terms',
      body: [
        `This is a draft summary prepared for legal review. It is not in force and nobody is bound by it. Your Day is a proposed partnership concept between Harcourts and Premarket, subject to Harcourts approval, and is not a public offer.`,
        `Final terms, if the program proceeds, will be shown to each agent for acceptance when they register or activate a prepared workspace. The version an agent accepts is recorded with their participation (this draft: ${YOURDAY.termsVersion}).`,
      ],
    },
    {
      id: 'scope',
      title: 'Sponsorship scope',
      body: [
        `Premarket proposes to sponsor up to ${v.cap} Your Day property campaigns for Harcourts agents in ${countries}.`,
        `Each sponsored campaign covers Premarket’s standard campaign fee for one property campaign, a standard value of ${v.value}. The sponsorship does not cover any other marketing, advertising or third-party costs connected with the property.`,
        `The total sponsorship value is ${v.total} (${v.calculation}), described in summary material as approximately ${v.headline.amount}. Values are in Australian dollars for agents in both countries.`,
      ],
    },
    {
      id: 'managed',
      title: 'A fully managed service',
      body: [
        'Premarket prepares each participating agent’s Your Day workspace and builds each sponsored campaign for the agent. The agent submits the property’s listing link; Premarket imports the listing, prepares the campaign, applies the Harcourts Your Day branding and provides the campaign links and QR code. Agents do not create sponsored campaigns or configure their branding.',
        'Your Day branding applies only to Your Day campaigns: an agent’s or office’s existing Premarket branding is not changed.',
      ],
    },
    {
      id: 'payable',
      title: `${v.payable} payable`,
      body: [
        `Nothing is payable to Premarket by the agent, the vendor or the agent’s office for a sponsored campaign, and Premarket will not ask for payment details for it.`,
      ],
    },
    {
      id: 'eligibility',
      title: 'Eligibility and approval',
      body: [
        `Registration is open to Harcourts agents in ${countries}, subject to verification and approval by Premarket.`,
        'An approved agent may submit several properties. Premarket may limit how many properties an agent can submit at once, to manage demand fairly, and decides whether each submitted property is eligible.',
      ],
    },
    {
      id: 'places',
      title: 'Limited places',
      body: [
        `Places are limited to ${v.cap} sponsored campaigns, combined across both countries. Each eligible property uses one place when Premarket confirms it, while places remain.`,
        'Registering for Your Day and activating a Your Day workspace do not use a place.',
        'A place may be released if the property is withdrawn or its campaign can’t be completed. When no place is available, a property may be placed on a waitlist and offered a place if one becomes available.',
      ],
    },
    {
      id: 'content',
      title: 'Listing content and the vendor’s agreement',
      body: [
        'When submitting a property, the agent confirms that they are authorised to provide the listing content and photography for reuse in the Premarket campaign, and that the vendor has agreed to the property taking part in Your Day.',
        'Premarket reviews every campaign before anything is published, and may ask the agent for more information or decline a property, for example if the content or the vendor’s agreement can’t be confirmed.',
      ],
    },
    {
      id: 'withdrawal',
      title: 'Premarket may decline or withdraw',
      body: [
        'Premarket may decline a registration or a submitted property, or withdraw an approval, a place or a sponsored campaign, for example if eligibility can’t be verified, the listing content can’t be confirmed as authorised, the platform is misused, these terms are not followed, or the program is paused or ends.',
      ],
    },
    {
      id: 'after',
      title: 'No automatic conversion or charges',
      body: [
        'A sponsored campaign does not convert into a paid campaign, and no charge is made automatically, during Your Day or when it ends.',
        'Any paid Premarket campaign requires the agent’s explicit acceptance of its price before it starts.',
      ],
    },
    {
      id: 'leadership',
      title: 'Harcourts leadership reporting and leaderboards',
      body: [
        'Taking part in Your Day includes being shown in Your Day leadership reporting to authorised Harcourts leaders, including the “Leading Your Day Agents” leaderboard. This shows your profile photo (if you have added one), your name, your office, your country and your Your Day campaign totals: campaigns activated, genuine buyer price opinions, campaign views and registered buyers.',
        'Leaders see agents only in the countries they are authorised for: Australian leadership sees Australian agents, New Zealand leadership sees New Zealand agents, and combined leadership sees both.',
        'Leadership reporting never includes buyer identities or contact details, individual buyer price opinions, vendor details or property addresses.',
        'If you have a privacy concern about being shown, contact Premarket before you accept these terms. Your privacy rights under the applicable privacy laws of Australia and New Zealand are not affected.',
      ],
    },
    {
      id: 'privacy',
      title: 'Buyer privacy',
      body: [
        'Buyer identities are never shown alongside the prices they suggest. Price opinions are reported anonymously, and buyer registrations are kept as separate records.',
      ],
    },
    {
      id: 'opinions',
      title: 'Price opinions are not offers',
      body: [
        'Buyer price opinions are anonymous feedback. They are not offers, they do not bind the buyer or the vendor, and they are not valuations, appraisals or price guides. Premarket is a technology platform, not a real estate agency, and does not conduct negotiations or accept offers.',
      ],
    },
    {
      id: 'compliance',
      title: 'Price indication and auction rules',
      body: [
        'Agents remain responsible for complying with the price-indication, underquoting and auction laws and rules that apply to them in their Australian state or territory, and in New Zealand. Buyer price opinions are not a price indication for a property and must not be used as one.',
        'Auction reserves are set by the vendor with their agent. Buyer feedback can inform that discussion alongside comparable sales and the agent’s expertise. Premarket does not promise any sale, price or auction result.',
      ],
    },
    {
      id: 'nz',
      title: 'New Zealand',
      body: [
        'Participation by agents in New Zealand is subject to New Zealand legal review. These draft terms may be amended for New Zealand before they are finalised.',
      ],
    },
  ];
}

function DraftTag() {
  return (
    <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-amber-900">
      Draft
    </span>
  );
}

export default async function YourDayTermsPage() {
  if (!eventsEnabled()) notFound();
  if (!(await yourDayAccess()).allowed) notFound();
  const list = sections();
  return (
    <>
      <YourDayHeader>
        <Link href={`/${YOURDAY.slug}`} className={`${btn.headerLink} inline-flex`}>
          <span className="sm:hidden">Overview</span>
          <span className="hidden sm:inline">About Your Day</span>
        </Link>
      </YourDayHeader>

      <main id="main" className="bg-white">
        <section className="bg-(--yd-navy) text-white">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:py-20">
            <p className="inline-flex items-center gap-2 rounded-full border border-(--yd-gold)/70 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-(--yd-gold)">
              <FileWarning className="h-3.5 w-3.5" aria-hidden="true" /> Draft for legal review · Not in force
            </p>
            <h1 className="mt-6 max-w-3xl text-[2rem] leading-[1.12] font-semibold tracking-[-0.025em] text-balance sm:text-5xl">
              {TERMS_TITLE}
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-white/80">
              A plain-English summary of how Your Day 2027 participation is proposed to work. Every section is a draft,
              and nothing here is a legal commitment by anyone.
            </p>
            <p className="mt-6 text-sm text-white/70">Draft version: {YOURDAY.termsVersion}</p>
          </div>
        </section>

        <div className="mx-auto grid max-w-6xl gap-12 px-5 py-14 sm:py-20 lg:grid-cols-12">
          <nav aria-label="Sections" className="hidden lg:col-span-4 lg:block">
            <ol className="sticky top-32 space-y-1 border-l border-slate-200 text-sm">
              {list.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="-ml-px block border-l-2 border-transparent py-1.5 pl-4 text-slate-600 hover:border-(--yd-navy) hover:text-(--yd-navy) focus-visible:outline-2 focus-visible:outline-(--yd-navy)">
                    {i + 1}. {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <div className="lg:col-span-8">
            <ol className="space-y-12">
              {list.map((s, i) => (
                <li key={s.id} id={s.id} className="scroll-mt-32">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-xl font-semibold tracking-[-0.015em] text-(--yd-navy) sm:text-2xl">
                      {i + 1}. {s.title}
                    </h2>
                    <DraftTag />
                  </div>
                  <div className="mt-4 space-y-4 leading-relaxed text-slate-700">
                    {s.body.map((p) => <p key={p}>{p}</p>)}
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-16 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-sm leading-relaxed text-slate-700">
              <p className="font-semibold text-(--yd-navy)">{YOURDAY.conceptNotice}</p>
              <p className="mt-2">
                Questions about these draft terms can be raised when you register. They will be reviewed and may change
                before any program goes ahead.
              </p>
              <Link href={REGISTER_PATH} className={`${btn.textLink} mt-4 inline-block`}>Back to registration</Link>
            </div>
          </div>
        </div>
      </main>

      <YourDayFooter />
    </>
  );
}
