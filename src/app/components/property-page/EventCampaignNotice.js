import { showConceptNotice } from '../../utils/events/yourdayBranding';

/**
 * A slim, quiet line under the header of an event-branded campaign page: what the campaign is part of and, until
 * the partner approves the branding, the (buyer-facing) concept notice. Renders nothing without an event brand.
 */
export default function EventCampaignNotice({ brand }) {
  if (!brand) return null;
  const c = brand.colors;
  return (
    <div className="border-b" style={{ backgroundColor: c.mist, borderColor: c.mistBorder }} data-testid="event-campaign-notice">
      <p className="max-w-6xl mx-auto px-5 sm:px-8 py-2 text-[11px] sm:text-xs leading-snug text-slate-600">
        <span className="font-semibold" style={{ color: c.navy }}>{brand.templates.campaignBadge}</span>
        {showConceptNotice(brand) && <span> · {brand.buyerConceptNotice}</span>}
      </p>
    </div>
  );
}
