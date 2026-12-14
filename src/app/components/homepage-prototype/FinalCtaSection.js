'use client';

import Image from 'next/image';
import Link from 'next/link';
import Reveal from './Reveal';

/**
 * Closing band. Same photographic treatment as the hero, with the
 * vendor-conversation line and the two public actions.
 */
export default function FinalCtaSection() {
  return (
    <section id="final-cta" className="relative min-h-[70vh] w-full overflow-hidden flex items-center">
      <Image
        src="/prototype-homepage/daytime-exterior.jpg"
        alt="Residential property in daylight"
        fill
        sizes="100vw"
        className="object-cover"
      />
      <div className="absolute inset-0 bg-black/55" />

      <div className="relative w-full py-20 sm:py-28">
        <Reveal className="text-center px-5 max-w-3xl mx-auto">
          <h2
            className="text-white text-3xl sm:text-5xl leading-tight mb-8"
            style={{ fontFamily: 'var(--font-playfair, serif)', fontWeight: 600 }}
          >
            Your vendor trusts the market more than they trust a number. Give them the market.
          </h2>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/join"
              className="inline-flex justify-center w-full sm:w-auto px-7 py-3.5 rounded-xl bg-[#e48900] text-white font-semibold hover:opacity-90 transition-opacity"
            >
              Launch a campaign
            </Link>
            <Link
              href="/offices"
              className="inline-flex justify-center w-full sm:w-auto px-7 py-3.5 rounded-xl border border-white/50 bg-white/10 text-white font-semibold hover:bg-white/20 transition-colors"
            >
              Book a demo for your office
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
