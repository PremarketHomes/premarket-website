'use client';

import { useMemo } from 'react';
import { Info, Lock } from 'lucide-react';
import { Panel, Empty } from '../../ui';
import { eventBrandForEventId, brandAppliesTo, showConceptNotice, eventBrandColors, sharingMessage } from '../../../../../utils/events/yourdayBranding';
import { contrastRatio } from '../../../../../utils/teamTheme';
import { computeBrandStyle } from '../../../../../utils/brandStyle';
import { buildEventQrSvg } from '../../../../../utils/events/eventQrAsset';
import { renderYourDayEmail } from '../../../../../api/services/events/yourdayEmailLayout';
import PropertyHeader from '../../../../../components/property-page/PropertyHeader';
import EventCampaignNotice from '../../../../../components/property-page/EventCampaignNotice';
import EventBrandLockup from '../../../../../components/property-page/EventBrandLockup';

const SAMPLE = Object.freeze({
  url: 'https://premarket.homes/prop0000000000',
  address: '12 Sample Street, Example (sample)',
  firstName: 'Alex',
});

const SURFACES = [
  ['landing', 'Your Day landing and registration pages'],
  ['agentDashboard', 'Agent’s Your Day workspace'],
  ['buyerPage', 'Buyer-facing campaign page (colours, header lockup, notice)'],
  ['kiosk', 'Open-home iPad screen'],
  ['campaignReport', 'Campaign report band'],
  ['qrCodes', 'QR code card, link and share message'],
  ['emails', 'Your Day emails'],
];

const SWATCHES = [
  ['navy', 'Header, buttons, slider'],
  ['navyDeep', 'Footer, notice bar'],
  ['blue', 'Accents on navy only'],
  ['blueInk', 'Prices and links on white'],
  ['ink', 'Headings'],
  ['gold', 'Small highlights'],
  ['mist', 'Quiet notice background'],
];

function Swatch({ name, hex, use }) {
  const onWhite = contrastRatio(hex, '#ffffff');
  return (
    <li className="flex items-center gap-3">
      <span className="h-9 w-9 shrink-0 rounded-lg border border-slate-200" style={{ backgroundColor: hex }} aria-hidden="true" />
      <span className="min-w-0 text-xs">
        <span className="block font-semibold text-slate-900">{name} <span className="font-mono font-normal text-slate-500">{hex}</span></span>
        <span className="block text-slate-500">{use} · {onWhite.toFixed(1)}:1 on white</span>
      </span>
    </li>
  );
}

/**
 * Read-only superadmin view of the central Your Day branding (utils/events/yourdayBranding.js), with small previews built
 * from the same code the real surfaces use. Nothing here can change the brand: it is a reviewed code change, and no
 * agent, office or team branding record is ever written.
 */
