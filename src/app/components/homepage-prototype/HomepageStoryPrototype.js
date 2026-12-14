'use client';

import { useState } from 'react';
import { playfairDisplay } from '../property-page/fonts';
import PublicSiteNav from '../public-site/PublicSiteNav';
import PublicSiteFooter from '../public-site/PublicSiteFooter';
import HeroSection from './HeroSection';
import FinalCtaSection from './FinalCtaSection';
import {
  ProofBar,
  HowItWorks,
  WhereAgentsUseIt,
  WhyAnonymous,
  AgentQuotes,
  PricingSection,
} from './HomeSections';

/**
 * Public homepage. Same visual system as the previous homepage (full-bleed
 * hero, Playfair headings, orange actions, PublicSiteNav / PublicSiteFooter).
 * The scroll-story sections and their illustrative demo figures are no
 * longer rendered. Agent quotes are built in HomeSections and stay hidden
 * until real quotes are approved.
 */
export default function HomepageStoryPrototype() {
  const [scrolledPastHero, setScrolledPastHero] = useState(false);

  return (
    <div className={playfairDisplay.variable}>
      <PublicSiteNav solid={scrolledPastHero} howItWorksHref="#how-it-works" howItWorksLabel="How it works" />
      <HeroSection onPastHero={setScrolledPastHero} />
      <ProofBar />
      <HowItWorks />
      <WhereAgentsUseIt />
      <WhyAnonymous />
      <AgentQuotes />
      <PricingSection />
      <FinalCtaSection />
      <PublicSiteFooter />
    </div>
  );
}
