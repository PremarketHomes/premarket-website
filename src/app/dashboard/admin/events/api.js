import { authFetch } from '../../../utils/authFetch';
import { fixtureEmailPreview } from './fixture';

/**
 * Client for the superAdmin event routes (docs/yourday/api-contract.md, Admin section). Every permission is decided on
 * the server; this only sends requests and turns error bodies ({ error, reason }) into readable messages.
 */

const REASONS = {
  'cap-reached': 'The sponsorship cap has been reached.',
  'limit-reached': 'This agent has reached their sponsored campaign limit.',
  'office-limit-reached': 'This office has reached its sponsored campaign limit.',
  'not-approved': 'This agent has not been approved.',
  'not-activated': 'This agent has not activated their Your Day access yet.',
  'event-closed': 'The event is not open.',
  'not-found': 'That record no longer exists.',
  'invalid-url': 'That is not a valid listing link.',
  'unsupported-url': 'Listings from that website cannot be submitted.',
  'too-many': 'Too many submissions for this agent today.',
  duplicate: 'This property has already been submitted.',
  waitlisted: 'No sponsored place is free: the property joined the waitlist.',
  'review-incomplete': 'The review is not complete yet.',
  'country-mismatch': 'The property is not in the agent’s participation country.',
  'invalid-status': 'That action is not available in the current status.',
  conflict: 'Someone else changed this record: reload and try again.',
};

export function errorMessage(body, status) {
  const reason = body?.reason && (REASONS[body.reason] || String(body.reason).replace(/-/g, ' '));
  if (body?.error && reason && !String(body.error).toLowerCase().includes(String(body.reason).toLowerCase())) return `${body.error} (${reason})`;
  return body?.error || reason || `Request failed (${status})`;
}

export function eventApi(eventId) {
  const base = `/api/admin/events/${encodeURIComponent(eventId)}`;
  async function req(path = '', { method = 'GET', body } = {}) {
    const res = await authFetch(`${base}${path}`, body === undefined
      ? { method }
      : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(errorMessage(data, res.status)), { status: res.status, reason: data?.reason });
    return data;
  }
  return {
    fixture: false,
    summary: () => req(''),
    patch: (body) => req('', { method: 'PATCH', body }),
    participants: (status) => req(`/participants${status ? `?status=${encodeURIComponent(status)}` : ''}`),
    decide: (uid, action, note) => req(`/participants/${encodeURIComponent(uid)}`, { method: 'POST', body: { action, ...(note ? { note } : {}) } }),
    allocations: () => req('/allocations'),
    allocate: (body) => req('/allocations', { method: 'POST', body }),
    campaigns: () => req('/campaigns'),
    audit: (limit = 200) => req(`/audit?limit=${limit}`),
    leadership: () => req('/leadership'),
    leadershipAction: (body) => req('/leadership', { method: 'POST', body }),
    outbox: () => req('/outbox'),
    outboxEmail: (id) => req(`/outbox?id=${encodeURIComponent(id)}`),
    roster: (body) => req('/roster', { method: 'POST', body }),
    // Managed property submissions (docs/yourday/submissions-contract.md, Admin API).
    submissions: ({ status = '', country = '' } = {}) => req(`/submissions${query({ status, country })}`),
    createSubmission: (body) => req('/submissions', { method: 'POST', body }),
    submission: (sid) => req(`/submissions/${encodeURIComponent(sid)}`),
    submissionAction: (sid, body) => req(`/submissions/${encodeURIComponent(sid)}`, { method: 'POST', body }),
    submissionEmailPreview: (sid) => req(`/submissions/${encodeURIComponent(sid)}/email-preview`),
    coaching: () => req('/coaching'),
    coachingAction: (body) => req('/coaching', { method: 'POST', body }),
    offices: () => req('/offices'),
    presentation: () => req('/presentation'),
    presentationAction: (body) => req('/presentation', { method: 'POST', body }),
    notifySettings: () => req('/notifications'),
    notifyAction: (body) => req('/notifications', { method: 'POST', body }),
  };
}

function query(params) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

/**
 * Same interface, backed by a synthetic fixture (?fixture=1 on staging). Reads return copies of the fixture; writes
 * change nothing and resolve with { fixture: true } so the UI can say so.
 */
