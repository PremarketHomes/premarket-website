/**
 * SYNTHETIC design-review fixture for the event administration console (`?fixture=1`, staging only: the pages build it
 * only when NEXT_PUBLIC_EVENTS_ENABLED === '1'). Every person, office, address and email here is invented; email
 * addresses use the reserved `.example` domain. Shapes follow the Admin section of docs/yourday/api-contract.md
 * (tests/unit/yourday-admin-ui.test.js checks the keys). It is a snapshot about two weeks into the event, and is
 * internally consistent: counters, application totals, allocations, campaigns and distribution agree with each other.
 */

const EVENT_ID = 'yourday-2027';
const DOMAIN = 'sample-office.example';

const OFFICES = [
  ['Harcourts Sample Office, Brisbane North', 'Brisbane', 'AU', 'off_sample_bne'],
  ['Harcourts Sample Office, Gold Coast', 'Gold Coast', 'AU', 'off_sample_gc'],
  ['Harcourts Sample Office, Sydney Inner West', 'Sydney', 'AU', 'off_sample_syd'],
  ['Harcourts Sample Office, Melbourne East', 'Melbourne', 'AU', null],
  ['Harcourts Sample Office, Perth', 'Perth', 'AU', null],
  ['Harcourts Sample Office, Auckland Central', 'Auckland', 'NZ', 'off_sample_akl'],
  ['Harcourts Sample Office, Christchurch', 'Christchurch', 'NZ', null],
];

// name, office index, status, verification, applied (Feb day), decided (Feb day | null), allocation status, campaign?
const PEOPLE = [
  ['Sample Agent 01', 0, 'approved', 'email-domain', 1, 2, 'redeemed'],
  ['Sample Agent 02', 0, 'approved', 'email-domain', 1, 2, 'redeemed'],
  ['Sample Agent 03', 1, 'approved', 'office', 1, 3, 'redeemed'],
  ['Sample Agent 04', 2, 'approved', 'email-domain', 2, 3, 'redeemed'],
  ['Sample Agent 05', 2, 'approved', 'admin', 2, 4, 'redeemed'],
  ['Sample Agent 06', 3, 'approved', 'email-domain', 3, 4, 'redeemed'],
  ['Sample Agent 07', 4, 'approved', 'email-domain', 4, 6, 'redeemed'],
  ['Sample Agent 08', 5, 'approved', 'office', 3, 4, 'redeemed'],
  ['Sample Agent 09', 6, 'approved', 'email-domain', 5, 7, 'redeemed'],
  ['Sample Agent 10', 1, 'approved', 'email-domain', 9, 10, 'reserved'],
  ['Sample Agent 11', 3, 'approved', 'admin', 10, 11, 'reserved'],
  ['Sample Agent 12', 5, 'approved', 'email-domain', 11, 12, 'reserved'],
  ['Sample Agent 13', 4, 'approved', 'email-domain', 12, 13, 'reserved'],
  ['Sample Agent 14', 6, 'approved', 'office', 6, 8, 'expired'],
  ['Sample Agent 15', 0, 'waitlisted', 'email-domain', 13, 14, null],
  ['Sample Agent 16', 2, 'waitlisted', null, 14, 15, null],
  ['Sample Agent 17', 3, 'declined', null, 8, 9, null],
  ['Sample Agent 18', 1, 'removed', 'email-domain', 4, 12, 'released'],
  ['Sample Agent 19', 4, 'applied', 'email-domain', 17, null, null],
  ['Sample Agent 20', 5, 'applied', null, 17, null, null],
  ['Sample Agent 21', 1, 'applied', 'office', 18, null, null],
  ['Sample Agent 22', 6, 'applied', null, 19, null, null],
];

const STREETS = ['Sample Street', 'Example Avenue', 'Demo Road', 'Placeholder Lane', 'Fixture Crescent', 'Specimen Place', 'Mock Parade', 'Model Terrace', 'Pattern Way'];
const SUBURB = { AU: ['Exampleton QLD', 'Sampleville QLD', 'Demo Heights NSW', 'Fictional Park VIC', 'Testbank WA'], NZ: ['Sampleby, Auckland', 'Exampleford, Christchurch'] };

// Brisbane is UTC+10 all year; times are 9:15 am local.
const at = (day, hour = 9, min = 15) => new Date(Date.UTC(2027, 1, day, hour - 10, min)).toISOString();
const pad = (n) => String(n).padStart(2, '0');

