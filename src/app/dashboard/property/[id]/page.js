'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useParams } from 'next/navigation';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAgent } from '../../../hooks/useRequireAgent';
import { authFetch } from '../../../utils/authFetch';
import { db, auth } from '../../../firebase/clientApp';
import { signOut as firebaseSignOut } from 'firebase/auth';
import { loginUrlForCurrentPage } from '../../../utils/loginRedirect';
import {
  getRegistrationIdFromSearch,
  registrationElementId,
  findRegistration,
  HIGHLIGHT_SCROLL_DELAYS,
} from '../../../utils/registrationHighlight';
import {
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  deleteField,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Eye,
  Heart,
  MessageSquare,
  Users,
  TrendingUp,
  Home,
  Bed,
  Bath,
  Car,
  ChevronLeft,
  ChevronRight,
  ToggleLeft,
  ToggleRight,
  Trash2,
  BarChart3,
  PieChart,
  Clock,
  DollarSign,
  UserCheck,
  UserX,
  Link2,
  Check,
  ExternalLink,
  Pencil,
  Archive,
  Send,
  FileText,
  Mail,
  X,
  MoreVertical,
  Tablet,
  Copy,
  Loader2,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  Sparkles,
  Download,
} from 'lucide-react';
import { formatPrice, formatDate, formatReportDay } from '../../../utils/formatters';
import { reportDayDate, reportDayLabelZone, labelCurrency, currencyForCountry } from '../../../utils/campaignCountry';

// A price in the campaign's own currency: "$1,250,000" for Australia (unchanged), "NZ$1,250,000" for New Zealand.
const money = (value, country) => labelCurrency(formatPrice(value), currencyForCountry(country));
import { ReportSkeleton } from '../../components/PageSkeletons';
import { exclusionNotice } from '../../../utils/opinionExclusion';
import { useCampaignLink, campaignLink, displayLink } from '../../../utils/useShortLinks';
import { CampaignPageLink, useCampaignLinkCopy } from '../../../components/CampaignLinks';
import ChannelPerformance from '../../../components/ChannelPerformance';
import YourDayReportBanner from '../../../components/yourday/YourDayReportBanner';
import { useCampaignEventBrand } from '../../../utils/fetchCampaignEventBrands';


// --- Engagement Stat Card ---
function EngagementCard({ label, value, icon: Icon }) {
  return (
    <div className="rounded-xl p-5 bg-white border border-slate-200">
      <div className="flex items-center justify-between mb-2">
        <div className="w-9 h-9 bg-slate-100 rounded-lg flex items-center justify-center">
          <Icon className="w-4.5 h-4.5 text-slate-500" />
        </div>
      </div>
      <div className="text-3xl font-bold text-slate-900">{value}</div>
      <div className="text-xs font-medium text-slate-500 mt-1">{label}</div>
    </div>
  );
}

// --- Median Price Card ---
function MedianCard({ label, value, country }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs font-medium text-slate-500 mb-1">{label}</div>
      <div className="text-lg font-bold text-slate-900">{value ? money(value, country) : '--'}</div>
    </div>
  );
}

// --- Media Gallery (Video + Images) ---
function MediaGallery({ images, videoUrl }) {
  const [current, setCurrent] = useState(0);
  const hasVideo = !!videoUrl;
  const imageList = images || [];
  // Video is slide 0 if it exists, images follow
  const totalSlides = imageList.length + (hasVideo ? 1 : 0);
  const isVideoSlide = hasVideo && current === 0;
  const imageIndex = hasVideo ? current - 1 : current;

  return (
    <div className="relative w-full rounded-xl overflow-hidden bg-slate-100">
      {/* Video slide */}
      {isVideoSlide && (
        <div className="relative bg-black">
          <video
            src={videoUrl}
            controls
            playsInline
            preload="metadata"
            poster={imageList[0]}
            className="w-full rounded-xl"
            onError={(e) => {
              e.target.style.display = 'none';
              e.target.parentElement.innerHTML = '<div class="flex items-center justify-center py-12 text-white/60 text-sm">Video unavailable</div>';
            }}
          />
        </div>
      )}

      {/* Image slides */}
      {!isVideoSlide && imageList.length > 0 && (
        <div className="relative w-full h-64 sm:h-80">
          <Image
            src={imageList[imageIndex]}
            alt={`Property image ${imageIndex + 1}`}
            fill
            className="object-cover"
            unoptimized
          />
        </div>
      )}

      {/* Empty state */}
      {totalSlides === 0 && (
        <div className="w-full h-64 sm:h-80 flex items-center justify-center">
          <Home className="w-16 h-16 text-slate-300" />
        </div>
      )}

      {/* Navigation arrows */}
      {totalSlides > 1 && (
        <>
          <button
            onClick={() => setCurrent((c) => (c - 1 + totalSlides) % totalSlides)}
            className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 bg-black/40 hover:bg-black/60 rounded-full flex items-center justify-center text-white transition-colors z-10"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            onClick={() => setCurrent((c) => (c + 1) % totalSlides)}
            className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 bg-black/40 hover:bg-black/60 rounded-full flex items-center justify-center text-white transition-colors z-10"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10">
            {Array.from({ length: totalSlides }).map((_, i) => (
              <button
                key={i}
                onClick={() => setCurrent(i)}
                className={`w-2 h-2 rounded-full transition-all ${
                  i === current ? 'bg-white w-4' : 'bg-white/50'
                }`}
              />
            ))}
          </div>
        </>
      )}

      {/* Slide counter + label */}
      {totalSlides > 0 && (
        <div className="absolute top-3 right-3 px-2.5 py-1 bg-black/50 rounded-lg text-white text-xs font-medium z-10">
          {isVideoSlide ? 'Video' : `${imageIndex + 1} / ${imageList.length}`}
        </div>
      )}
    </div>
  );
}