export default function BrandingTab({ eventId }) {
  const brand = eventBrandForEventId(eventId);
  const qrSrc = useMemo(() => (brand ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildEventQrSvg({ url: SAMPLE.url, address: SAMPLE.address, brand }))}` : null), [brand]);
  const email = useMemo(() => (brand ? renderYourDayEmail({
    subject: 'Your sponsored Your Day campaign is reserved',
    heading: 'Your place is reserved',
    greetingName: SAMPLE.firstName,
    paragraphs: ['Your sponsored Premarket campaign is reserved for you.', 'Sample email: this preview is never sent.'],
    details: [['You pay', '$0']],
    cta: { label: 'Create my campaign', url: 'https://premarket.homes/dashboard/yourday' },
    recipientEmail: 'sample@example.invalid',
    reason: 'Sample preview in the event console.',
    brand,
  }) : null), [brand]);

  if (!brand) return <Empty>This event has no central branding.</Empty>;
  const proposed = showConceptNotice(brand);
  const buyerStyle = computeBrandStyle(eventBrandColors(brand));

  return (
    <div className="space-y-6" data-testid="branding-tab">
      <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 flex gap-3 text-sm text-slate-800">
        <Lock className="w-4 h-4 mt-0.5 shrink-0 text-sky-700" aria-hidden="true" />
        <p>
          <span className="font-semibold">Managed centrally by Premarket.</span> Agents can&rsquo;t change any of this, and it applies only to
          campaigns attributed to {brand.event.name}. Existing agent, office and team branding is never changed and still applies to
          every other campaign. Changes are a reviewed code change, not a setting.
        </p>
      </div>

      <Panel
        title="Approval status"
        description="All co-branded material is a proposed partnership concept until Harcourts approves the branding."
        right={(
          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ring-1 ring-inset ${proposed ? 'bg-amber-50 text-amber-800 ring-amber-600/20' : 'bg-emerald-50 text-emerald-800 ring-emerald-600/20'}`}>
            {proposed ? 'Proposed: subject to Harcourts approval' : 'Approved by Harcourts'}
          </span>
        )}
      >
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-slate-500">Brand version</dt><dd className="font-semibold text-slate-900">{brand.version}</dd></div>
          <div><dt className="text-xs text-slate-500">Harcourts logo</dt><dd className="font-semibold text-slate-900">{brand.partner.logo ? 'Supplied' : 'None supplied: text wordmark'}</dd></div>
          <div><dt className="text-xs text-slate-500">Premarket</dt><dd className="font-semibold text-slate-900">{brand.poweredBy.label} (subtle)</dd></div>
        </dl>
        {proposed && (
          <p className="mt-4 flex gap-2 text-xs text-slate-600"><Info className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />Shown on every co-branded screen: &ldquo;{brand.conceptNotice}&rdquo;</p>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Colours" description="Text colours meet WCAG AA (4.5:1) where they are used as text.">
          <ul className="grid gap-3 sm:grid-cols-2">
            {SWATCHES.map(([key, use]) => <Swatch key={key} name={key} hex={brand.colors[key]} use={use} />)}
          </ul>
        </Panel>
        <Panel title="Where it applies" description="Every surface reads this one configuration.">
          <ul className="space-y-2 text-sm">
            {SURFACES.map(([key, text]) => (
              <li key={key} className="flex items-center justify-between gap-3">
                <span className="text-slate-700">{text}</span>
                <span className={`text-[11px] font-semibold ${brandAppliesTo(brand, key) ? 'text-emerald-700' : 'text-slate-400'}`}>{brandAppliesTo(brand, key) ? 'On' : 'Off'}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Buyer page header (preview)" description="What a buyer sees at the top of a Your Day campaign page. The agent and their office still appear further down the page.">
        <div className="overflow-hidden rounded-xl border border-slate-200" style={buyerStyle} inert>
          <PropertyHeader eventBrand={brand} />
          <EventCampaignNotice brand={brand} />
          <div className="bg-white px-5 py-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Your price opinion</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-[var(--brand-accent-text,var(--brand-primary,#c2410c))]">$1,250,000</p>
            <span className="mt-3 inline-flex rounded-xl bg-[var(--brand-primary,#c2410c)] px-5 py-2.5 text-sm font-semibold text-[var(--brand-text-on-primary,#ffffff)]">Submit my price opinion</span>
          </div>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="QR code card (preview)" description="Downloaded by the agent from their workspace or campaign report. Sample link.">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrSrc} alt="Sample Your Day QR code card" width={600} height={840} className="mx-auto h-auto w-full max-w-[15rem] rounded-xl border border-slate-200" />
          <p className="mt-3 text-xs text-slate-600"><span className="font-semibold text-slate-800">Share message:</span> {sharingMessage({ address: SAMPLE.address, link: SAMPLE.url }, brand)}</p>
        </Panel>
        <Panel title="Open-home iPad (preview)" description="The kiosk header and eyebrow on a Your Day campaign.">
          <div className="rounded-xl p-5 text-white" style={{ background: `linear-gradient(135deg, ${brand.campaignColors.tintDark}, ${brand.campaignColors.tint})` }}>
            <EventBrandLockup brand={brand} tone="dark" />
            <p className="mt-6 inline-flex rounded-full bg-white/15 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.2em]">{brand.templates.kioskEyebrow}</p>
            <p className="mt-2 text-xl font-bold">{SAMPLE.address}</p>
            <p className="mt-6 text-[10px] uppercase tracking-[0.18em] text-white/60">{brand.poweredBy.label}</p>
          </div>
        </Panel>
      </div>

      <Panel title="Email layout (preview)" description="Every Your Day email uses this layout. Sample content; nothing is sent.">
        <iframe
          title="Sample Your Day email"
          srcDoc={email.html}
          sandbox=""
          className="h-[34rem] w-full rounded-xl border border-slate-200 bg-slate-100"
        />
      </Panel>

      <Panel title="Campaign templates" description="Wording Premarket uses on every Your Day campaign.">
        <dl className="space-y-3 text-sm">
          {Object.entries(brand.templates).map(([key, text]) => (
            <div key={key}>
              <dt className="text-xs text-slate-500">{key}</dt>
              <dd className="text-slate-800">{text}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}
