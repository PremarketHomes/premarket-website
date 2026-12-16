'use client';

import { Info, LogOut, ShieldCheck, Lock, FlaskConical } from 'lucide-react';
import { YOURDAY, formatMoney } from '../../../utils/events/yourday';
import { PRICE_OPINION_RANGE_FRACTION } from '../../../utils/priceOpinionRange';
import { ActivationChart, WeeklyPerformance, SentimentDistribution, SENTIMENT_COLOURS, eyebrow } from './charts';
import { NAVY, fmtInt, fmtPct, fmtGap, gapSentence, fmtStamp, tzLabel, countryName } from './format';

/**
 * Harcourts Your Day 2027: national leadership intelligence. Presentational only. `data` is the Leadership payload
 * from docs/yourday/api-contract.md, already authorised and scoped by the server; nothing outside it is shown.
 */

const card = 'bg-white rounded-xl border border-slate-200';
const CURRENCY_NAME = { AUD: 'Australian dollars', NZD: 'New Zealand dollars' };
const METER = { redeemed: NAVY, reserved: '#6f8db5', remaining: '#dfe6f0' };

function Section({ id, eyebrowText, title, subtitle, children }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="mt-12 sm:mt-14">
      <div className="mb-5">
        {eyebrowText && <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#0078a8]">{eyebrowText}</p>}
        <h2 id={`${id}-h`} className="mt-1.5 text-xl sm:text-2xl font-semibold tracking-tight text-[#001f49]">{title}</h2>
        {subtitle && <p className="mt-1.5 text-sm leading-relaxed text-slate-600 max-w-3xl">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, hint }) {
  return (
    <div className={`${card} p-5 flex flex-col justify-between min-h-[8.5rem]`}>
      <p className={eyebrow}>{label}</p>
      <div className="mt-3">
        <p className="text-[1.9rem] leading-none font-semibold tracking-tight text-[#001f49]">{value}</p>
        {hint && <p className="mt-2 text-xs leading-snug text-slate-500">{hint}</p>}
      </div>
    </div>
  );
}

/** Horizontal stat for the column beside the hero card: label and hint left, figure right. */
function StatRow({ label, value, hint }) {
  return (
    <div className={`${card} px-5 py-4 flex items-center justify-between gap-4 lg:flex-1`}>
      <div className="min-w-0">
        <p className={eyebrow}>{label}</p>
        {hint && <p className="mt-1.5 text-xs leading-snug text-slate-500">{hint}</p>}
      </div>
      <p className="text-[2.1rem] leading-none font-semibold tracking-tight text-[#001f49] shrink-0">{value}</p>
    </div>
  );
}

/* ─────────────────────────── Filter ─────────────────────────── */

export function countryOptions(scope) {
  const allowed = (scope?.allowed || []).filter((c) => c === 'AU' || c === 'NZ');
  const opts = allowed.map((c) => ({ id: c, label: countryName(c) }));
  return scope?.canCombine && allowed.length > 1 ? [{ id: 'ALL', label: 'All countries' }, ...opts] : opts;
}

function CountryFilter({ scope, onChange, busy }) {
  const options = countryOptions(scope);
  const access = (scope?.allowed || []).map(countryName).join(' and ');
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {options.length > 1 ? (
        <div role="group" aria-label="Country" className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
          {options.map((o) => {
            const on = scope.selected === o.id;
            return (
              <button
                key={o.id}
                type="button"
                aria-pressed={on}
                disabled={busy}
                onClick={() => !on && onChange?.(o.id)}
                className={`px-3.5 sm:px-4 py-1.5 text-[13px] font-medium rounded-md transition-colors disabled:cursor-wait ${
                  on ? 'bg-[#001f49] text-white' : 'text-slate-600 hover:text-[#001f49] hover:bg-slate-50'
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-sm font-medium text-[#001f49]">{options[0]?.label || 'No countries'}</p>
      )}
      <p className="text-xs text-slate-500 flex items-center gap-1.5">
        <ShieldCheck className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
        Your access: {access || 'none'}
        {scope?.allowed?.length > 1 && !scope.canCombine ? ' (reported separately)' : ''}
      </p>
    </div>
  );
}

/* ─────────────────────────── Sponsorship & participation ─────────────────────────── */

function UtilisationCard({ sponsorship }) {
  const s = sponsorship || {};
  const cap = s.cap || 0;
  const pct = (n) => (cap > 0 ? Math.max(0, Math.min(100, (n / cap) * 100)) : 0);
  const redeemedPct = pct(s.redeemed || 0);
  const reservedPct = Math.min(100 - redeemedPct, pct(s.reserved || 0));
  const value = s.valueUtilised ? formatMoney(s.valueUtilised.amount, s.valueUtilised.currency) : '–';
  return (
    <div className={`${card} p-6 sm:p-7`}>
      <div className="flex items-start justify-between gap-4">
        <p className={eyebrow}>Sponsorship utilisation</p>
        <p className="text-xs text-slate-500 tabular-nums">{cap > 0 ? `${fmtPct((s.redeemed || 0) / cap, 0)} used` : ''}</p>
      </div>
      <p className="mt-4 flex items-baseline gap-3">
        <span className="text-5xl sm:text-6xl leading-none font-semibold tracking-tight text-[#001f49]">{fmtInt(s.redeemed)}</span>
        <span className="text-sm text-slate-600">of {fmtInt(cap)} sponsored places redeemed</span>
      </p>
      <div
        className="mt-6 flex h-3 w-full gap-[2px] rounded-full overflow-hidden"
        style={{ background: METER.remaining }}
        role="img"
        aria-label={`${fmtInt(s.redeemed)} redeemed, ${fmtInt(s.reserved)} reserved and ${fmtInt(s.remaining)} remaining, of ${fmtInt(cap)} places`}
      >
        {redeemedPct > 0 && <span className="h-full" style={{ width: `${redeemedPct}%`, background: METER.redeemed }} />}
        {reservedPct > 0 && <span className="h-full" style={{ width: `${reservedPct}%`, background: METER.reserved }} />}
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-xs">
        {[
          ['Redeemed', s.redeemed, METER.redeemed],
          ['Reserved', s.reserved, METER.reserved],
          // Remaining places are one pool for both countries, so with one country selected the three don't add to 100.
          ['Remaining (AU + NZ)', s.remaining, METER.remaining],
        ].map(([label, n, color]) => (
          <div key={label}>
            <dt className="flex items-center gap-1.5 text-slate-500">
              <span aria-hidden="true" className="inline-block w-2.5 h-2.5 rounded-sm ring-1 ring-inset ring-black/5" style={{ background: color }} />
              {label}
            </dt>
            <dd className="mt-1 text-base font-semibold text-[#0b1b33] tabular-nums">{fmtInt(n)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 pt-5 border-t border-slate-100 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-slate-600">Sponsorship value utilised</p>
        <p className="text-xl font-semibold text-[#001f49] tabular-nums">{value}</p>
      </div>
      <p className="mt-1 text-xs text-slate-500" data-testid="leadership-value-note">
        {formatMoney(YOURDAY.sponsorship.valueAmount, YOURDAY.sponsorship.valueCurrency)} per sponsored campaign ({fmtInt(cap)} × {formatMoney(YOURDAY.sponsorship.valueAmount, YOURDAY.sponsorship.valueCurrency)} = {formatMoney(cap * YOURDAY.sponsorship.valueAmount, YOURDAY.sponsorship.valueCurrency)} in total), {formatMoney(YOURDAY.sponsorship.payableAmount, YOURDAY.sponsorship.valueCurrency)} payable, always counted in Australian dollars. The cap is one pool of places shared by Australia and New Zealand.
      </p>
    </div>
  );
}

/* ─────────────────────────── Countries & regions ─────────────────────────── */

const COUNTRY_METRICS = [
  ['agents', 'Participating agents', fmtInt],
  ['offices', 'Participating offices', fmtInt],
  ['campaigns', 'Sponsored campaigns', fmtInt],
  ['views', 'Views', fmtInt],
  ['priceOpinions', 'Price opinions', fmtInt],
  ['registrations', 'Registered buyers', fmtInt],
  ['engagementRate', 'Engagement rate', (v) => fmtPct(v)],
];

function CountryComparison({ countries }) {
  return (
    <div className="grid md:grid-cols-2 gap-4">
      {countries.map((c) => (
        <div key={c.country} className={`${card} p-6`}>
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold tracking-tight text-[#001f49]">{countryName(c.country)}</h3>
            <span className="text-[11px] font-semibold tracking-wider text-slate-500 border border-slate-200 rounded px-1.5 py-0.5">{c.country}</span>
          </div>
          <dl className="mt-4 divide-y divide-slate-100">
            {COUNTRY_METRICS.map(([key, label, f]) => (
              <div key={key} className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="text-sm text-slate-600">{label}</dt>
                <dd className={`tabular-nums ${key === 'engagementRate' ? 'text-lg font-semibold text-[#001f49]' : 'text-base font-medium text-[#0b1b33]'}`}>{f(c[key])}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

function RegionTable({ regions, overview, thresholds, multiCountry }) {
  const order = { AU: 0, NZ: 1 };
  const rows = [...regions].sort((a, b) => (
    (order[a.country] ?? 9) - (order[b.country] ?? 9)
    || (a.suppressedGroup ? 1 : 0) - (b.suppressedGroup ? 1 : 0)
    || (b.campaigns || 0) - (a.campaigns || 0)
    || String(a.region).localeCompare(String(b.region))
  ));
  const maxRate = Math.max(0.0001, ...rows.map((r) => r.engagementRate || 0), overview?.engagementRate || 0);
  const hasSuppressed = rows.some((r) => r.suppressedGroup);
  const th = `${eyebrow} font-semibold py-3 px-4`;
  const num = 'py-3 px-4 text-right tabular-nums';

  const RateCell = ({ value, muted }) => (
    <td className={`${num} w-44`}>
      <span className="inline-flex items-center justify-end gap-2.5 w-full">
        <span aria-hidden="true" className="hidden sm:block h-1.5 w-20 rounded-full bg-slate-100 overflow-hidden">
          <span className="block h-full rounded-full" style={{ width: `${((value || 0) / maxRate) * 100}%`, background: muted ? '#9aa7b8' : NAVY }} />
        </span>
        <span className="w-12">{fmtPct(value)}</span>
      </span>
    </td>
  );

  const mobileRows = overview
    ? [...rows, { country: '', region: 'All regions', total: true, campaigns: overview.campaignsCreated, views: overview.views, priceOpinions: overview.priceOpinions, registrations: overview.registrations, engagementRate: overview.engagementRate }]
    : rows;

  return (
    <div className={`${card} overflow-hidden`}>
      {/* Phones: one block per region (the table below needs more width than a phone has). */}
      <ul className="sm:hidden divide-y divide-slate-100" aria-label="Regional breakdown">
        {mobileRows.map((r) => (
          <li key={`m-${r.country}-${r.region}`} className={`px-4 py-3.5 ${r.suppressedGroup ? 'bg-slate-50/60 text-slate-500' : ''} ${r.total ? 'bg-[#f4f7fb]' : ''}`}>
            <div className="flex items-baseline justify-between gap-3">
              <p className={`text-sm ${r.suppressedGroup ? 'italic' : 'font-medium text-[#0b1b33]'} ${r.total ? 'font-semibold text-[#001f49]' : ''}`}>
                {r.region}{r.suppressedGroup && <span aria-hidden="true"> *</span>}
                {multiCountry && r.country && <span className="ml-1.5 not-italic font-normal text-xs text-slate-500">{countryName(r.country)}</span>}
              </p>
              <p className="text-sm font-semibold tabular-nums text-[#001f49] shrink-0">{fmtPct(r.engagementRate)}</p>
            </div>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {fmtInt(r.campaigns)} campaigns · {fmtInt(r.views)} views · {fmtInt(r.priceOpinions)} opinions · {fmtInt(r.registrations)} registered
            </p>
          </li>
        ))}
      </ul>
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <caption className="sr-only">Regional breakdown of sponsored campaigns and buyer engagement</caption>
          <thead className="bg-slate-50/70 border-b border-slate-200">
            <tr>
              <th scope="col" className={`${th} text-left`}>Region</th>
              {multiCountry && <th scope="col" className={`${th} text-left`}>Country</th>}
              <th scope="col" className={`${th} text-right`}>Campaigns</th>
              <th scope="col" className={`${th} text-right`}>Views</th>
              <th scope="col" className={`${th} text-right`}>Price opinions</th>
              <th scope="col" className={`${th} text-right`}>Registered buyers</th>
              <th scope="col" className={`${th} text-right`}>Engagement rate</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const muted = !!r.suppressedGroup;
              return (
                <tr key={`${r.country}-${r.region}`} className={`border-b border-slate-100 ${muted ? 'bg-slate-50/60 text-slate-500' : 'text-[#0b1b33]'}`}>
                  <th scope="row" className={`py-3 px-4 text-left font-normal ${muted ? 'italic' : 'font-medium'}`}>
                    {r.region}{muted && <span aria-hidden="true">{' '}*</span>}
                    {muted && <span className="sr-only"> (combined group, see note below the table)</span>}
                  </th>
                  {multiCountry && <td className="py-3 px-4">{countryName(r.country)}</td>}
                  <td className={num}>{fmtInt(r.campaigns)}</td>
                  <td className={num}>{fmtInt(r.views)}</td>
                  <td className={num}>{fmtInt(r.priceOpinions)}</td>
                  <td className={num}>{fmtInt(r.registrations)}</td>
                  <RateCell value={r.engagementRate} muted={muted} />
                </tr>
              );
            })}
            {overview && (
              <tr className="bg-[#f4f7fb] text-[#001f49] font-semibold">
                <th scope="row" className="py-3 px-4 text-left">All regions</th>
                {multiCountry && <td className="py-3 px-4" />}
                <td className={num}>{fmtInt(overview.campaignsCreated)}</td>
                <td className={num}>{fmtInt(overview.views)}</td>
                <td className={num}>{fmtInt(overview.priceOpinions)}</td>
                <td className={num}>{fmtInt(overview.registrations)}</td>
                <RateCell value={overview.engagementRate} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="px-4 sm:px-5 py-3 text-xs leading-relaxed text-slate-500 border-t border-slate-100">
        {hasSuppressed && <><span aria-hidden="true">* </span>Regions with fewer than {fmtInt(thresholds?.minGroup)} campaigns are combined into one row so no small group of agents can be singled out. </>}
        If a combined row would itself have fewer than {fmtInt(thresholds?.minGroup)} campaigns it is left out, and its figures appear only in the All regions total.
      </p>
    </div>
  );
}

/* ─────────────────────────── Pricing sentiment ─────────────────────────── */

function PricingCard({ group }) {
  const title = `${CURRENCY_NAME[group.currency] || group.currency}`;
  return (
    <div className={`${card} p-6 flex flex-col`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold tracking-tight text-[#001f49]">{title}</h3>
        <span className="text-[11px] font-semibold tracking-wider text-slate-500 border border-slate-200 rounded px-1.5 py-0.5">{group.currency}</span>
      </div>

      {group.suppressed ? (
        <div className="mt-5 flex-1 rounded-lg bg-slate-50 border border-dashed border-slate-200 p-5 flex gap-3">
          <Lock className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-[#0b1b33]">Not reported for this currency</p>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">{group.suppressedReason || 'There is not yet enough eligible data to report buyer sentiment without risking identification.'}</p>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-2 gap-4">
            <div>
              <p className={eyebrow}>Median gap</p>
              <p className="mt-2 text-[2.1rem] leading-none font-semibold tracking-tight text-[#001f49] tabular-nums">{fmtGap(group.medianGapPct)}</p>
            </div>
            <div>
              <p className={eyebrow}>Within 5%</p>
              <p className="mt-2 text-[2.1rem] leading-none font-semibold tracking-tight text-[#001f49]">{fmtPct(group.withinFivePctShare, 0)}</p>
            </div>
          </div>
          <p className="mt-3 text-sm text-slate-600">{gapSentence(group.medianGapPct)}</p>

          <div className="mt-6 mb-6">
            <p className="text-xs font-medium text-slate-600 mb-3">Spread of gaps to the agent reference price</p>
            <SentimentDistribution distribution={group.distribution || []} currency={group.currency} />
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500" aria-hidden="true">
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: SENTIMENT_COLOURS[0] }} /><span className="w-2.5 h-2.5 rounded-sm -ml-1" style={{ background: SENTIMENT_COLOURS[1] }} />Below reference</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: SENTIMENT_COLOURS[2] }} />Close to reference</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: SENTIMENT_COLOURS[3] }} /><span className="w-2.5 h-2.5 rounded-sm -ml-1" style={{ background: SENTIMENT_COLOURS[4] }} />Above reference</span>
            </p>
          </div>

          <dl className="mt-auto pt-4 border-t border-slate-100 grid grid-cols-3 gap-3 text-xs">
            {[
              ['With a reference price', group.campaignsWithReference, 'campaigns'],
              ['Included', group.campaignsUsed, 'campaigns'],
              ['Included', group.opinionsUsed, 'opinions'],
            ].map(([label, n, unit]) => (
              <div key={`${label}-${unit}`}>
                <dt className="text-slate-500">{label}</dt>
                <dd className="mt-1 text-slate-500"><span className="text-base font-semibold text-[#0b1b33] tabular-nums">{fmtInt(n)}</span> {unit}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}

function PricingMethod({ pricing, thresholds }) {
  const bound = Math.round(PRICE_OPINION_RANGE_FRACTION * 100);
  return (
    <div className="rounded-xl border border-[#c9d6e6] bg-[#f3f7fc] p-5 sm:p-6">
      <div className="flex gap-3">
        <Info className="w-5 h-5 mt-0.5 text-[#001f49] shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-semibold text-[#001f49]">Buyer sentiment is not a valuation.</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-700">
            It shows how buyers&apos; price opinions compare with the price the agent set as a reference. It is not an appraisal, a market value or a prediction of sale price.
          </p>
          {pricing?.method && <p className="mt-3 text-sm leading-relaxed text-slate-700">{pricing.method}</p>}
          <ul className="mt-3 grid gap-1.5 text-sm text-slate-700 list-disc pl-5 marker:text-slate-400">
            <li>Only campaigns with an agent reference price and at least {fmtInt(thresholds?.minOpinionsPerCampaign)} genuine buyer opinions are included.</li>
            <li>A currency with fewer than {fmtInt(thresholds?.minPriceCampaigns)} eligible campaigns is not reported.</li>
            <li>Buyers choose a figure on a slider that runs {bound}% either side of the campaign price, so no single opinion can sit further than {bound}% from it.</li>
            <li>Australian and New Zealand dollar figures are always reported separately and never combined.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── Leading Your Day Agents ─────────────────────────── */

const initialsOf = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** The agent's profile photo (an https URL or, on staging, a small inline image), else their initials. */
function AgentAvatar({ name, url, size = 'md' }) {
  const dim = size === 'sm' ? 'h-9 w-9 text-xs' : 'h-10 w-10 text-sm';
  const safe = typeof url === 'string' && (/^https:\/\//.test(url) || /^data:image\/(jpeg|png|webp);base64,/.test(url));
  return (
    <span className={`${dim} shrink-0 overflow-hidden rounded-full bg-[#001f49] text-white font-semibold flex items-center justify-center ring-2 ring-white shadow-sm`} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {safe ? <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" referrerPolicy="no-referrer" /> : initialsOf(name)}
    </span>
  );
}

const AGENT_COLS = [
  ['campaigns', 'Campaigns activated'],
  ['priceOpinions', 'Price opinions'],
  ['views', 'Views'],
  ['registrations', 'Registered buyers'],
];

function TopAgents({ agents }) {
  const th = `${eyebrow} font-semibold py-3 px-4`;
  return (
    <div className={`${card} overflow-hidden`} data-testid="leading-agents">
      <ol className="sm:hidden divide-y divide-slate-100" aria-label="Leading Your Day Agents">
        {agents.map((a) => (
          <li key={`m-${a.rank}-${a.name}`} className="px-4 py-3.5">
            <div className="flex items-center gap-3">
              <span className="w-5 text-sm tabular-nums text-slate-500 shrink-0">{a.rank}</span>
              <AgentAvatar name={a.name} url={a.avatarUrl} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[#0b1b33]">{a.name}</p>
                <p className="text-xs text-slate-500">{a.office || 'Harcourts'} · {countryName(a.country)}</p>
              </div>
            </div>
            <dl className="mt-2.5 ml-8 grid grid-cols-4 gap-2 text-center">
              {AGENT_COLS.map(([k, label]) => (
                <div key={k} className="rounded-lg bg-slate-50 px-1 py-1.5">
                  <dt className="text-[10px] leading-tight text-slate-500">{label}</dt>
                  <dd className={`mt-0.5 text-sm tabular-nums ${k === 'priceOpinions' ? 'font-semibold text-[#001f49]' : 'text-slate-700'}`}>{fmtInt(a[k])}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-sm min-w-[760px]">
          <caption className="sr-only">Leading Your Day Agents, ranked by genuine buyer price opinions</caption>
          <thead className="bg-slate-50/70 border-b border-slate-200">
            <tr>
              <th scope="col" className={`${th} text-left w-14`}>Rank</th>
              <th scope="col" className={`${th} text-left`}>Agent</th>
              <th scope="col" className={`${th} text-left`}>Office</th>
              <th scope="col" className={`${th} text-left`}>Country</th>
              {AGENT_COLS.map(([k, label]) => <th key={k} scope="col" className={`${th} text-right`}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {agents.map((a) => (
              <tr key={`${a.rank}-${a.name}`} className="border-b border-slate-100 last:border-b-0">
                <td className="py-3 px-4 tabular-nums text-slate-500">{a.rank}</td>
                <th scope="row" className="py-3 px-4 text-left font-medium text-[#0b1b33]">
                  <span className="flex items-center gap-3"><AgentAvatar name={a.name} url={a.avatarUrl} />{a.name}</span>
                </th>
                <td className="py-3 px-4 text-slate-600">{a.office || 'Harcourts'}</td>
                <td className="py-3 px-4 text-slate-600">{countryName(a.country)}</td>
                {AGENT_COLS.map(([k]) => (
                  <td key={k} className={`py-3 px-4 text-right tabular-nums ${k === 'priceOpinions' ? 'font-semibold text-[#001f49]' : ''}`}>{fmtInt(a[k])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ─────────────────────────── Shell ─────────────────────────── */

// `className` must include the display class (e.g. 'inline-flex' or 'hidden md:inline-flex'), so they never conflict.
export function SyntheticBadge({ className = 'inline-flex' }) {
  return (
    <span className={`items-center gap-1.5 rounded-full bg-[#c9a227] text-[#1f1600] px-3 py-1 text-xs font-semibold ${className}`} data-testid="synthetic-badge">
      <FlaskConical className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
      Synthetic demonstration data
    </span>
  );
}

export function Wordmark({ className = '' }) {
  // Text wordmark only: no Harcourts logo is used until Harcourts supplies and approves one.
  return <span className={`font-semibold tracking-tight ${className}`}>{YOURDAY.partner.name}</span>;
}

export function PageChrome({ children, onSignOut, synthetic }) {
  return (
    <div className="min-h-screen bg-[#f5f7fa] text-[#0b1b33] font-sans">
      <div className="bg-[#001f49] text-white">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Wordmark className="text-[1.35rem]" />
            <span aria-hidden="true" className="h-5 w-px bg-white/25" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/75 truncate">{YOURDAY.shortName} 2027</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {synthetic && <SyntheticBadge className="hidden md:inline-flex" />}
            {onSignOut && (
              <button type="button" onClick={onSignOut} aria-label="Sign out" data-testid="yd-sign-out" className="flex items-center gap-2 px-2.5 py-2 text-[13px] text-white/75 hover:text-white">
                <LogOut className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            )}
          </div>
        </div>
      </div>
      <p role="note" className="bg-[#00183a] text-white/70 text-[11px] sm:text-xs text-center px-4 py-2">{YOURDAY.conceptNotice}</p>
      {children}
    </div>
  );
}

export default function LeadershipIntelligenceView({ data, onCountryChange, onSignOut, busy = false }) {
  const o = data.overview || {};
  const scope = data.scope || { allowed: [], selected: 'ALL', canCombine: false };
  const countries = data.countries || [];
  const multiCountry = countries.length > 1 || (data.regions || []).some((r) => r.country !== (data.regions || [])[0]?.country);
  const scopeLabel = scope.selected === 'ALL' ? (scope.allowed || []).map(countryName).join(' and ') : countryName(scope.selected);
  const pricingGroups = data.pricing?.byCurrency || [];
  const topAgents = data.topAgents || [];
  const notes = data.notes || [];

  return (
    <PageChrome onSignOut={onSignOut} synthetic={data.synthetic}>
      <header className="bg-[#001f49] text-white">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-8 pt-10 pb-12 sm:pt-14 sm:pb-16">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#00aeef]">National leadership report</p>
          <h1 className="mt-3 text-[2rem] leading-[1.1] sm:text-5xl font-semibold tracking-tight text-balance">{data.event?.name || YOURDAY.name}</h1>
          <p className="mt-4 text-sm sm:text-base text-white/75 max-w-2xl leading-relaxed">
            Sponsored campaign activity and buyer engagement across the {scope.selected === 'ALL' ? 'network' : `${{ AU: 'Australian', NZ: 'New Zealand' }[scope.selected] || scopeLabel} network`}, prepared for Harcourts leadership.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-white/60">
            {data.synthetic && <SyntheticBadge className="inline-flex md:hidden" />}
            <span>{scopeLabel}</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span>Generated {fmtStamp(data.generatedAt, data.timezone)}</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span>{tzLabel(data.timezone)} time</span>
          </div>
        </div>
      </header>

      <main className="max-w-[1240px] mx-auto px-4 sm:px-8 pb-16">
        <div className="-mt-6 relative z-10 rounded-xl bg-white border border-slate-200 shadow-sm px-4 sm:px-5 py-3.5">
          <CountryFilter scope={scope} onChange={onCountryChange} busy={busy} />
        </div>

        <div aria-busy={busy} className={`transition-opacity duration-200 ${busy ? 'opacity-60' : 'opacity-100'}`}>
          <Section id="participation" eyebrowText="Sponsorship" title="Participation and utilisation" subtitle="How much of the sponsorship has been taken up, and by how much of the network.">
            <div className="grid lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7"><UtilisationCard sponsorship={o.sponsorship} /></div>
              <div className="lg:col-span-5 flex flex-col gap-4">
                <StatRow label="Participating agents" value={fmtInt(o.participatingAgents)} hint="Approved agents taking part" />
                <StatRow label="Participating offices" value={fmtInt(o.participatingOffices)} hint="Offices with a participating agent" />
                <StatRow label="Active sponsored campaigns" value={fmtInt(o.activeCampaigns)} hint={`Of ${fmtInt(o.campaignsCreated)} sponsored campaigns created`} />
              </div>
            </div>
          </Section>

          <Section id="engagement" eyebrowText="Buyers" title="Buyer engagement" subtitle="What buyers did on sponsored campaigns. Engagement rate is price opinions divided by views; registration rate is registered buyers divided by views.">
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
              <div className="col-span-2 md:col-span-1 grid"><Stat label="Views" value={fmtInt(o.views)} hint="Suspected link scanners excluded" /></div>
              <Stat label="Genuine price opinions" value={fmtInt(o.priceOpinions)} hint="From real buyers only" />
              <Stat label="Registered buyers" value={fmtInt(o.registrations)} hint="Buyers who registered interest" />
              <Stat label="Engagement rate" value={fmtPct(o.engagementRate)} hint="Price opinions ÷ views" />
              <Stat label="Registration rate" value={fmtPct(o.registrationRate)} hint="Registered buyers ÷ views" />
            </div>
          </Section>

          <Section id="momentum" eyebrowText="Momentum" title="Activation and weekly performance">
            <div className="grid gap-4">
              <ActivationChart activation={data.activation || []} cap={o.sponsorship?.cap} showCap={scope.selected === 'ALL' && Number.isFinite(o.sponsorship?.cap)} />
              <WeeklyPerformance weekly={data.weekly || []} />
            </div>
          </Section>

          {countries.length > 1 && (
            <Section id="countries" eyebrowText="Countries" title="Australia and New Zealand" subtitle="Side by side, in counts and rates only.">
              <CountryComparison countries={countries} />
            </Section>
          )}

          <Section id="regions" eyebrowText="Regions" title="Regional breakdown" subtitle="Sponsored campaigns and buyer engagement by region, largest first.">
            <RegionTable regions={data.regions || []} overview={o} thresholds={data.thresholds} multiCountry={multiCountry} />
          </Section>

          <Section id="pricing" eyebrowText="Pricing" title="Buyer pricing sentiment" subtitle="How buyers' price opinions compare with the agent's reference price, reported separately for each currency.">
            <PricingMethod pricing={data.pricing} thresholds={data.thresholds} />
            {pricingGroups.length > 0 ? (
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                {pricingGroups.map((g) => <PricingCard key={g.currency} group={g} />)}
              </div>
            ) : (
              <p className={`${card} mt-4 p-6 text-sm text-slate-500`}>No pricing sentiment is available for this selection yet.</p>
            )}
          </Section>

          {topAgents.length > 0 && (
            <Section id="agents" eyebrowText="Leaderboard" title="Leading Your Day Agents" subtitle={`Participating ${multiCountry ? 'Australian and New Zealand' : data.scope?.selected === 'NZ' ? 'New Zealand' : 'Australian'} agents, ranked by genuine buyer price opinions, then registered buyers. Campaign totals only: never a buyer, an individual opinion or a vendor.`}>
              <TopAgents agents={topAgents} />
            </Section>
          )}

          <Section id="notes" eyebrowText="Methodology" title="Notes and definitions">
            <div className={`${card} p-5 sm:p-6`}>
              {notes.length > 0 && (
                <ul className="grid gap-2 text-sm leading-relaxed text-slate-700 list-disc pl-5 marker:text-slate-400">
                  {notes.map((n) => <li key={n}>{n}</li>)}
                </ul>
              )}
              <p className={`${notes.length ? 'mt-4 pt-4 border-t border-slate-100' : ''} text-xs text-slate-500`}>
                Small-group protection: regions under {fmtInt(data.thresholds?.minGroup)} campaigns are combined; pricing needs {fmtInt(data.thresholds?.minOpinionsPerCampaign)}+ opinions per campaign and {fmtInt(data.thresholds?.minPriceCampaigns)}+ campaigns per currency. Buyer identities, individual opinion amounts, vendor details and property addresses are never included in this report.
              </p>
            </div>
          </Section>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-8 py-6 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <p><Wordmark className="text-[#001f49] text-sm" /> <span className="ml-1">{YOURDAY.shortName} 2027 · Leadership intelligence</span></p>
          <p>Powered by Premarket</p>
        </div>
      </footer>
    </PageChrome>
  );
}