// --- Price Distribution Bar ---
function PriceDistribution({ opinions, country }) {
  const amounts = opinions
    .map(o => parseFloat(o.offerAmount) || 0)
    .filter(a => a > 0)
    .sort((a, b) => a - b);

  if (amounts.length < 2) return null;

  const min = amounts[0];
  const max = amounts[amounts.length - 1];
  const range = max - min;
  if (range === 0) return null;

  // Create 5 buckets
  const bucketSize = range / 5;
  const buckets = Array(5).fill(0);
  amounts.forEach(a => {
    const idx = Math.min(Math.floor((a - min) / bucketSize), 4);
    buckets[idx]++;
  });
  const maxCount = Math.max(...buckets);

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6">
      <h3 className="text-sm font-semibold text-slate-900 mb-4 flex items-center gap-2">
        <BarChart3 className="w-4 h-4 text-slate-500" />
        Price Distribution
      </h3>
      <div className="space-y-2">
        {buckets.map((count, i) => {
          const bucketMin = min + i * bucketSize;
          const bucketMax = min + (i + 1) * bucketSize;
          const pct = maxCount > 0 ? (count / maxCount) * 100 : 0;
          return (
            <div key={i} className="flex items-center gap-3">
              <span className="text-xs text-slate-500 w-32 text-right shrink-0">
                {money(bucketMin, country)} - {money(bucketMax, country)}
              </span>
              <div className="flex-1 h-6 bg-slate-100 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.8, delay: i * 0.1 }}
                  className="h-full bg-slate-800 rounded-full"
                />
              </div>
              <span className="text-xs font-semibold text-slate-700 w-6 text-right">{count}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// --- Buyer Breakdown ---
// Counts only, from the server's separated report (opinionPrivacy.js).
function BuyerBreakdown({ summary }) {
  const total = summary?.opinions || 0;
  if (total === 0) return null;

  const seriousBuyers = { length: summary.serious || 0 };
  const passiveBuyers = { length: summary.passive || 0 };
  // Registrations are stored apart from price opinions (utils/opinionRecords.js), so the two groups can overlap:
  // the bar compares the two counts, it does not split one set of buyers.
  const both = seriousBuyers.length + passiveBuyers.length;
  const seriousPct = both ? Math.round((seriousBuyers.length / both) * 100) : 0;
  const passivePct = 100 - seriousPct;
  const fhbCount = summary.fhbCount || 0;
  const investorCount = summary.investorCount || 0;
  const seriousnessLevels = summary.seriousnessLevels || {};

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6">
      <h3 className="text-sm font-semibold text-slate-900 mb-4 flex items-center gap-2">
        <PieChart className="w-4 h-4 text-slate-500" />
        Buyer Breakdown
      </h3>

      {/* Serious vs Passive bar */}
      <div className="mb-6">
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="text-slate-900 font-semibold">Registered ({seriousBuyers.length})</span>
          <span className="text-slate-500 font-semibold">Anonymous price opinions ({passiveBuyers.length})</span>
        </div>
        <div className="h-4 bg-slate-100 rounded-full overflow-hidden flex">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${seriousPct}%` }}
            transition={{ duration: 0.8 }}
            className="bg-slate-800 rounded-l-full"
          />
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${passivePct}%` }}
            transition={{ duration: 0.8, delay: 0.2 }}
            className="bg-slate-300 rounded-r-full"
          />
        </div>
      </div>

      {/* Buyer Type Stats */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-slate-50 rounded-xl p-4 border border-slate-200">
          <div className="text-2xl font-bold text-slate-900">{fhbCount}</div>
          <div className="text-xs text-slate-500 font-medium mt-1">First Home Buyers</div>
        </div>
        <div className="bg-slate-50 rounded-xl p-4 border border-slate-200">
          <div className="text-2xl font-bold text-slate-900">{investorCount}</div>
          <div className="text-xs text-slate-500 font-medium mt-1">Investors</div>
        </div>
      </div>

      {/* Seriousness Distribution */}
      {Object.keys(seriousnessLevels).length > 0 && (
        <div className="mt-4 pt-4 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-600 mb-2">Seriousness Levels</p>
          <div className="flex items-center gap-2 flex-wrap">
            {Object.entries(seriousnessLevels)
              .sort(([a], [b]) => Number(b) - Number(a))
              .map(([level, count]) => (
                <span key={level} className="px-3 py-1.5 bg-slate-100 rounded-lg text-xs font-medium text-slate-700">
                  Level {level}: {count}
                </span>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

// --- Price Timeline ---
// Weekly medians only (weeks with at least 3 price opinions, decided on the server): a single dated price could be
// matched to the day a buyer registered, so individual prices are never plotted.
// `country`: the campaign's country; its weeks are counted in its own calendar (Brisbane for Australia, as before).
function PriceTimeline({ weekly, country }) {
  const points = useMemo(() => {
    return (weekly || [])
      .filter(w => w.weekOf && w.median > 0)
      .map(w => ({ date: reportDayDate(w.weekOf, country), price: w.median }))
      .filter(p => !isNaN(p.date.getTime()))
      .sort((a, b) => a.date - b.date);
  }, [weekly, country]);
  const labelZone = reportDayLabelZone(country);

  if (points.length < 2) return null;

  const W = 600, H = 220;
  const pad = { top: 20, right: 20, bottom: 40, left: 70 };
  const chartW = W - pad.left - pad.right;
  const chartH = H - pad.top - pad.bottom;

  const prices = points.map(p => p.price);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const priceRange = maxPrice - minPrice || 1;
  const minTime = points[0].date.getTime();
  const maxTime = points[points.length - 1].date.getTime();
  const timeRange = maxTime - minTime || 1;

  const toX = (t) => pad.left + ((t - minTime) / timeRange) * chartW;
  const toY = (p) => pad.top + chartH - ((p - minPrice) / priceRange) * chartH;

  // Y-axis labels (4 levels)
  const yLabels = [];
  for (let i = 0; i <= 3; i++) {
    const val = minPrice + (priceRange * i) / 3;
    yLabels.push({ val, y: toY(val) });
  }

  // Build line path
  const linePath = points.map((p, i) => {
    const x = toX(p.date.getTime());
    const y = toY(p.price);
    return `${i === 0 ? 'M' : 'L'}${x},${y}`;
  }).join(' ');

  // X-axis date labels (first, middle, last)
  const xLabels = [points[0], points[Math.floor(points.length / 2)], points[points.length - 1]].map(p => ({
    x: toX(p.date.getTime()),
    label: p.date.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(labelZone ? { timeZone: labelZone } : {}) }),
  }));

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6">
      <h3 className="text-sm font-semibold text-slate-900 mb-4 flex items-center gap-2">
        <TrendingUp className="w-4 h-4 text-slate-500" />
        Price Opinion Timeline
        <span className="text-xs font-normal text-slate-400">weekly median, weeks with 3+ opinions</span>
      </h3>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" preserveAspectRatio="xMidYMid meet">
        {/* Grid lines */}
        {yLabels.map((l, i) => (
          <g key={i}>
            <line x1={pad.left} y1={l.y} x2={W - pad.right} y2={l.y} stroke="#F1F5F9" strokeWidth="1" />
            <text x={pad.left - 8} y={l.y + 4} textAnchor="end" fill="#94A3B8" fontSize="10">
              {money(l.val, country)}
            </text>
          </g>
        ))}

        {/* Axes */}
        <line x1={pad.left} y1={pad.top} x2={pad.left} y2={pad.top + chartH} stroke="#CBD5E1" strokeWidth="1" />
        <line x1={pad.left} y1={pad.top + chartH} x2={W - pad.right} y2={pad.top + chartH} stroke="#CBD5E1" strokeWidth="1" />

        {/* Line */}
        <path d={linePath} fill="none" stroke="#94A3B8" strokeWidth="2" />

        {/* Dots */}
        {points.map((p, i) => {
          const x = toX(p.date.getTime());
          const y = toY(p.price);
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={4}
              fill="#F97316"
              stroke="#fff"
              strokeWidth="1.5"
            />
          );
        })}

        {/* X-axis labels */}
        {xLabels.map((l, i) => (
          <text key={i} x={l.x} y={H - 8} textAnchor="middle" fill="#94A3B8" fontSize="10">
            {l.label}
          </text>
        ))}
      </svg>

      {/* Legend */}
      <div className="flex items-center gap-4 mt-3 text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-slate-900 inline-block" />
          Serious
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-orange-500 inline-block" />
          Passive
        </span>
      </div>
    </div>
  );
}

function fmtBuyerType(type) {
  if (!type) return '--';
  const map = { cash: 'Cash', approved_finance: 'Approved Finance', pre_approval: 'Pre-Approval', not_yet: 'Not Yet' };
  return map[type] || type;
}

function fmtInterestLevel(level) {
  if (!level) return '--';
  const map = { just_browsing: 'Just Browsing', interested: 'Interested', very_interested: 'Very Interested', ready_to_buy: 'Ready to Buy' };
  return map[level] || level;
}

// nextAction replaced seriousnessLevel for registrations made after this
// change — an action to take beats a self-rated adjective. Older records
// only ever have seriousnessLevel, which the table below still shows as a
// fallback.
function fmtNextAction(action) {
  const map = { contact: 'Have the agent contact them', inspection: 'Arrange an inspection', info: 'Send more information' };
  return map[action] || null;
}

function fmtTimeframe(timeframe) {
  const map = { asap: 'ASAP', '1_3_months': '1–3 months', '3_6_months': '3–6 months', '6_12_months': '6–12+ months', just_exploring: 'Just exploring' };
  return map[timeframe] || null;
}

function fmtBudget(val, country) {
  if (!val) return null;
  const cur = currencyForCountry(country);
  if (val >= 1000000) return labelCurrency(`$${(val / 1000000).toFixed(val % 1000000 === 0 ? 0 : 1)}M`, cur);
  if (val >= 1000) return labelCurrency(`$${Math.round(val / 1000)}K`, cur);
  return money(val, country);
}

// --- Opinions Table ---
// Two lists that share nothing (built on the server, opinionPrivacy.js): registered buyers WITHOUT their price, and
// every price opinion WITHOUT any buyer, date or badge. A buyer's identity is never shown with their price opinion.
function OpinionsTable({ registrations = [], priceOpinions = [], highlightId, country }) {
  const [showAnonymous, setShowAnonymous] = useState(false);
  const [anonSortField, setAnonSortField] = useState('offerAmount');
  const [anonSortDir, setAnonSortDir] = useState('desc');

  const seriousOpinions = registrations; // newest first, from the server

  // The registration an agent was emailed about (?registration=<offerId>).
  const highlighted = findRegistration(registrations, highlightId);
  const highlightedId = highlighted?.id || null;

  // Scroll the linked registration into view once the list is on screen. The
  // table only mounts after the report data has loaded, so a slow load just
  // delays this; the later passes correct for layout shifts as images/charts
  // above finish loading on mobile. Stops the moment the person scrolls.
  useEffect(() => {
    if (!highlightedId) return undefined;
    let interacted = false;
    const stop = () => { interacted = true; };
    const events = ['wheel', 'touchmove', 'keydown', 'mousedown'];
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    const timers = HIGHLIGHT_SCROLL_DELAYS.map((ms, i) => setTimeout(() => {
      if (interacted) return;
      document.getElementById(registrationElementId(highlightedId))
        ?.scrollIntoView({ behavior: i === 0 ? 'smooth' : 'auto', block: 'center' });
    }, ms));
    return () => {
      timers.forEach(clearTimeout);
      events.forEach((e) => window.removeEventListener(e, stop));
    };
  }, [highlightedId]);

  // Amounts only, so the only sort is by amount.
  const anonymousOpinions = useMemo(() => [...priceOpinions].sort((a, b) => (
    anonSortDir === 'asc' ? a.offerAmount - b.offerAmount : b.offerAmount - a.offerAmount
  )), [priceOpinions, anonSortDir]);

  const toggleAnonSort = (field) => {
    if (anonSortField === field) {
      setAnonSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setAnonSortField(field);
      setAnonSortDir('desc');
    }
  };

  if (registrations.length === 0 && priceOpinions.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
        <MessageSquare className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <p className="text-sm text-slate-500">No buyer opinions yet</p>
      </div>
    );
  }

  const AnonSortHeader = ({ field, children }) => (
    <th
      onClick={() => toggleAnonSort(field)}
      className="text-left px-4 py-3 font-semibold text-slate-600 cursor-pointer hover:text-slate-900 select-none"
    >
      <span className="flex items-center gap-1">
        {children}
        {anonSortField === field && (
          <span className="text-xs">{anonSortDir === 'asc' ? '\u2191' : '\u2193'}</span>
        )}
      </span>
    </th>
  );

  return (
    <div className="space-y-6">
      {highlightId && !highlighted && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          We couldn&apos;t find that specific registration on this listing, so here is the full report.
        </div>
      )}

      {/* Serious / Registered Buyers */}
      {seriousOpinions.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-slate-500" />
              Registered Buyers ({seriousOpinions.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {seriousOpinions.map((op) => (
              <div
                key={op.id}
                id={registrationElementId(op.id)}
                className={`px-6 py-4 scroll-mt-28 ${op.id === highlightedId ? 'bg-amber-50 ring-2 ring-inset ring-amber-400' : ''}`}
              >
                {op.id === highlightedId && (
                  <p className="mb-2 inline-flex items-center rounded-full bg-amber-400 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-950">
                    The registration from your email
                  </p>
                )}
                {/* Top row: name/contact + registration date (never their price opinion) */}
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-900">
                        {op.name || 'Name not given'}
                      </span>
                      {op.isFirstHomeBuyer && (
                        <span className="inline-flex px-2 py-0.5 text-[10px] font-semibold rounded-full bg-slate-100 text-slate-600">FHB</span>
                      )}
                      {op.isInvestor && (
                        <span className="inline-flex px-2 py-0.5 text-[10px] font-semibold rounded-full bg-slate-100 text-slate-600">Investor</span>
                      )}
                    </div>
                    {/* The one thing to actually act on, read first — what
                        an agent needs is an instruction, not a price. */}
                    {fmtNextAction(op.nextAction) && (
                      <p className="text-sm font-semibold text-blue-700 mt-1">
                        Wants: {fmtNextAction(op.nextAction)}
                      </p>
                    )}
                    {(op.email || op.phone) && (
                      <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                        {op.email && <span>{op.email}</span>}
                        {op.phone && <span>{op.phone}</span>}
                      </div>
                    )}
                  </div>
                  {op.registeredOn && (
                    <div className="text-right shrink-0 text-xs text-slate-400">Registered {formatReportDay(op.registeredOn, country)}</div>
                  )}
                </div>

                {/* Detail grid */}
                <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2 text-xs">
                  <div>
                    <span className="text-slate-400">Finance</span>
                    <p className="font-semibold text-slate-700">{fmtBuyerType(op.buyerType)}</p>
                  </div>
                  {fmtTimeframe(op.timeframe) && (
                    <div>
                      <span className="text-slate-400">Timeframe</span>
                      <p className="font-semibold text-slate-700">{fmtTimeframe(op.timeframe)}</p>
                    </div>
                  )}
                  {/* seriousnessLevel only exists on registrations made
                      before nextAction replaced it — shown here so older
                      leads don't lose this context, never written anymore. */}
                  {op.seriousnessLevel && (
                    <div>
                      <span className="text-slate-400">Interest Level</span>
                      <p className="font-semibold text-slate-700">{fmtInterestLevel(op.seriousnessLevel)}</p>
                    </div>
                  )}
                  {op.preferredLocations?.length > 0 && (
                    <div>
                      <span className="text-slate-400">Preferred Locations</span>
                      <p className="font-semibold text-slate-700">{op.preferredLocations.join(', ')}</p>
                    </div>
                  )}
                  {op.preferredType && (
                    <div>
                      <span className="text-slate-400">Property Type</span>
                      <p className="font-semibold text-slate-700">{op.preferredType}</p>
                    </div>
                  )}
                  {op.minBedrooms && (
                    <div>
                      <span className="text-slate-400">Min Bedrooms</span>
                      <p className="font-semibold text-slate-700">{op.minBedrooms}+</p>
                    </div>
                  )}
                  {(op.minBudget || op.maxBudget) && (
                    <div>
                      <span className="text-slate-400">Budget Range</span>
                      <p className="font-semibold text-slate-700">{fmtBudget(op.minBudget, country) || 'Any'} – {fmtBudget(op.maxBudget, country) || 'Any'}</p>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Anonymous / Passive Opinions */}
      {anonymousOpinions.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <button
            onClick={() => setShowAnonymous(!showAnonymous)}
            className="w-full px-6 py-4 flex items-center justify-between hover:bg-slate-50 transition-colors"
          >
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-400" />
              Price Opinions, anonymous ({anonymousOpinions.length})
            </h3>
            <ChevronRight className={`w-4 h-4 text-slate-400 transition-transform ${showAnonymous ? 'rotate-90' : ''}`} />
          </button>
          {showAnonymous && (
            <div className="border-t border-slate-200 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <AnonSortHeader field="offerAmount">Price Opinion</AnonSortHeader>
                  </tr>
                </thead>
                <tbody>
                  {anonymousOpinions.map((op, i) => (
                    <tr key={i} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3 text-slate-700 font-semibold">
                        {money(op.offerAmount, country)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// --- Shown instead of a silent redirect when this account can't open the report ---
function AccessPanel({ kind, email, onSwitchAccount }) {
  const content = {
    denied: {
      title: "This registration isn't available to this account",
      body: 'This link was sent to the listing agent, so it only opens for their account (or an administrator of their office). No buyer details are shown here.',
    },
    notfound: {
      title: "We couldn't find that property",
      body: 'It may have been removed, or the link may be incomplete.',
    },
    error: {
      title: "We couldn't load this report",
      body: 'Something went wrong while loading. Please try again.',
    },
  }[kind] || {};

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
      <div role="alert" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-lg font-bold text-slate-900">{content.title}</h1>
        <p className="mt-2 text-sm text-slate-600">{content.body}</p>
        {kind === 'denied' && email && (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
            You&apos;re signed in as <span className="font-semibold break-all">{email}</span>.
          </p>
        )}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          {kind === 'denied' && (
            <button
              onClick={onSwitchAccount}
              className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 transition-colors"
            >
              Switch account
            </button>
          )}
          {kind === 'error' && (
            <button
              onClick={() => window.location.reload()}
              className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 transition-colors"
            >
              Try again
            </button>
          )}
          <Link
            href="/dashboard"
            className="rounded-xl bg-slate-100 px-4 py-2.5 text-center text-sm font-semibold text-slate-700 hover:bg-slate-200 transition-colors"
          >
            Go to my dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}

// --- Main Report Page ---
export default function PropertyReportPage() {
  useRequireAgent();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const params = useParams();
  const propertyId = params.id;

  const [property, setProperty] = useState(null);
  // The separated buyer report from the server (opinionPrivacy.js): anonymous prices, registrations without prices, figures.
  const [opinionReport, setOpinionReport] = useState({ priceOpinions: [], registrations: [], summary: null });
  // Team manager only: who they may email this report to (selling agent / themself, emails on file).
  const [reportRecipients, setReportRecipients] = useState([]);
  const [likes, setLikes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  // The campaign's link (premarket.homes/prop...), requested as soon as the page opens (alongside the report, not
  // after it), so it is ready before the agent can click. Copy link waits for it; it never copies the full link.
  const propNumber = useCampaignLink(propertyId);
  // The central event brand (Harcourts Your Day) when the server attributed this campaign to the event; null otherwise
  // (and never fetched where event features are off), so every other report is exactly as before.
  const eventBrand = useCampaignEventBrand(propertyId);
  const { copy: copyCampaign, copiedId, copiedKey, toast: copyToast } = useCampaignLinkCopy();
  const copied = copiedId === propertyId;
  // Marketing Channel Performance from the report (counts only, small groups already withheld by the server).
  const [channelReport, setChannelReport] = useState(null);
  const [archiving, setArchiving] = useState(false);
  const [showSoldConfirm, setShowSoldConfirm] = useState(false);
  const [markingSold, setMarkingSold] = useState(false);
  const [soldPriceInput, setSoldPriceInput] = useState('');
  const [soldDateInput, setSoldDateInput] = useState(() => new Date().toISOString().split('T')[0]);
  const [showUnsoldConfirm, setShowUnsoldConfirm] = useState(false);
  const [restoringActive, setRestoringActive] = useState(false);
  const [generatingCard, setGeneratingCard] = useState(false);
  const [showSendReport, setShowSendReport] = useState(false);
  const [sendingReport, setSendingReport] = useState(false);
  const [reportSent, setReportSent] = useState(false);
  const [reportEmail, setReportEmail] = useState('');
  const [reportName, setReportName] = useState('');
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  // True when an office administrator is viewing a member agent's listing:
  // full reporting, but no management actions (the server refuses them too).
  const [readOnly, setReadOnly] = useState(false);
  // 'team' = a colleague's listing: read-only AND buyer-redacted by the server.
  const [viewerLevel, setViewerLevel] = useState(null);
  // null | 'denied' | 'notfound' | 'error' — shown as an explanation, never a silent redirect.
  const [accessError, setAccessError] = useState(null);
  // ?registration=<offerId> from the emailed link (read client-side after mount).
  const [registrationId, setRegistrationId] = useState(null);
  useEffect(() => {
    setRegistrationId(getRegistrationIdFromSearch(window.location.search));
  }, []);

  // Redirect if not logged in
  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(loginUrlForCurrentPage());
    }
  }, [user, authLoading, router]);

  // Fetch property + offers + likes
  useEffect(() => {
    if (!user || !propertyId) return;

    const fetchData = async () => {
      setLoading(true);
      try {
        // No direct read of the property document first: only its owner and superAdmins may read it (firestore.rules);
        // the report below answers 404 for a campaign that does not exist.
        // Every viewer, the listing agent included, reads the report through the server: it checks access
        // (propertyAccessService) and separates buyer identity from price opinions (opinionPrivacy.js), so this page
        // never receives a buyer's details together with their price. Registration identity (typed details first,
        // the linked account only filling gaps) is resolved there too.
        const res = await authFetch(`/api/properties/${propertyId}/report`);
        if (!res.ok) {
          setAccessError(res.status === 403 ? 'denied' : res.status === 404 ? 'notfound' : 'error');
          return;
        }
        const report = await res.json();
        setReadOnly(report.readOnly === true);
        setViewerLevel(report.access || null);
        setReportRecipients(Array.isArray(report.reportRecipients) ? report.reportRecipients : []);
        setProperty(report.property);
        setOpinionReport({
          priceOpinions: Array.isArray(report.priceOpinions) ? report.priceOpinions : [],
          registrations: Array.isArray(report.registrations) ? report.registrations : [],
          summary: report.summary || null,
        });
        setLikes(Array.isArray(report.likes) ? report.likes : []);
        setChannelReport(report.channels || null);
      } catch (err) {
        console.error('Error fetching report data:', err);
        setAccessError('error');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [user, propertyId, router]);

  const VisibilityTag = readOnly ? 'div' : 'button';

  const toggleVisibility = async () => {
    if (!property) return;
    setToggling(true);
    try {
      const newVisibility = !property.visibility;
      await updateDoc(doc(db, 'properties', property.id), { visibility: newVisibility });
      setProperty(prev => ({ ...prev, visibility: newVisibility }));
    } catch (err) {
      console.error('Error toggling visibility:', err);
    } finally {
      setToggling(false);
    }
  };

  const handleDelete = async () => {
    if (!property) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'properties', property.id));
      router.push('/dashboard');
    } catch (err) {
      console.error('Error deleting property:', err);
      setDeleting(false);
    }
  };

  const handleArchive = async () => {
    if (!property) return;
    setArchiving(true);
    try {
      if (property.archived) {
        await updateDoc(doc(db, 'properties', property.id), { archived: false });
        setProperty(prev => ({ ...prev, archived: false }));
      } else {
        await updateDoc(doc(db, 'properties', property.id), { archived: true, visibility: false });
        router.push('/dashboard');
      }
    } catch (err) {
      console.error('Error archiving property:', err);
    } finally {
      setArchiving(false);
    }
  };

  // Marks the existing property record as sold — no duplication, no new
  // collection. Reuses the same field shape as the pre-existing
  // /dashboard/property/[id]/sold email-follow-up flow, so every place in
  // the app that already treats `archived: true` as "not active" (scoring,
  // invoicing, buyer feeds, cron jobs) picks this up automatically.
  const handleMarkSold = async () => {
    if (!property) return;
    setMarkingSold(true);
    try {
      const trimmedPrice = soldPriceInput.trim();
      const parsedPrice = trimmedPrice ? parseFloat(trimmedPrice.replace(/[^0-9.]/g, '')) : null;
      const cleanPrice = parsedPrice != null && !isNaN(parsedPrice) ? parsedPrice : null;
      const cleanDate = soldDateInput ? new Date(soldDateInput) : new Date();
      // Remember the visibility it had before being marked sold, so
      // "Move Back to Active" can restore it exactly rather than guessing.
      const preSoldVisibility = property.visibility === true;

      await updateDoc(doc(db, 'properties', property.id), {
        soldPrice: cleanPrice,
        soldAt: cleanDate,
        archived: true,
        active: false,
        visibility: false,
        archivedAt: serverTimestamp(),
        archivedReason: 'sold',
        preSoldVisibility,
      });
      setProperty(prev => ({
        ...prev,
        soldPrice: cleanPrice,
        soldAt: cleanDate,
        archived: true,
        active: false,
        visibility: false,
        archivedReason: 'sold',
        preSoldVisibility,
      }));
      setShowSoldConfirm(false);
    } catch (err) {
      console.error('Error marking property sold:', err);
      alert('Failed to mark property as sold. Please try again.');
    } finally {
      setMarkingSold(false);
    }
  };

  // Full reversal: restores the property to exactly the state a property
  // that was never marked sold would be in. Every sold-specific field is
  // removed outright (not just set to false/null) so no sold badge, sold
  // price/date, or other sold metadata can linger on the card or page.
  // Historical opinions/views/enquiries live in separate collections and
  // are never touched by this.
  const handleRestoreActive = async () => {
    if (!property) return;
    setRestoringActive(true);
    try {
      const restoredVisibility = property.preSoldVisibility === true;
      await updateDoc(doc(db, 'properties', property.id), {
        archived: false,
        active: true,
        visibility: restoredVisibility,
        archivedReason: deleteField(),
        soldPrice: deleteField(),
        soldAt: deleteField(),
        archivedAt: deleteField(),
        preSoldVisibility: deleteField(),
      });
      setProperty(prev => {
        const next = { ...prev, archived: false, active: true, visibility: restoredVisibility };
        delete next.archivedReason;
        delete next.soldPrice;
        delete next.soldAt;
        delete next.archivedAt;
        delete next.preSoldVisibility;
        return next;
      });
      setShowUnsoldConfirm(false);
    } catch (err) {
      console.error('Error restoring property to active:', err);
      alert('Failed to move property back to active. Please try again.');
    } finally {
      setRestoringActive(false);
    }
  };

  // Downloads/shares a 1080x1350 campaign-results image for this property.
  // Entirely read-only: the PNG is generated server-side from the same
  // property + offers data this Report already reads. Nothing here writes
  // to Firestore, and none of the Report's own calculations are touched.
  const handleDownloadShareableCard = async () => {
    if (!property || generatingCard) return;
    setGeneratingCard(true);
    try {
      const res = await authFetch('/api/reports/property-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propertyId: property.id }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to generate the shareable card. Please try again.');
      }

      const blob = await res.blob();
      const addressSlug = (property.formattedAddress || property.address || 'property')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'property';
      const filename = `premarket-${addressSlug}-campaign-results.png`;

      const downloadBlob = () => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      };

      let file = null;
      try {
        file = new File([blob], filename, { type: 'image/png' });
      } catch {
        // File constructor unsupported — fall through to direct download.
      }

      const canUseNativeShare = !!file
        && typeof navigator !== 'undefined'
        && typeof navigator.canShare === 'function'
        && navigator.canShare({ files: [file] });

      if (canUseNativeShare) {
        try {
          await navigator.share({
            files: [file],
            title: 'Premarket Campaign Results',
            text: property.formattedAddress || property.address || 'Premarket campaign results',
          });
        } catch (shareErr) {
          // AbortError means the agent dismissed the native share sheet —
          // respect that and do nothing further. Any other failure falls
          // back to a direct download so the agent still gets the image.
          if (shareErr?.name !== 'AbortError') {
            console.error('Native share failed, falling back to download:', shareErr);
            downloadBlob();
          }
        }
      } else {
        downloadBlob();
      }
    } catch (err) {
      console.error('Error generating shareable card:', err);
      alert(err.message || 'Failed to generate the shareable card. Please try again.');
    } finally {
      setGeneratingCard(false);
      setShowMoreMenu(false);
    }
  };

  if (authLoading || loading) return <ReportSkeleton />;

  if (!user) return null;

  if (accessError) {
    return (
      <AccessPanel
        kind={accessError}
        email={user.email}
        onSwitchAccount={async () => {
          // Only on an explicit click — never automatic. Signs out, then comes
          // back to this exact link (including ?registration=) after login.
          const destination = loginUrlForCurrentPage();
          try { await firebaseSignOut(auth); } catch (err) { console.error('Sign out failed:', err); }
          window.location.assign(destination);
        }}
      />
    );
  }

  if (!property) return null;

  // What agents paste into SMS, email and CRMs, and what Preview Listing opens: the prop link (null until known).
  const shareUrl = campaignLink(property.id, propNumber);
  const copyLink = () => copyCampaign(property.id);

  // Computed data
  // Figures from the server's separated report (opinionPrivacy.js): counts and medians that never reduce to one
  // registered buyer's price (serious/passive medians only once both groups have 3+ price opinions).
  const { priceOpinions, registrations } = opinionReport;
  const summary = opinionReport.summary || {};

  const listingPrice = parseFloat(String(property.price).replace(/[^0-9.]/g, '')) || 0;
  const combinedMedian = summary.combinedMedian || null;
  const priceDiff = combinedMedian && listingPrice
    ? ((combinedMedian - listingPrice) / listingPrice * 100).toFixed(1)
    : null;

  return (
    <div className="min-h-screen bg-slate-50">
      {copyToast}
      {/* Header */}
      <div className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3">
          <div className="flex items-center justify-between gap-3">
            {/* Left: Back + Title */}
            <div className="flex items-center gap-3 min-w-0">
              <Link href={viewerLevel === 'teamMember' ? '/dashboard/team' : viewerLevel === 'manager' || viewerLevel === 'teamManager' ? '/dashboard' : readOnly ? '/dashboard/office/team' : '/dashboard'} className="p-2 hover:bg-slate-100 rounded-lg transition-colors shrink-0">
                <ArrowLeft className="w-5 h-5 text-slate-600" />
              </Link>
              <div className="min-w-0">
                <h1 className="text-base font-bold text-slate-900 truncate">{property.title || 'Property Report'}</h1>
                <p className="text-xs text-slate-500 truncate">{property.formattedAddress || property.address}</p>
              </div>
            </div>

            {/* Right: Key actions */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Visibility toggle */}
              <VisibilityTag
                {...(readOnly ? {} : { onClick: toggleVisibility, disabled: toggling })}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  property.visibility
                    ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {property.visibility ? (
                  <>
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                    </span>
                    Public
                  </>
                ) : (
                  <>
                    <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                    Private
                  </>
                )}
              </VisibilityTag>

              {/* Copy link: one click, the campaign's prop link (anyone who can open this report may share the
                  campaign's buyer link, which is the same link buyers already receive) */}
              <button
                onClick={copyLink}
                title={shareUrl ? `Copy ${displayLink(shareUrl)}` : 'Copy campaign link'}
                aria-label="Copy campaign link"
                data-testid="copy-campaign-link"
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{copied ? 'Copied!' : 'Copy link'}</span>
              </button>

              {/* Send Report - primary action (hidden for read-only office admins; a team manager may send it to the
                  selling agent or themself, see reportRecipients) */}
              {(!readOnly || reportRecipients.length > 0) && (
              <button
                onClick={() => {
                  setShowSendReport(true); setReportSent(false);
                  setReportEmail(reportRecipients[0]?.email || ''); setReportName(reportRecipients[0]?.name || '');
                }}
                className={`${readOnly ? 'flex' : 'hidden sm:flex'} items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-orange-500 text-white hover:bg-orange-600 transition-colors`}
              >
                <Send className="w-3.5 h-3.5" />
                Send Report
              </button>
              )}

              {/* More menu */}
              <div className="relative">
                <button
                  onClick={() => setShowMoreMenu(!showMoreMenu)}
                  className="flex items-center gap-1.5 px-3 py-2 hover:bg-slate-100 rounded-lg transition-colors text-slate-500"
                >
                  <MoreVertical className="w-4 h-4" />
                  <span className="text-xs font-medium hidden sm:inline">Settings</span>
                </button>

                {showMoreMenu && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setShowMoreMenu(false)} />
                    <div className="absolute right-0 top-full mt-1 w-52 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-20">
                      {/* Copy Link */}
                      <button
                        onClick={() => { copyLink(); setShowMoreMenu(false); }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                      >
                        {copied ? <Check className="w-4 h-4 text-green-500 shrink-0" /> : <Copy className="w-4 h-4 text-slate-400 shrink-0" />}
                        <span className="flex flex-col items-start min-w-0">
                          <span>{copied ? 'Copied!' : 'Copy Link'}</span>
                          <span className="text-[11px] text-slate-400 truncate max-w-full" data-testid="campaign-link-text">{shareUrl ? displayLink(shareUrl) : 'Getting link…'}</span>
                        </span>
                      </button>
                      {/* Preview: opens the buyer page at its prop link */}
                      <CampaignPageLink
                        propertyId={property.id}
                        onClick={() => setShowMoreMenu(false)}
                        data-testid="preview-listing"
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4 text-slate-400" />
                        Preview Listing
                      </CampaignPageLink>
                      {!readOnly && (
                        <>
                      {/* iPad mode */}
                      <a
                        href={`/find-property?propertyId=${property.id}&mode=ipad`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setShowMoreMenu(false)}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                      >
                        <Tablet className="w-4 h-4 text-slate-400" />
                        Open Home (iPad)
                      </a>
                      <div className="border-t border-slate-100 my-1.5" />
                      {/* Edit */}
                      <Link
                        href={`/dashboard/edit/${property.id}`}
                        onClick={() => setShowMoreMenu(false)}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                      >
                        <Pencil className="w-4 h-4 text-slate-400" />
                        Edit Property
                      </Link>
                      {/* Send Report - mobile */}
                      <button
                        onClick={() => { setShowSendReport(true); setReportSent(false); setReportEmail(''); setReportName(''); setShowMoreMenu(false); }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors sm:hidden"
                      >
                        <Send className="w-4 h-4 text-slate-400" />
                        Send Report
                      </button>
                      {/* Download Shareable Property Card */}
                      <button
                        onClick={handleDownloadShareableCard}
                        disabled={generatingCard}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
                      >
                        {generatingCard ? (
                          <Loader2 className="w-4 h-4 text-slate-400 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4 text-slate-400" />
                        )}
                        {generatingCard ? 'Generating card...' : 'Download Shareable Property Card'}
                      </button>
                      {/* Archive */}
                      <button
                        onClick={() => { handleArchive(); setShowMoreMenu(false); }}
                        disabled={archiving}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
                      >
                        <Archive className="w-4 h-4 text-slate-400" />
                        {property.archived ? 'Unarchive' : 'Archive'}
                      </button>
                      <div className="border-t border-slate-100 my-1.5" />
                      {/* Delete */}
                      <button
                        onClick={() => { setShowDeleteConfirm(true); setShowMoreMenu(false); }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                        Delete Property
                      </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {eventBrand && (
          <YourDayReportBanner brand={eventBrand} propertyId={property.id} address={property.formattedAddress || property.address || ''} />
        )}
        {readOnly && (
          <div role="status" className="flex items-start gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
            <Eye className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              {viewerLevel === 'manager' ? (
                <>
                  <span className="font-semibold">Viewing as the campaign&apos;s BSO</span>
                  <span className="text-indigo-800"> — this report is read-only. Edit the campaign, its photos and its buyer link from your Dashboard.</span>
                </>
              ) : viewerLevel === 'teamManager' ? (
                <>
                  <span className="font-semibold">Viewing as a team manager</span>
                  <span className="text-indigo-800"> — edit the campaign, its photos and its buyer link from your Dashboard. You can email this report to the selling agent or to yourself.</span>
                </>
              ) : viewerLevel !== 'teamMember' ? (
                <>
                  <span className="font-semibold">Viewing as office admin</span>
                  <span className="text-indigo-800"> — read-only. You can review this listing&apos;s reporting, but only the listing agent can edit or manage it.</span>
                </>
              ) : (
                <>
                  <span className="font-semibold">Viewing a teammate&apos;s listing</span>
                  <span className="text-indigo-800"> — read-only. Buyer names and contact details are hidden, and only the listing agent can edit or manage it.</span>
                </>
              )}
            </div>
          </div>
        )}

        {/* Property Header */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Media Gallery (Video + Images) */}
          <div className="lg:col-span-3">
            <MediaGallery
              images={property.imageUrls}
              videoUrl={property.aiVideo?.url || property.videoUrl}
            />
          </div>

          {/* Property Info */}
          <div className="lg:col-span-2 space-y-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className={`inline-flex px-2.5 py-1 text-xs font-semibold rounded-full ${
                  property.archivedReason === 'sold'
                    ? 'bg-emerald-100 text-emerald-700'
                    : property.archived
                      ? 'bg-amber-100 text-amber-700'
                      : property.visibility
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-500'
                }`}>
                  {property.archivedReason === 'sold' ? 'Sold' : property.archived ? 'Archived' : property.visibility ? 'Public' : 'Private'}
                </span>
              </div>
              <h2 className="text-xl font-bold text-slate-900 mb-1">
                {property.title || property.formattedAddress || property.address || 'Property'}
              </h2>
              <p className="text-sm text-slate-500 mb-3">{property.formattedAddress || property.address}</p>
              <p className="text-2xl font-bold text-slate-900 mb-4">{money(property.price, property?.country)}</p>
            </div>

            <div className="flex items-center gap-4 text-sm text-slate-600">
              {property.bedrooms != null && (
                <span className="flex items-center gap-1.5"><Bed className="w-4 h-4 text-slate-400" />{property.bedrooms} Bed</span>
              )}
              {property.bathrooms != null && (
                <span className="flex items-center gap-1.5"><Bath className="w-4 h-4 text-slate-400" />{property.bathrooms} Bath</span>
              )}
              {property.carSpaces != null && (
                <span className="flex items-center gap-1.5"><Car className="w-4 h-4 text-slate-400" />{property.carSpaces} Car</span>
              )}
            </div>

          </div>
        </div>

        {/* Engagement Overview */}
        <div>
          <h3 className="text-lg font-bold text-slate-900 mb-3">Engagement</h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <EngagementCard label="Total Views" value={property.stats?.views || 0} icon={Eye} />
            <EngagementCard label="Total Likes" value={likes.length} icon={Heart} />
            <EngagementCard label="Price Opinions" value={summary.opinions || 0} icon={MessageSquare} />
            <EngagementCard label="Serious Buyers" value={summary.serious || 0} icon={UserCheck} />
          </div>
          {exclusionNotice(summary.excluded) && (
            <p data-testid="opinion-exclusion-notice" className="mt-3 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
              <strong>Note:</strong> {exclusionNotice(summary.excluded)}
            </p>
          )}
        </div>

        {/* Marketing Channel Performance: Email / SMS / General links and how each performed */}
        <ChannelPerformance
          propertyId={property.id}
          propNumber={propNumber}
          channels={channelReport}
          copy={copyCampaign}
          copiedKey={copiedKey}
        />

        {/* Price Intelligence */}
        <div>
          <h3 className="text-lg font-bold text-slate-900 mb-3">Price Intelligence</h3>

          {/* Listing vs Median comparison */}
          {listingPrice > 0 && combinedMedian > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-6 mb-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-sm text-slate-500 mb-1">Listing Price</p>
                  <p className="text-2xl font-bold text-slate-900">{money(listingPrice, property?.country)}</p>
                </div>
                <div className="text-center">
                  <p className="text-sm text-slate-500 mb-1">vs Median Opinion</p>
                  <p className={`text-lg font-bold ${
                    priceDiff > 0 ? 'text-slate-900' : priceDiff < 0 ? 'text-slate-900' : 'text-slate-600'
                  }`}>
                    {priceDiff > 0 ? '+' : ''}{priceDiff}%
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-slate-500 mb-1">Combined Median</p>
                  <p className="text-2xl font-bold text-slate-900">{money(combinedMedian, property?.country)}</p>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
            <MedianCard label="Serious Buyer Median" value={summary.seriousMedian} country={property?.country} />
            <MedianCard label="Passive Buyer Median" value={summary.passiveMedian} country={property?.country} />
            <MedianCard label="Combined Median" value={combinedMedian} country={property?.country} />
          </div>
          {summary.serious > 0 && !summary.seriousMedian && (
            <p className="text-xs text-slate-400 -mt-2 mb-4">
              Registrations are stored separately from price opinions, so a registered buyer&apos;s price is never known. Serious and passive medians only use older opinions recorded with a registration, and only when each group has at least {summary.minGroup || 3}.
            </p>
          )}

          {/* Price Range */}
          {summary.priceCount > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Lowest Opinion</p>
                <p className="text-sm font-bold text-slate-900">{money(summary.priceMin, property?.country)}</p>
              </div>
              <div className="flex-1 mx-4 h-2 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-slate-300 via-slate-500 to-slate-800 rounded-full" />
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Highest Opinion</p>
                <p className="text-sm font-bold text-slate-900">{money(summary.priceMax, property?.country)}</p>
              </div>
            </div>
          )}
        </div>

        {/* Price Distribution + Buyer Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <PriceDistribution opinions={priceOpinions} country={property?.country} />
          <BuyerBreakdown summary={summary} />
        </div>

        {/* Price Timeline */}
        <PriceTimeline weekly={summary.weekly} country={property?.country} />

        {/* Opinions Table */}
        <OpinionsTable registrations={registrations} priceOpinions={priceOpinions} highlightId={registrationId} country={property?.country} />

        {/* Sold Status Action — internal agent/admin control, never shown on the public property page; hidden for read-only office admins */}
        {!readOnly && (
        <div className="bg-white rounded-xl border border-slate-200 p-6">
          {property.archivedReason === 'sold' ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 mb-1">This property is marked as sold</p>
                <p className="text-xs text-slate-500">
                  {property.soldPrice ? `Sold for ${money(property.soldPrice, property?.country)}` : 'Sold price not recorded'}
                  {property.soldAt ? ` · ${formatDate(property.soldAt)}` : ''}
                </p>
              </div>
              <button
                onClick={() => setShowUnsoldConfirm(true)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-semibold text-sm hover:bg-slate-200 transition-colors flex items-center justify-center gap-2 shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
                Move Back to Active
              </button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 mb-1">Sold this property?</p>
                <p className="text-xs text-slate-500">Mark it as sold to move it out of your active campaigns and into the Sold section.</p>
              </div>
              <button
                onClick={() => { setSoldPriceInput(''); setSoldDateInput(new Date().toISOString().split('T')[0]); setShowSoldConfirm(true); }}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold text-sm hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2 shrink-0"
              >
                <CheckCircle2 className="w-4 h-4" />
                Mark as Sold
              </button>
            </div>
          )}
        </div>
        )}
      </div>

      {/* Mark as Sold Confirmation Modal */}
      <AnimatePresence>
        {showSoldConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
            onMouseDown={(e) => { if (e.target === e.currentTarget && !markingSold) setShowSoldConfirm(false); }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full"
            >
              <div className="w-12 h-12 bg-emerald-50 rounded-xl flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 text-center mb-2">Mark this property as sold?</h3>
              <p className="text-sm text-slate-500 text-center mb-5">
                It will move out of your active campaigns into the Sold section. All existing opinions, views and reports are preserved.
              </p>
              <div className="space-y-3 mb-6">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Sale Price <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <div className="relative">
                    <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={soldPriceInput}
                      onChange={(e) => setSoldPriceInput(e.target.value)}
                      placeholder="e.g. 850000"
                      className="w-full pl-9 pr-3 py-2.5 border border-slate-200 rounded-xl text-sm text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Sale Date</label>
                  <input
                    type="date"
                    value={soldDateInput}
                    onChange={(e) => setSoldDateInput(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  />
                </div>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowSoldConfirm(false)}
                  disabled={markingSold}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-semibold hover:bg-slate-200 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleMarkSold}
                  disabled={markingSold}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-700 transition-colors disabled:opacity-50"
                >
                  {markingSold ? 'Confirming...' : 'Confirm Sold'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Move Back to Active Confirmation Modal */}
      <AnimatePresence>
        {showUnsoldConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
            onMouseDown={(e) => { if (e.target === e.currentTarget && !restoringActive) setShowUnsoldConfirm(false); }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full"
            >
              <div className="w-12 h-12 bg-slate-100 rounded-xl flex items-center justify-center mx-auto mb-4">
                <RotateCcw className="w-6 h-6 text-slate-600" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 text-center mb-2">Move back to active?</h3>
              <p className="text-sm text-slate-500 text-center mb-6">
                This property will return to your active campaigns. Its sold price and date are kept, not deleted.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowUnsoldConfirm(false)}
                  disabled={restoringActive}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-semibold hover:bg-slate-200 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleRestoreActive}
                  disabled={restoringActive}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-slate-900 text-white font-semibold hover:bg-slate-800 transition-colors disabled:opacity-50"
                >
                  {restoringActive ? 'Restoring...' : 'Move Back to Active'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {showDeleteConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
            onMouseDown={(e) => { if (e.target === e.currentTarget) setShowDeleteConfirm(false); }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full"
            >
              <div className="w-12 h-12 bg-red-50 rounded-xl flex items-center justify-center mx-auto mb-4">
                <Trash2 className="w-6 h-6 text-red-500" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 text-center mb-2">Delete Property</h3>
              <p className="text-sm text-slate-500 text-center mb-6">
                Are you sure? This action cannot be undone. All data associated with this property will be permanently removed.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-semibold hover:bg-slate-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDelete}
                  disabled={deleting}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-red-500 text-white font-semibold hover:bg-red-600 transition-colors disabled:opacity-50"
                >
                  {deleting ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Send Report Modal */}
      <AnimatePresence>
        {showSendReport && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
            onMouseDown={(e) => { if (e.target === e.currentTarget && !sendingReport) setShowSendReport(false); }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full"
            >
              {reportSent ? (
                <div className="text-center py-4">
                  <motion.div
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                    className="w-14 h-14 bg-green-50 rounded-full flex items-center justify-center mx-auto mb-4"
                  >
                    <Check className="w-7 h-7 text-green-500" />
                  </motion.div>
                  <h3 className="text-lg font-bold text-slate-900 mb-1">Report Sent!</h3>
                  <p className="text-sm text-slate-500 mb-5">The report has been emailed to {reportEmail}</p>
                  <button
                    onClick={() => setShowSendReport(false)}
                    className="px-6 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-semibold hover:bg-slate-200 transition-colors"
                  >
                    Done
                  </button>
                </div>
              ) : (
                <>
                  <button
                    onClick={() => setShowSendReport(false)}
                    className="absolute top-4 right-4 p-1 hover:bg-slate-100 rounded-lg transition-colors text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <div className="w-12 h-12 bg-orange-50 rounded-xl flex items-center justify-center mx-auto mb-4">
                    <FileText className="w-6 h-6 text-orange-500" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 text-center mb-1">Send Report</h3>
                  <p className="text-sm text-slate-500 text-center mb-5">Email a PDF report with property insights and buyer data.</p>
                  {reportRecipients.length > 0 ? (
                    // Team manager: only the selling agent or themself (account emails on file; the server checks too).
                    <fieldset className="space-y-2 mb-5">
                      <legend className="block text-xs font-semibold text-slate-600 mb-1.5">Send to</legend>
                      {reportRecipients.map((r) => (
                        <label key={r.email} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 cursor-pointer">
                          <input type="radio" name="report-recipient" checked={reportEmail === r.email}
                            onChange={() => { setReportEmail(r.email); setReportName(r.name || ''); }} />
                          <span className="min-w-0">
                            <span className="font-semibold">{r.role === 'me' ? 'Me' : r.name || 'Selling agent'}</span>
                            <span className="text-slate-500">{r.role === 'me' ? '' : ' · selling agent'} · {r.email}</span>
                          </span>
                        </label>
                      ))}
                    </fieldset>
                  ) : (
                  <div className="space-y-3 mb-5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">Recipient Name</label>
                      <input
                        type="text"
                        value={reportName}
                        onChange={(e) => setReportName(e.target.value)}
                        placeholder="e.g. John Smith"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-400 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">Email Address</label>
                      <input
                        type="email"
                        value={reportEmail}
                        onChange={(e) => setReportEmail(e.target.value)}
                        placeholder="e.g. john@example.com"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-400 transition-all"
                      />
                    </div>
                  </div>
                  )}
                  <div className="flex gap-3">
                    <button
                      onClick={() => setShowSendReport(false)}
                      disabled={sendingReport}
                      className="flex-1 px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-semibold hover:bg-slate-200 transition-colors disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={async () => {
                        if (!reportEmail) return;
                        setSendingReport(true);
                        try {
                          const res = await authFetch('/api/send-report', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ email: reportEmail, name: reportName, propertyId: property.id }),
                          });
                          if (!res.ok) throw new Error('Failed to send');
                          setReportSent(true);
                        } catch (err) {
                          console.error('Error sending report:', err);
                          alert('Failed to send report. Please try again.');
                        } finally {
                          setSendingReport(false);
                        }
                      }}
                      disabled={sendingReport || !reportEmail}
                      className="flex-1 px-4 py-2.5 rounded-xl bg-orange-500 text-white font-semibold hover:bg-orange-600 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      {sendingReport ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" />
                          Sending...
                        </>
                      ) : (
                        <>
                          <Mail className="w-4 h-4" />
                          Send
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
