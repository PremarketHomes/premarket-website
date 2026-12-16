'use client';

import { useId, useState } from 'react';
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, LabelList,
} from 'recharts';
import { NAVY, fmtInt, fmtTick, fmtDay, fmtWeek, wholePercents } from './format';

// Chart chrome (light surface). Text never wears a series colour; marks do.
const INK_2 = '#5b6676'; // secondary ink: axis ticks, legends, captions
const GRID = '#e8ecf1'; // hairline grid
const AXIS = { stroke: INK_2, fontSize: 11, tickLine: false, axisLine: false };

// Diverging scale for the buyer-sentiment distribution: blue arm (below the agent's reference price), neutral grey
// midpoint (within 5%), gold arm (above). Arms validated as ordinal ramps; the midpoint sits >= 16 ΔE from both neighbours.
// Every bar also carries its bucket name and share as text, so colour never carries the meaning alone.
export const SENTIMENT_COLOURS = ['#173f7a', '#4a8ad6', '#c4c4c4', '#d6a21f', '#8a5f00'];

export const eyebrow = 'text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500';

/** Accessible chart frame: title, definition, a text summary for screen readers, and a Chart/Table toggle. */
export function ChartFrame({ title, definition, summary, table, children, className = '' }) {
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  return (
    <figure className={`bg-white rounded-xl border border-slate-200 p-5 sm:p-6 ${className}`} aria-labelledby={`${id}-t`} aria-describedby={summary ? `${id}-s` : undefined}>
      <div className="flex items-start justify-between gap-4">
        <figcaption>
          <h3 id={`${id}-t`} className="text-[15px] font-semibold text-[#0b1b33] tracking-tight">{title}</h3>
          {definition && <p className="mt-1 text-xs leading-relaxed text-slate-500 max-w-xl">{definition}</p>}
          {summary && <p id={`${id}-s`} className="sr-only">{summary}</p>}
        </figcaption>
        {table && (
          <button
            type="button"
            onClick={() => setAsTable((v) => !v)}
            aria-pressed={asTable}
            className="shrink-0 text-xs font-medium text-slate-500 hover:text-[#001f49] underline underline-offset-4 decoration-slate-300"
          >
            {asTable ? 'Show chart' : 'Show table'}
          </button>
        )}
      </div>
      <div className="mt-4">{asTable ? <div className="overflow-x-auto">{table}</div> : children}</div>
    </figure>
  );
}

