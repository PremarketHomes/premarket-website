'use client';

import { useState, useEffect } from 'react';
import { DollarSign, TrendingUp, TrendingDown, AlertCircle, CheckCircle, Clock, RefreshCw } from 'lucide-react';
import RevenueChart from './RevenueChart';
import { authFetch } from '../../../../utils/authFetch';

function StatCard({ label, value, icon: Icon, color, subtext, trend }) {
  const colorClasses = {
    orange: 'bg-orange-50 text-orange-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    red: 'bg-red-50 text-red-600',
    blue: 'bg-blue-50 text-blue-600',
    slate: 'bg-slate-50 text-slate-500',
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5">
      <div className="flex items-center justify-between mb-3">
        <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${colorClasses[color] || colorClasses.blue}`}>
          <Icon className="w-4.5 h-4.5" />
        </div>
        {trend !== undefined && trend !== null && (
          <div className={`flex items-center gap-1 text-xs font-medium ${trend >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
            {trend >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
            {Math.abs(trend)}%
          </div>
        )}
      </div>
      <p className="text-2xl font-bold text-slate-900">{value}</p>
      <p className="text-xs text-slate-500 mt-1">{label}</p>
      {subtext && <p className="text-[10px] text-slate-400 mt-0.5">{subtext}</p>}
    </div>
  );
}

const money = (n) => `$${Number(n || 0).toLocaleString('en-AU', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const brisbaneTime = (iso) => (iso
  ? new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  : null);

const CONNECTION_TEXT = {
  disconnected: 'Xero is not connected',
  auth_failed: 'Xero rejected Premarket’s sign-in',
  error: 'The last Xero sync failed',
};

/** Xero connection and sync health: last success, and any failure in plain words. */
export function XeroSyncHealth({ sync }) {
  if (!sync) return null;
  const last = brisbaneTime(sync.lastSuccessAt);
  if (sync.failing) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl px-5 py-4 flex items-start gap-3" role="alert">
        <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
        <div className="text-sm">
          <p className="font-semibold text-red-800">{CONNECTION_TEXT[sync.connection] || CONNECTION_TEXT.error}</p>
          <p className="text-red-700 mt-0.5">{sync.lastError?.message}</p>
          <p className="text-xs text-red-600 mt-1">
            Failed {brisbaneTime(sync.lastError?.at)}{sync.lastAttemptTrigger ? ` (${sync.lastAttemptTrigger === 'cron' ? 'daily 5pm sync' : sync.lastAttemptTrigger === 'manual' ? 'Sync from Xero' : sync.lastAttemptTrigger})` : ''}.
            {' '}Last successful sync: {last || 'never'}. Payment statuses below may be out of date until this is fixed.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="bg-white border border-slate-200 rounded-xl px-5 py-3 flex items-center gap-3 text-sm">
      {last ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : <Clock className="w-4 h-4 text-slate-400" />}
      <span className="text-slate-700">
        {last ? <>Payment status last synced with Xero <strong>{last}</strong></> : 'Not yet synced with Xero'}
      </span>
      <span className="text-xs text-slate-400 ml-auto">Syncs daily at 5pm Brisbane · or use “Sync from Xero” on a run</span>
    </div>
  );
}

export default function InvoicingOverview({ user }) {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      try {
        const res = await authFetch(`/api/admin/invoicing/analytics`);
        setAnalytics(await res.json());
      } catch (err) {
        console.error('Overview fetch error:', err);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [user.uid]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="animate-spin rounded-full h-10 w-10 border-b-4 border-orange-500" />
      </div>
    );
  }

  const monthlyData = analytics?.monthlyData || [];
  const forecast = analytics?.forecast;
  const t = analytics?.totals || {};
  const unsettledRuns = analytics?.unsettledRuns || [];

  const notes = [
    t.partiallyPaidCount ? `${t.partiallyPaidCount} partially paid (${money(t.partiallyPaidOutstanding)} still owing)` : null,
    t.credited ? `${money(t.credited)} settled by credit notes (not cash)` : null,
    t.voidedCount ? `${t.voidedCount} voided invoice${t.voidedCount === 1 ? '' : 's'} (${money(t.voidedAmount)}) excluded` : null,
    t.unverifiedCount ? `${t.unverifiedCount} invoice${t.unverifiedCount === 1 ? '' : 's'} awaiting a full sync from Xero` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <XeroSyncHealth sync={analytics?.sync} />

      {/* Summary Cards: every figure comes from Xero's own invoice amounts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total invoiced"
          value={money(t.invoiced)}
          icon={DollarSign}
          color="orange"
          subtext={`${t.invoiceCount || 0} invoice${t.invoiceCount === 1 ? '' : 's'} issued (inc GST)`}
        />
        <StatCard
          label="Payments received"
          value={money(t.received)}
          icon={CheckCircle}
          color="emerald"
          subtext="Cash applied in Xero"
        />
        <StatCard
          label="Outstanding"
          value={money(t.outstanding)}
          icon={AlertCircle}
          color={t.outstanding > 0 ? 'red' : 'emerald'}
          subtext={`${unsettledRuns.length} unsettled run${unsettledRuns.length === 1 ? '' : 's'}`}
        />
        <StatCard
          label="Overdue"
          value={money(t.overdue)}
          icon={Clock}
          color={t.overdue > 0 ? 'red' : 'slate'}
          subtext={t.overdueCount ? `${t.overdueCount} invoice${t.overdueCount === 1 ? '' : 's'} past due` : 'Nothing past due'}
        />
      </div>
      {notes.length > 0 && (
        <p className="text-xs text-slate-500 -mt-3">{notes.join(' · ')}</p>
      )}

      {/* Revenue Chart */}
      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <h3 className="text-sm font-semibold text-slate-700 mb-4">Invoiced Over Time</h3>
        <RevenueChart data={monthlyData} forecast={forecast} />
        {forecast && (
          <p className="text-xs text-slate-400 mt-2">
            Forecast: ${forecast.forecastAmount?.toLocaleString()} next month
            ({forecast.trend === 'up' ? 'trending up' : forecast.trend === 'down' ? 'trending down' : 'flat'})
          </p>
        )}
      </div>

      {/* Runs with money still owing in Xero (completed runs never appear here) */}
      {unsettledRuns.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-3 bg-red-50 border-b border-red-100 flex items-center gap-2">
            <RefreshCw className="w-3.5 h-3.5 text-red-500" />
            <h3 className="text-sm font-semibold text-red-700">Outstanding Invoice Runs</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {unsettledRuns.map((run) => {
              const periodStart = run.periodStart?.toDate?.()
                || (run.periodStart?._seconds ? new Date(run.periodStart._seconds * 1000) : new Date(run.periodStart));
              return (
                <div key={run.id} className="px-6 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {run.invoiceNumbers?.length ? run.invoiceNumbers.join(', ') : periodStart.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })}
                    </p>
                    <p className="text-xs text-slate-500">
                      {run.totalAgencies} agenc{run.totalAgencies === 1 ? 'y' : 'ies'}, {run.totalProperties} properties
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-red-600">{money(run.outstanding)} owing</p>
                    {run.overdue > 0 && <p className="text-[10px] text-red-500 font-medium">{money(run.overdue)} overdue</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
