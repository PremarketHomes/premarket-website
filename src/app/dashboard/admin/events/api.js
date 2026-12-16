import { authFetch } from '../../../utils/authFetch';

/**
 * Client for the superAdmin event routes (docs/yourday/api-contract.md, Admin section). Every permission is decided on
 * the server; this only sends requests and turns error bodies ({ error, reason }) into readable messages.
 */

const REASONS = {
  'cap-reached': 'The sponsorship cap has been reached.',
  'limit-reached': 'This agent has reached their sponsored campaign limit.',
  'office-limit-reached': 'This office has reached its sponsored campaign limit.',
  'not-approved': 'This agent has not been approved.',
  'event-closed': 'The event is not open.',
  'not-found': 'That record no longer exists.',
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
  };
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
  };
}
