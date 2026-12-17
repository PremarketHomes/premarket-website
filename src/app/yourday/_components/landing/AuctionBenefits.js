import { BarChart3, ClipboardCheck, Database, Gavel, Handshake, Scale, UserPlus } from 'lucide-react';
import { AUCTION_BENEFITS, PRICE_INDICATION_NOTE } from '../../_lib/landing';
import { SectionHeading } from './ui';

const ICONS = {
  database: Database, expectations: BarChart3, interested: UserPlus, alignment: Handshake, reserves: Scale,
  preparation: ClipboardCheck, outcomes: Gavel,
};

/**
 * The auction value of Your Day: seven benefits. Nothing here promises a faster sale, a clearance rate or a price, and
 * buyer price opinions are never presented as a valuation or a price guide.
 */
export default function AuctionBenefits() {
  return (
    <section id="benefits" aria-labelledby="yd-benefits" className="scroll-mt-28 bg-slate-50">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
        <SectionHeading
          id="yd-benefits"
          eyebrow="Built for auction campaigns"
          title="Better informed vendors. Better prepared auction days."
          intro="Your Day helps you hear from buyers before auction day and bring that feedback into your vendor conversations."
        />
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="yd-benefits">
          {AUCTION_BENEFITS.map(({ key, title, body }) => {
            const Icon = ICONS[key];
            return (
              <li key={key} className="rounded-2xl border border-slate-200 bg-white p-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-(--yd-navy)">
                  {Icon && <Icon className="h-5 w-5 text-(--yd-blue)" aria-hidden="true" />}
                </span>
                <h3 className="mt-5 text-lg font-semibold tracking-[-0.01em] text-(--yd-navy)">{title}</h3>
                <p className="mt-2 leading-relaxed text-slate-600">{body}</p>
              </li>
            );
          })}
        </ul>
        <div className="mt-10 rounded-2xl border border-slate-200 bg-white p-6 sm:p-7" role="note" aria-label="Price opinions and price indication">
          <p className="leading-relaxed text-slate-700" data-testid="yd-price-note">
            <strong className="font-semibold text-(--yd-navy)">Opinions inform. They don’t value.</strong>{' '}
            {PRICE_INDICATION_NOTE}
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Price opinions are not offers and don’t bind the buyer or the vendor. Your Day doesn’t promise a faster sale,
            a particular price or any auction result.
          </p>
        </div>
      </div>
    </section>
  );
}
