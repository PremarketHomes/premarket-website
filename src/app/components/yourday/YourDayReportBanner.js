'use client';

import { useId, useState } from 'react';
import { ChevronDown, QrCode, Ticket } from 'lucide-react';
import EventBrandLockup from '../property-page/EventBrandLockup';
import EventSharePanel from './EventSharePanel';
import { brandAppliesTo, showConceptNotice } from '../../utils/events/yourdayBranding';

/**
 * The campaign report's event band for a Your Day campaign (the server decides which campaigns: eventCampaigns): the
 * central lockup, what the sponsorship means, and the prepared sharing assets (branded QR code, link, message).
 * Renders nothing without an event brand, so every other campaign's report is exactly as before.
 */
export default function YourDayReportBanner({ brand, propertyId, address = '' }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (!brand || !brandAppliesTo(brand, 'campaignReport')) return null;
  const c = brand.colors;
  const canShare = brandAppliesTo(brand, 'qrCodes') && !!propertyId;
  return (
    <section
      aria-label={`${brand.event.name} sponsored campaign`}
      className="overflow-hidden rounded-2xl border shadow-sm"
      style={{ borderColor: c.navy }}
      data-testid="yourday-report-banner"
    >
      <div className="relative px-5 py-4 sm:px-6 text-white" style={{ backgroundColor: c.navy }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <EventBrandLockup brand={brand} tone="dark" />
          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ backgroundColor: c.blue, color: c.navy }}>
            <Ticket className="h-3.5 w-3.5" aria-hidden="true" /> Sponsored · $0 payable
          </span>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-white/85">{brand.templates.reportBanner}</p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-[11px] uppercase tracking-wider text-white/60">{brand.poweredBy.label}</p>
          {canShare && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-controls={panelId}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/40 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:border-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              data-testid="report-share-toggle"
            >
              <QrCode className="h-3.5 w-3.5" aria-hidden="true" /> QR code and link
              <ChevronDown className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {canShare && open && (
        <div id={panelId} className="bg-white p-5 sm:p-6">
          <EventSharePanel propertyId={propertyId} address={address} brand={brand} />
        </div>
      )}
      {showConceptNotice(brand) && (
        <p className="border-t px-5 py-2 text-[11px] leading-snug text-slate-600 sm:px-6" style={{ backgroundColor: c.mist, borderColor: c.mistBorder }}>
          {brand.conceptNotice}
        </p>
      )}
    </section>
  );
}
