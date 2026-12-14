'use client';

import { useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useReducedMotion } from 'framer-motion';

/**
 * Full-bleed property photograph and the positioning line.
 * Photograph: Michael Brown, via Unsplash (unsplash.com/photos/G48h926L2qo),
 * self-hosted at its native width.
 */
export default function HeroSection({ onPastHero }) {
  const sentinelRef = useRef(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !onPastHero) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        onPastHero(!entry.isIntersecting && entry.boundingClientRect.top < 0);
      },
      { threshold: 0 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [onPastHero]);

  return (
    <section className="relative min-h-[100svh] w-full overflow-hidden flex items-end">
      <div className={`absolute inset-0 ${reduce ? '' : 'animate-hero-zoom'}`}>
        <Image
          src="/prototype-homepage/hero-exterior-hd.jpg"
          alt="Contemporary residential property at dusk"
          fill
          priority
          quality={90}
          sizes="100vw"
          className="object-cover"
        />
      </div>

      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/25" />

      <div className="relative w-full pt-28 pb-16 sm:pb-20">
        <div className="max-w-6xl mx-auto px-5 sm:px-8">
          <p className="text-white/70 text-xs sm:text-sm uppercase tracking-[0.2em] font-semibold mb-5">
            For listing agents
          </p>
          <h1
            className="text-white text-[2rem] sm:text-5xl lg:text-6xl leading-[1.08] max-w-4xl"
            style={{ fontFamily: 'var(--font-playfair, serif)', fontWeight: 600 }}
          >
            Don&rsquo;t argue price with your vendor. Let the buyers tell them.
          </h1>
          <p className="mt-5 text-white/90 text-base sm:text-xl max-w-2xl leading-relaxed">
            Send any property, on or off market, to your own buyer database. Buyers give anonymous
            price opinions. You walk into the vendor conversation with real market feedback, not just
            your opinion.
          </p>
          <div className="mt-8 flex flex-col sm:flex-row gap-3">
            <Link
              href="/join"
              className="inline-flex justify-center px-6 py-3.5 rounded-xl bg-[#e48900] text-white font-semibold hover:opacity-90 transition-opacity"
            >
              Launch a campaign
            </Link>
            <Link
              href="/offices"
              className="inline-flex justify-center px-6 py-3.5 rounded-xl border border-white/50 bg-white/10 text-white font-semibold hover:bg-white/20 transition-colors"
            >
              Book a demo for your office
            </Link>
          </div>
        </div>
      </div>

      <div ref={sentinelRef} className="absolute bottom-0 left-0 w-full h-px" />

      <style jsx>{`
        @keyframes heroZoom {
          from { transform: scale(1); }
          to { transform: scale(1.06); }
        }
        .animate-hero-zoom {
          animation: heroZoom 14s ease-out forwards;
        }
      `}</style>
    </section>
  );
}
