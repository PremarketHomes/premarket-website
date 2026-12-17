'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ChevronRight, LayoutDashboard, ClipboardList, Ticket, Home, Crown, Mail, History, Settings, UserPlus, Palette, Inbox, GraduationCap, Building2, Presentation,
} from 'lucide-react';
import { EVENTS } from '../../../../utils/events/yourday';
import { eventApi, fixtureApi } from '../api';
import { Pill, SyntheticPill, Loading, LoadError, useLoad } from '../ui';
import OverviewTab from './tabs/OverviewTab';
import ApplicationsTab from './tabs/ApplicationsTab';
import AllocationsTab from './tabs/AllocationsTab';
import CampaignsTab from './tabs/CampaignsTab';
import LeadershipAccessTab from './tabs/LeadershipAccessTab';
import EmailsTab from './tabs/EmailsTab';
import AuditTab from './tabs/AuditTab';
import SettingsTab from './tabs/SettingsTab';
import RosterTab from './tabs/RosterTab';
import BrandingTab from './tabs/BrandingTab';
import SubmissionsTab from './tabs/SubmissionsTab';
import CoachingTab from './tabs/CoachingTab';
import OfficesTab from './tabs/OfficesTab';
import PresentationTab from './tabs/PresentationTab';

export const TABS = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'submissions', label: 'Property submissions', icon: Inbox },
  { key: 'presentation', label: 'Presentation', icon: Presentation },
  { key: 'roster', label: 'Roster', icon: UserPlus },
  { key: 'applications', label: 'Applications', icon: ClipboardList },
  { key: 'allocations', label: 'Allocations', icon: Ticket },
  { key: 'campaigns', label: 'Campaigns', icon: Home },
  { key: 'offices', label: 'Offices', icon: Building2 },
  { key: 'coaching', label: 'Coaching', icon: GraduationCap },
  { key: 'leadership', label: 'Leadership access', icon: Crown },
  { key: 'branding', label: 'Branding', icon: Palette },
  { key: 'emails', label: 'Emails', icon: Mail },
  { key: 'audit', label: 'Audit', icon: History },
  { key: 'settings', label: 'Settings', icon: Settings },
];

/**
 * Superadmin console for one event. Data and every permission come from /api/admin/events/{id} (the admin layout only
 * gates the shell). `fixture` is a synthetic data set for design review on staging (?fixture=1): reads come from it and
 * writes change nothing.
 */
export default function EventConsole({ eventId, fixture = null, initialTab = 'overview', initialStatus = '', initialSubmission = '' }) {
  const api = useMemo(() => (fixture ? fixtureApi(fixture) : eventApi(eventId)), [fixture, eventId]);
  const [tab, setTab] = useState(TABS.some((t) => t.key === initialTab) ? initialTab : 'overview');
  const [appStatus, setAppStatus] = useState(initialStatus);
  // A submission id opens its review directly (only on the submissions tab; ids are validated by the server).
  const [openSubmission, setOpenSubmission] = useState(initialTab === 'submissions' && /^[A-Za-z0-9_-]{1,128}$/.test(initialSubmission) ? initialSubmission : '');
  const summary = useLoad(() => api.summary(), [api]);
  const reloadSummary = useCallback(() => summary.reload(), [summary]);
  const def = EVENTS[eventId];
  const name = summary.data?.event?.name || def?.name || eventId;
  const query = fixture ? '?fixture=1' : '';

  // `param` is the status filter for Applications, or a submission id to open on Property submissions.
  const goTo = (key, param = '') => {
    setTab(key);
    if (key === 'applications') setAppStatus(param);
    setOpenSubmission(key === 'submissions' ? param : '');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', key);
      if (key === 'applications' && param) url.searchParams.set('status', param); else url.searchParams.delete('status');
      if (key === 'submissions' && param) url.searchParams.set('submission', param); else url.searchParams.delete('submission');
      window.history.replaceState(null, '', url);
    }
  };

  const shared = { api, eventId, summary: summary.data, onChanged: reloadSummary, goTo };

  return (
    // The app's global body text colour is white: set a readable default for everything in the console.
    <div className="text-slate-700">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm mb-4">
        <Link href="/dashboard/admin" className="text-slate-400 hover:text-slate-600 transition-colors">Admin</Link>
        <ChevronRight className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
        <Link href={`/dashboard/admin/events${query}`} className="text-slate-400 hover:text-slate-600 transition-colors">Events</Link>
        <ChevronRight className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
        <span className="font-semibold text-slate-900">{name}</span>
      </nav>

      <div className="flex flex-wrap items-center gap-3 mb-6">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">{name}</h1>
        {summary.data?.event?.status && <Pill value={summary.data.event.status} />}
        {summary.data?.synthetic && <SyntheticPill />}
        {fixture && <span className="text-xs text-slate-500">Fixture preview: changes are not saved</span>}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 mb-6 overflow-x-auto">
        <div role="tablist" aria-label="Event sections" className="flex gap-1 px-4 border-b border-slate-200 min-w-max">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            const badge = t.key === 'applications' ? summary.data?.applications?.applied : null;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => goTo(t.key)}
                className={`flex items-center gap-1.5 px-3 sm:px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                  active ? 'border-orange-500 text-orange-600' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                {t.label}
                {badge > 0 && <span className="bg-blue-100 text-blue-700 text-[10px] font-semibold px-1.5 py-0.5 rounded-full">{badge}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {summary.error && !summary.data ? (
        <LoadError message={summary.error === 'Request failed (404)' ? 'This event is not available here (events are switched off).' : summary.error} onRetry={summary.reload} />
      ) : !summary.data ? <Loading /> : (
        <div role="tabpanel" aria-label={TABS.find((t) => t.key === tab)?.label}>
          {tab === 'overview' && <OverviewTab {...shared} />}
          {tab === 'presentation' && <PresentationTab {...shared} />}
          {tab === 'submissions' && <SubmissionsTab key={openSubmission || 'queue'} {...shared} initialSubmission={openSubmission} />}
          {tab === 'offices' && <OfficesTab {...shared} />}
          {tab === 'coaching' && <CoachingTab {...shared} />}
          {tab === 'roster' && <RosterTab {...shared} />}
          {tab === 'branding' && <BrandingTab {...shared} />}
          {tab === 'applications' && <ApplicationsTab key={appStatus} {...shared} initialStatus={appStatus} />}
          {tab === 'allocations' && <AllocationsTab {...shared} />}
          {tab === 'campaigns' && <CampaignsTab {...shared} />}
          {tab === 'leadership' && <LeadershipAccessTab {...shared} />}
          {tab === 'emails' && <EmailsTab {...shared} />}
          {tab === 'audit' && <AuditTab {...shared} />}
          {tab === 'settings' && <SettingsTab {...shared} />}
        </div>
      )}
    </div>
  );
}
