// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';

let analytics;
vi.mock('../../src/app/utils/authFetch', () => ({ authFetch: async () => ({ ok: true, json: async () => analytics }) }));
vi.mock('../../src/app/dashboard/admin/invoicing/components/RevenueChart', () => ({ default: () => null }));

import InvoicingOverview from '../../src/app/dashboard/admin/invoicing/components/InvoicingOverview';
import { invoiceBadgeStatus, paymentLine } from '../../src/app/dashboard/admin/invoicing/components/InvoiceRunDetail';

afterEach(cleanup);

const base = {
  totals: { invoiced: 600, received: 600, credited: 0, outstanding: 0, overdue: 0, invoiceCount: 1, overdueCount: 0, partiallyPaidCount: 0, partiallyPaidOutstanding: 0, voidedCount: 0, voidedAmount: 0, unverifiedCount: 0 },
  monthlyData: [], unsettledRuns: [], forecast: null,
  sync: { connection: 'ok', failing: false, lastSuccessAt: '2026-11-30T07:00:00.000Z', lastError: null },
};

describe('Invoicing overview', () => {
  it('shows invoiced, payments received, outstanding and overdue separately, and when Xero last synced', async () => {
    analytics = base;
    render(React.createElement(InvoicingOverview, { user: { uid: 'admin' } }));
    await waitFor(() => screen.getByText('Total invoiced'));
    expect(screen.getByText('Payments received')).toBeTruthy();
    expect(screen.getByText('Outstanding')).toBeTruthy();
    expect(screen.getByText('Overdue')).toBeTruthy();
    expect(screen.getByText(/Payment status last synced with Xero/)).toBeTruthy();
    expect(screen.getByText('Mon, 30 Nov, 5:00 pm')).toBeTruthy(); // 07:00 UTC = 5pm Brisbane
    expect(screen.queryByText('Outstanding Invoice Runs')).toBeNull(); // nothing owed
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('surfaces a Xero failure prominently with the error and the last successful sync time', async () => {
    analytics = { ...base, sync: { connection: 'auth_failed', failing: true, lastSuccessAt: '2026-11-29T07:00:00.000Z', lastAttemptTrigger: 'cron', lastError: { kind: 'auth', message: 'Xero token refresh failed (400: invalid_grant)', at: '2026-11-30T07:00:00.000Z' } } };
    render(React.createElement(InvoicingOverview, { user: { uid: 'admin' } }));
    const alert = await waitFor(() => screen.getByRole('alert'));
    expect(alert.textContent).toContain('Xero rejected Premarket’s sign-in');
    expect(alert.textContent).toContain('invalid_grant');
    expect(alert.textContent).toContain('daily 5pm sync');
    expect(alert.textContent).toContain('Last successful sync: Sun, 29 Nov, 5:00 pm');
  });

  it('lists only runs with money still owing, with the amount owing and overdue', async () => {
    analytics = { ...base, totals: { ...base.totals, outstanding: 250, overdue: 250, overdueCount: 1, partiallyPaidCount: 1, partiallyPaidOutstanding: 250 }, unsettledRuns: [{ id: 'r', status: 'sent', invoiceNumbers: ['INV-0009'], outstanding: 250, overdue: 250, totalAgencies: 1, totalProperties: 2 }] };
    render(React.createElement(InvoicingOverview, { user: { uid: 'admin' } }));
    await waitFor(() => screen.getByText('Outstanding Invoice Runs'));
    expect(screen.getByText('INV-0009')).toBeTruthy();
    expect(screen.getByText('$250 owing')).toBeTruthy();
    expect(screen.getByText(/1 partially paid \(\$250 still owing\)/)).toBeTruthy();
  });
});

describe('run detail invoice badge', () => {
  it('shows the financial state from Xero, never the email state', () => {
    expect(invoiceBadgeStatus({ status: 'email_failed', financials: { paymentState: 'paid' } })).toBe('paid');
    expect(invoiceBadgeStatus({ status: 'sent', financials: { paymentState: 'partially_paid' } })).toBe('part_paid');
    expect(invoiceBadgeStatus({ status: 'sent', financials: { paymentState: 'unpaid', isOverdue: true } })).toBe('overdue');
    expect(invoiceBadgeStatus({ status: 'pending' })).toBe('pending');
    expect(paymentLine({ paymentState: 'partially_paid', received: 150, credited: 50, outstanding: 200 })).toBe('Paid $150 · Credited $50 · Due $200');
  });
});
