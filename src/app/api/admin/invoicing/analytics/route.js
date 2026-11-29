import { NextResponse } from 'next/server';
import { adminDb } from '../../../../firebase/adminApp';
import { verifyAdmin } from '../../../middleware/auth';
import { summarizeBilling } from '../../../services/billingDashboard';
import { getXeroSyncStatus } from '../../../services/xeroPaymentSync';

// Runs that can have real Xero invoices. Draft/approved runs have none yet; cancelled runs never will.
const INVOICED_RUN_STATUSES = ['sent', 'partial', 'failed', 'completed'];

/**
 * GET /api/admin/invoicing/analytics
 * Dashboard figures from Xero's own invoice figures (services/billingDashboard.js): total invoiced,
 * payments received, credits, outstanding, overdue, partially paid, voided; the runs that still
 * have money owing; monthly totals for the chart; and the Xero sync health. Read-only.
 */
export async function GET(request) {
  try {
    const auth = await verifyAdmin(request);
    if (!auth.authenticated) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const runs = [];
    for (const status of INVOICED_RUN_STATUSES) {
      const snap = await adminDb.collection('invoiceRuns').where('status', '==', status).get();
      runs.push(...snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }
    const items = [];
    for (const run of runs) {
      const snap = await adminDb.collection('invoiceRunItems').where('runId', '==', run.id).get();
      items.push(...snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }

    const { totals, monthlyData, unsettledRuns } = summarizeBilling({ runs, items });
    const sync = await getXeroSyncStatus();
    return NextResponse.json({ totals, monthlyData, unsettledRuns, sync, forecast: computeForecast(monthlyData) });
  } catch (err) {
    console.error('Invoicing analytics GET error:', err);
    return NextResponse.json({ error: 'Failed to fetch analytics' }, { status: 500 });
  }
}

function computeForecast(data) {
  if (data.length < 2) return null;

  const recent = data.slice(-6);
  const amounts = recent.map((d) => d.totalAmount);
  const properties = recent.map((d) => d.totalProperties);

  // Simple linear regression
  const n = amounts.length;
  const xMean = (n - 1) / 2;
  const yMeanAmt = amounts.reduce((s, v) => s + v, 0) / n;
  const yMeanProp = properties.reduce((s, v) => s + v, 0) / n;

  let numAmt = 0, numProp = 0, den = 0;
  for (let i = 0; i < n; i++) {
    const xDiff = i - xMean;
    numAmt += xDiff * (amounts[i] - yMeanAmt);
    numProp += xDiff * (properties[i] - yMeanProp);
    den += xDiff * xDiff;
  }

  const slopeAmt = den !== 0 ? numAmt / den : 0;
  const slopeProp = den !== 0 ? numProp / den : 0;

  // Project next month
  const nextIdx = n;
  const forecastAmount = Math.max(0, Math.round((yMeanAmt + slopeAmt * (nextIdx - xMean)) * 100) / 100);
  const forecastProperties = Math.max(0, Math.round(yMeanProp + slopeProp * (nextIdx - xMean)));

  // Next month key
  const lastMonth = data[data.length - 1].month;
  const [y, m] = lastMonth.split('-').map(Number);
  const nextDate = new Date(y, m, 1); // m is already 1-based, so this gives next month
  const nextMonthKey = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`;

  return {
    month: nextMonthKey,
    forecastAmount,
    forecastProperties,
    trend: slopeAmt > 0 ? 'up' : slopeAmt < 0 ? 'down' : 'flat',
    confidence: n >= 4 ? 'medium' : 'low',
  };
}