export function fixtureApi(fx) {
  const copy = (v) => Promise.resolve(JSON.parse(JSON.stringify(v)));
  const write = () => new Promise((resolve) => { setTimeout(() => resolve({ fixture: true }), 350); });
  return {
    fixture: true,
    summary: () => copy(fx.summary),
    patch: write,
    participants: (status) => copy({ participants: status ? fx.participants.participants.filter((p) => p.status === status) : fx.participants.participants }),
    decide: write,
    allocations: () => copy(fx.allocations),
    allocate: write,
    campaigns: () => copy(fx.campaigns),
    audit: () => copy(fx.audit),
    leadership: () => copy(fx.leadership),
    leadershipAction: write,
    outbox: () => copy(fx.outbox),
    outboxEmail: () => copy({ html: '<p>Fixture preview: no email body.</p>' }),
    roster: (body) => copy(body?.action === 'reissue'
      ? { fixture: true, activationUrl: null }
      : { fixture: true, dryRun: body?.action !== 'import', summary: { total: (body?.rows || []).length, newAccounts: (body?.rows || []).length, existingAgents: 0, alreadyParticipating: 0, errors: 0 }, results: (body?.rows || []).map((r, i) => ({ line: r.line || i + 2, email: r.email, name: `${r.firstName} ${r.lastName}`, country: r.country, office: r.officeName, outcome: 'new-account' })) }),
    submissions: ({ status = '', country = '' } = {}) => {
      const all = fx.submissions?.submissions || [];
      const inCountry = all.filter((s) => !country || (s.review?.country || s.agent?.country) === country);
      // As the server: counts cover every submission (neither filter narrows them).
      const counts = {};
      all.forEach((s) => { counts[s.status] = (counts[s.status] || 0) + 1; });
      const imports = all.map((s) => s.import).filter((i) => ['done', 'manual'].includes(i.status));
      const median = (xs) => { const d = xs.filter(Number.isFinite).sort((a, b) => a - b); return d.length ? d[Math.floor(d.length / 2)] : null; };
      const timed = all.map((s) => s.reviewDurationMs).filter(Number.isFinite);
      return copy({
        submissions: inCountry.filter((s) => !status || s.status === status).map(submissionRow),
        counts,
        measures: {
          reviewsTimed: timed.length, medianReviewMs: median(timed),
          importsFinished: imports.length, importsAutomatic: imports.filter((i) => i.status === 'done').length, medianImportMs: median(imports.map((i) => i.durationMs)),
        },
      });
    },
    createSubmission: write,
    submission: (sid) => {
      const found = (fx.submissions?.submissions || []).find((s) => s.id === sid);
      return found ? copy({ submission: found }) : Promise.reject(Object.assign(new Error('That record no longer exists.'), { status: 404, reason: 'not-found' }));
    },
    submissionAction: write,
    submissionEmailPreview: (sid) => {
      const found = (fx.submissions?.submissions || []).find((s) => s.id === sid);
      return found ? copy(fixtureEmailPreview(found)) : Promise.reject(Object.assign(new Error('That record no longer exists.'), { status: 404, reason: 'not-found' }));
    },
    coaching: () => copy(fx.coaching || { webinars: [], resources: [] }),
    coachingAction: write,
    offices: () => copy(fx.offices || { offices: [], totals: {} }),
    presentation: () => copy({ links: [] }),
    presentationAction: write,
    notifySettings: () => copy({ enabled: false, recipients: [], superAdmins: [], thresholds: [50, 75, 90, 100], eventStatus: 'preview' }),
    notifyAction: write,
  };
}

/**
 * The queue row the fixture serves for a submission: the same keys as the list route's row (`adminRow` in
 * api/services/events/eventSubmissions.js; the tests compare them), so no imported text, review or price basis.
 */
export function submissionRow(s) {
  const waitlisted = (s.history || []).filter((h) => h.status === 'waitlisted').at(-1);
  return {
    id: s.id,
    status: s.status,
    agentStatus: s.agentStatus,
    url: s.url,
    host: s.host,
    address: s.address,
    country: s.review?.country || s.agent?.country || null,
    agent: { uid: s.uid, name: s.agent?.name || null, office: s.agent?.office || null },
    submittedAt: s.submittedAt,
    updatedAt: (s.history || []).at(-1)?.at || s.submittedAt,
    importStatus: s.import?.status || 'pending',
    missing: (s.import?.missing || []).length,
    canApprove: s.canApprove,
    propertyId: s.propertyId,
    waitlistedAt: s.status === 'waitlisted' ? waitlisted?.at || null : null,
    reservedUntil: s.status === 'reserved' ? s.allocation?.expiresAt || null : null,
    duplicateOf: s.duplicateOf,
    possibleDuplicates: (s.possibleDuplicates || []).length,
  };
}
