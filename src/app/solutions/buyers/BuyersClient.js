'use client';

import { Heart, TrendingUp, HandHeart, BarChart3 } from 'lucide-react';
import PublicSiteNav from '../../components/public-site/PublicSiteNav';
import { playfairDisplay } from '../../components/property-page/fonts';
import PublicSiteFooter from '../../components/public-site/PublicSiteFooter';
import {
  MarketingHero,
  SectionHeading,
  FeatureCard,
  ClosingCTA,
  TwoColumn,
  BulletList,
} from '../../components/marketing/MarketingShell';

export default function BuyersClient() {
  return (
    <div className={`bg-white text-slate-900 ${playfairDisplay.variable}`}>
      <PublicSiteNav />
      <MarketingHero
        eyebrow="For buyers"
        title={
          <>
            Your agent{' '}
            <span className="bg-gradient-to-r from-[#e48900] to-[#c64500] bg-clip-text text-transparent">
              sends the link
            </span>
            . You take it from there.
          </>
        }
        subtitle="When an agent shares a property with you through Premarket, you can look around, share what you'd pay, and register interest — no account required."
      />

      {/* What you can do */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-24 sm:py-32">
        <div className="text-center mb-16 max-w-3xl mx-auto">
          <SectionHeading
            align="center"
            eyebrow="What you can do"
            title="Simple, honest, and never obligated"
            subtitle="Premarket doesn't ask you to browse a portal. It's how you respond to a property your agent already sent you."
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <FeatureCard
            icon={TrendingUp}
            title="Submit a price opinion"
            description="Tell the agent what you'd actually pay. It's anonymous, it's real evidence, and no account is needed to do it."
            accent="orange"
          />
          <FeatureCard
            icon={HandHeart}
            title="Register genuine interest"
            description="If you're serious, let the agent know. They'll get your details and follow up directly — no leads sold on to anyone else."
            accent="rose"
          />
          <FeatureCard
            icon={Heart}
            title="No account to create"
            description="Open the link in the message from your agent. A price opinion and an interest registration both work without a Premarket account."
            accent="blue"
          />
          <FeatureCard
            icon={BarChart3}
            title="The price stays off your name"
            description="If you register interest, the agent receives your name and contact details on a separate record. That record does not include your price opinion."
            accent="emerald"
          />
        </div>
      </section>

      {/* Why share a price opinion */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-24 sm:py-32">
        <TwoColumn
          reverse
          left={
            <BulletList
              accent="orange"
              items={[
                {
                  title: 'You move the market — gently',
                  body: 'A cluster of price opinions below the asking price often nudges sellers to reset expectations. It\'s the most polite negotiation tool ever invented.',
                },
                {
                  title: 'You build credibility',
                  body: 'Agents see thoughtful, honest opinions and remember you. When the right home comes up, the agent calls you first.',
                },
                {
                  title: 'You stay anonymous',
                  body: 'Your name isn\'t attached to your opinion unless you also register interest. No awkward conversations.',
                },
              ]}
            />
          }
          right={
            <div>
              <SectionHeading
                eyebrow="Why share a price opinion?"
                title="It changes the whole conversation"
                subtitle="Price opinions aren't bids. They're real, anonymous, evidence — and they're how you actually shape the deal in your favour."
              />
            </div>
          }
        />
      </section>

      <ClosingCTA
        title="Ready when your agent sends you something"
        subtitle="Just open the link when it arrives — no account required."
        primaryHref="/premarket"
        primaryLabel="How Premarket works"
        secondaryHref="/contact"
        secondaryLabel="Talk to us"
      />

      <PublicSiteFooter />
    </div>
  );
}