export function DataTable({ caption, cols, rows, rowKey }) {
  return (
    <table className="w-full text-sm">
      {caption && <caption className="sr-only">{caption}</caption>}
      <thead>
        <tr className="border-b border-slate-200">
          {cols.map((c, i) => (
            <th key={c.key} scope="col" className={`${eyebrow} font-semibold py-2 pr-3 ${i === 0 ? 'text-left' : 'text-right'}`}>{c.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={rowKey(r)} className="border-b border-slate-100 last:border-b-0">
            {cols.map((c, i) => (
              <td key={c.key} className={`py-1.5 pr-3 tabular-nums text-slate-700 ${i === 0 ? 'text-left' : 'text-right'}`}>{c.render ? c.render(r) : r[c.key]}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Tooltip: the value leads, the label follows; a short line key in the mark colour carries identity. */
function TipBox({ title, rows }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm text-xs">
      <p className="text-slate-500 mb-1">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block w-3 h-0.5 rounded" style={{ background: r.color || NAVY }} />
          <span className="font-semibold text-[#0b1b33] tabular-nums">{r.value}</span>
          <span className="text-slate-500">{r.label}</span>
        </p>
      ))}
    </div>
  );
}

/* ─────────────────────────── Campaign activation (cumulative) ─────────────────────────── */

export function ActivationChart({ activation, cap, showCap }) {
  const data = activation.map((a) => ({ ...a, label: fmtDay(a.date) }));
  const last = data[data.length - 1];
  const first = data[0];
  const summary = last
    ? `Sponsored campaigns created, running total: ${fmtInt(first.cumulative)} on ${fmtDay(first.date, true)} rising to ${fmtInt(last.cumulative)} by ${fmtDay(last.date, true)}.${showCap ? ` The sponsorship cap is ${fmtInt(cap)} places.` : ''}`
    : 'No sponsored campaigns yet.';
  const yMax = Math.max(showCap ? cap : 0, last?.cumulative || 0);

  return (
    <ChartFrame
      title="Campaign activation"
      definition="Running total of sponsored campaigns created, by the day each campaign was created."
      summary={summary}
      table={(
        <DataTable
          caption="Campaign activation by day"
          rowKey={(r) => r.date}
          rows={data}
          cols={[
            { key: 'date', label: 'Date', render: (r) => fmtDay(r.date, true) },
            { key: 'campaigns', label: 'Created that day', render: (r) => fmtInt(r.campaigns) },
            { key: 'cumulative', label: 'Running total', render: (r) => fmtInt(r.cumulative) },
          ]}
        />
      )}
    >
      {data.length === 0 ? (
        <p className="h-64 flex items-center justify-center text-sm text-slate-400">No sponsored campaigns have been created yet.</p>
      ) : (
        <div className="h-64" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 18, right: 36, left: 0, bottom: 0 }} accessibilityLayer={false}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="label" {...AXIS} minTickGap={28} />
              <YAxis {...AXIS} allowDecimals={false} domain={[0, Math.ceil(yMax / 10) * 10 || 10]} tickFormatter={fmtTick} width={40} />
              <Tooltip
                cursor={{ stroke: INK_2, strokeWidth: 1 }}
                content={({ active, payload }) => (active && payload?.length ? (
                  <TipBox
                    title={fmtDay(payload[0].payload.date, true)}
                    rows={[
                      { label: 'running total', value: fmtInt(payload[0].payload.cumulative) },
                      { label: 'created that day', value: fmtInt(payload[0].payload.campaigns), color: 'transparent' },
                    ]}
                  />
                ) : null)}
              />
              {showCap && (
                <ReferenceLine
                  y={cap}
                  stroke={INK_2}
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                  ifOverflow="extendDomain"
                  label={{ value: `Sponsorship cap ${fmtInt(cap)}`, position: 'insideTopRight', fill: INK_2, fontSize: 11, dy: -16 }}
                />
              )}
              <Area
                type="monotone"
                dataKey="cumulative"
                name="Running total"
                stroke={NAVY}
                strokeWidth={2}
                fill={NAVY}
                fillOpacity={0.08}
                isAnimationActive={false}
                activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2, fill: NAVY }}
                dot={false}
              >
                <LabelList
                  dataKey="cumulative"
                  content={({ x, y, index, value }) => (index === data.length - 1 ? (
                    <g>
                      <circle cx={x} cy={y} r={4} fill={NAVY} stroke="#fff" strokeWidth={2} />
                      <text x={x + 8} y={y + 4} fontSize={12} fontWeight={600} fill="#0b1b33">{fmtInt(value)}</text>
                    </g>
                  ) : null)}
                />
              </Area>
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartFrame>
  );
}

/* ─────────────────────────── Weekly performance (small multiples) ─────────────────────────── */

const WEEKLY_MEASURES = [
  { key: 'campaigns', label: 'New sponsored campaigns' },
  { key: 'views', label: 'Views' },
  { key: 'priceOpinions', label: 'Price opinions' },
  { key: 'registrations', label: 'Registered buyers' },
];

function WeeklyMini({ data, measure }) {
  const total = data.reduce((a, r) => a + (r[measure.key] || 0), 0);
  const peak = data.reduce((best, r) => ((r[measure.key] || 0) > (best?.[measure.key] ?? -1) ? r : best), null);
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-medium text-[#0b1b33]">{measure.label}</p>
        <p className="text-xs text-slate-500 tabular-nums">{fmtInt(total)} total</p>
      </div>
      <p className="sr-only">
        {`${measure.label} by week: ${data.map((r) => `${fmtWeek(r.weekStart)} ${fmtInt(r[measure.key])}`).join('; ')}.`}
        {peak ? ` Highest in the week commencing ${fmtDay(peak.weekStart, true)}.` : ''}
      </p>
      <div className="h-40 mt-2" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%" accessibilityLayer={false}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" {...AXIS} interval="preserveStartEnd" minTickGap={10} />
            <YAxis {...AXIS} allowDecimals={false} tickFormatter={fmtTick} width={40} tickCount={4} />
            <Tooltip
              cursor={{ fill: '#f1f4f8' }}
              content={({ active, payload }) => (active && payload?.length ? (
                <TipBox title={`Week commencing ${fmtDay(payload[0].payload.weekStart, true)}`} rows={[{ label: measure.label.toLowerCase(), value: fmtInt(payload[0].value) }]} />
              ) : null)}
            />
            <Bar dataKey={measure.key} name={measure.label} fill={NAVY} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function WeeklyPerformance({ weekly }) {
  const data = weekly.map((w) => ({ ...w, label: fmtDay(w.weekStart) }));
  const range = data.length ? `${fmtWeek(data[0].weekStart)} to ${fmtWeek(data[data.length - 1].weekStart)}` : '';
  return (
    <ChartFrame
      title="Weekly performance"
      definition={`Each week runs Monday to Sunday and is labelled by its first day (week commencing).${range ? ` ${range}.` : ''} Each measure has its own scale.`}
      table={(
        <DataTable
          caption="Weekly performance"
          rowKey={(r) => r.weekStart}
          rows={data}
          cols={[
            { key: 'weekStart', label: 'Week commencing', render: (r) => fmtDay(r.weekStart, true) },
            ...WEEKLY_MEASURES.map((m) => ({ key: m.key, label: m.label, render: (r) => fmtInt(r[m.key]) })),
          ]}
        />
      )}
    >
      {data.length === 0 ? (
        <p className="h-40 flex items-center justify-center text-sm text-slate-400">No weekly activity yet.</p>
      ) : (
        <div className="grid sm:grid-cols-2 gap-x-8 gap-y-6">
          {WEEKLY_MEASURES.map((m) => <WeeklyMini key={m.key} data={data} measure={m} />)}
        </div>
      )}
    </ChartFrame>
  );
}

/* ─────────────────────────── Buyer pricing sentiment distribution ─────────────────────────── */

/** Five ordered buckets as horizontal bars on one baseline, each labelled with its name and share. */
export function SentimentDistribution({ distribution, currency }) {
  const max = Math.max(0.0001, ...distribution.map((d) => d.share || 0));
  const labels = wholePercents(distribution.map((d) => d.share));
  return (
    <ul className="space-y-2" aria-label={`Distribution of campaign-level gaps, ${currency}`}>
      {distribution.map((d, i) => (
        <li key={d.bucket} className="grid grid-cols-[minmax(0,8.5rem)_1fr_3rem] sm:grid-cols-[9.5rem_1fr_3rem] items-center gap-3 text-xs">
          <span className="text-slate-600 leading-tight">{d.bucket}</span>
          <span className="h-3.5 rounded-r bg-slate-50 relative" aria-hidden="true">
            <span
              className="absolute inset-y-0 left-0 rounded-r-[4px]"
              style={{ width: `${Math.max(d.share > 0 ? 1.5 : 0, (d.share / max) * 100)}%`, background: SENTIMENT_COLOURS[i] || SENTIMENT_COLOURS[2] }}
            />
          </span>
          <span className="text-right font-semibold text-[#0b1b33] tabular-nums">{Number.isFinite(d.share) ? `${labels[i]}%` : '–'}</span>
        </li>
      ))}
    </ul>
  );
}