export function adminFixture() {
  const participants = [];
  const allocations = [];
  const campaigns = [];
  let campaignN = 0;

  PEOPLE.forEach(([name, oi, status, method, appliedDay, decidedDay, allocStatus], i) => {
    const n = i + 1;
    const uid = `u_sample_${pad(n)}`;
    const [officeName, city, country, officeId] = OFFICES[oi];
    const allocs = [];
    if (allocStatus) {
      const reservedDay = (decidedDay || appliedDay) + (allocStatus === 'expired' ? 0 : 1);
      const alloc = {
        id: `${EVENT_ID}_${uid}_1`, uid, agentName: name, status: allocStatus,
        reservedAt: at(reservedDay, 10, 2), expiresAt: at(reservedDay + 3, 10, 2),
        redeemedAt: null, propertyId: null,
      };
      if (allocStatus === 'redeemed') {
        campaignN += 1;
        const pid = `p_sample${pad(campaignN)}`;
        alloc.redeemedAt = at(reservedDay + 1, 14, 30);
        alloc.propertyId = pid;
        const views = 40 + ((campaignN * 37) % 160);
        const priceOpinions = Math.round(views * (0.06 + (campaignN % 4) * 0.012));
        campaigns.push({
          propertyId: pid,
          address: `${10 + campaignN * 3} ${STREETS[campaignN - 1]}, ${SUBURB[country][campaignN % SUBURB[country].length]}`,
          agentName: name, office: officeName, country, currency: country === 'NZ' ? 'NZD' : 'AUD',
          status: campaignN === 3 ? 'hidden' : 'live', createdAt: alloc.redeemedAt,
          metrics: { views, priceOpinions, registrations: Math.round(priceOpinions * 0.18) },
          billing: { status: 'excluded', sponsored: true, value: { amount: 200, currency: 'AUD' }, payable: { amount: 0, currency: 'AUD' } },
        });
      }
      allocs.push(alloc);
    }
    allocations.push(...allocs);
    participants.push({
      uid, name, email: `agent${pad(n)}@${DOMAIN}`, country,
      declaredOffice: { name: officeName, city }, officeId,
      status, verification: { method }, appliedAt: at(appliedDay, 8 + (n % 9), (n * 7) % 60),
      decidedAt: decidedDay ? at(decidedDay, 11, (n * 13) % 60) : null,
      allocations: allocs.length, campaigns: allocs.filter((a) => a.status === 'redeemed').length,
    });
  });

  const count = (s) => participants.filter((p) => p.status === s).length;
  const redeemed = allocations.filter((a) => a.status === 'redeemed').length;
  const reserved = allocations.filter((a) => a.status === 'reserved').length;
  const cap = 100;
  const approvedOrActive = participants.filter((p) => p.status === 'approved');
  const byOffice = OFFICES.map(([office, , country]) => ({
    office, country,
    agents: approvedOrActive.filter((p) => p.declaredOffice.name === office).length,
    campaigns: campaigns.filter((c) => c.office === office).length,
  })).filter((o) => o.agents > 0 || o.campaigns > 0).sort((a, b) => b.campaigns - a.campaigns || b.agents - a.agents || a.office.localeCompare(b.office));

  const summary = {
    event: {
      id: EVENT_ID, name: 'Harcourts Your Day 2027', status: 'open', countries: ['AU', 'NZ'],
      sponsorship: {
        cap, valueAmount: 200, valueCurrency: 'AUD', payableAmount: 0, perAgentLimit: 1,
        availableNow: 40, reservationTtlHours: 72, requiresApproval: true,
      },
      eligibility: { emailDomains: [DOMAIN], autoApproveVerified: false, includeOfficeIds: [], excludeOfficeIds: [] },
      notifications: {
        applicationReceived: false, applicationApproved: false, applicationDeclined: false, applicationWaitlisted: false,
        reservationConfirmed: false, reservationExpiring: false, campaignCreated: false, leadershipInvitation: false,
      },
      dates: { placeholder: true, AU: { registrationOpens: '2027-02-01', campaignsOpen: '2027-02-08', yourDay: '2027-03-20', closes: '2027-04-30' }, NZ: { registrationOpens: '2027-02-01', campaignsOpen: '2027-02-08', yourDay: '2027-03-20', closes: '2027-04-30' } },
      termsVersion: 'yourday-2027-draft-1',
    },
    counters: { reserved, redeemed, remaining: cap - redeemed - reserved, cap, availableNow: 40 },
    applications: { applied: count('applied'), approved: count('approved'), waitlisted: count('waitlisted'), declined: count('declined') },
    distribution: {
      byCountry: ['AU', 'NZ'].map((country) => ({
        country,
        agents: approvedOrActive.filter((p) => p.country === country).length,
        campaigns: campaigns.filter((c) => c.country === country).length,
      })),
      byOffice,
    },
    value: { utilised: { amount: redeemed * 200, currency: 'AUD' }, payable: { amount: 0, currency: 'AUD' } },
    synthetic: true,
  };

  const audit = {
    entries: [
      ['event.status', 'Sample Superadmin', 'superAdmin', EVENT_ID, 'Status changed from preview to open.', 1, 9, 0],
      ['settings.update', 'Sample Superadmin', 'superAdmin', EVENT_ID, 'Available now set to 40 (was 20).', 9, 16, 40],
      ...participants.filter((p) => p.decidedAt).map((p) => [`participant.${p.status === 'approved' ? 'approve' : p.status === 'declined' ? 'decline' : p.status === 'waitlisted' ? 'waitlist' : 'remove'}`, 'Sample Superadmin', 'superAdmin', p.name, p.status === 'removed' ? 'Removed: left the participating office. Reservation released.' : p.status === 'declined' ? 'Declined: office not participating in Your Day.' : '', null, null, null, p.decidedAt]),
      ...allocations.map((a) => [`allocation.${a.status === 'redeemed' ? 'redeem' : a.status === 'expired' ? 'expire' : a.status === 'released' ? 'release' : 'reserve'}`, a.status === 'expired' ? 'System' : a.agentName, a.status === 'expired' ? 'system' : 'agent', a.id, a.status === 'redeemed' ? `Campaign ${a.propertyId} created.` : a.status === 'expired' ? 'Reservation expired after 72 hours.' : '', null, null, null, a.status === 'redeemed' ? a.redeemedAt : a.reservedAt]),
      ['leadership.invite', 'Sample Superadmin', 'superAdmin', 'leader.au@sample-office.example', 'Invited with Australia access.', 15, 12, 5],
    ].map(([action, actorName, actorRole, target, detail, day, h, m, iso], i) => ({
      id: `audit_${pad(i + 1)}`, at: iso || at(day, h, m), action, actorName, actorRole, target, detail,
    })).sort((a, b) => (a.at < b.at ? 1 : -1)),
  };

  const leadership = {
    grants: [
      { uid: 'u_leader_01', name: 'Sample National Leader', email: 'national.leader@sample-office.example', countries: ['AU', 'NZ'], namedAgentReporting: false, grantedAt: at(2, 15, 0), status: 'active' },
      { uid: 'u_leader_02', name: 'Sample NZ Leader', email: 'nz.leader@sample-office.example', countries: ['NZ'], namedAgentReporting: false, grantedAt: at(5, 10, 30), status: 'active' },
    ],
    invitations: [
      { id: 'inv_sample_01', email: 'leader.au@sample-office.example', countries: ['AU'], status: 'pending', invitedAt: at(15, 12, 5), expiresAt: at(22, 12, 5) },
    ],
  };

  const outbox = {
    emails: [
      ...participants.filter((p) => p.decidedAt && p.status !== 'removed').slice(-6).map((p, i) => ({
        id: `out_${pad(i + 1)}`, at: p.decidedAt, to: p.email,
        subject: p.status === 'approved' ? "You're approved for Harcourts Your Day 2027" : p.status === 'waitlisted' ? "You're on the Your Day 2027 waitlist" : 'Your Your Day 2027 application',
        type: p.status === 'approved' ? 'applicationApproved' : p.status === 'waitlisted' ? 'applicationWaitlisted' : 'applicationDeclined', suppressed: true,
      })),
      { id: 'out_07', at: at(15, 12, 5), to: 'leader.au@sample-office.example', subject: 'Your invitation to Your Day 2027 leadership reporting', type: 'leadershipInvitation', suppressed: true },
    ].sort((a, b) => (a.at < b.at ? 1 : -1)),
  };

  return { summary, participants: { participants }, allocations: { allocations }, campaigns: { campaigns }, audit, leadership, outbox };
}
