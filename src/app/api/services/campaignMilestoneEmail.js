// Campaign milestone emails: "You're off to a great start!" (3 buyer price opinions) and "10 buyer opinions!" (10).
// A pure function of what campaignMilestones.js already worked out: no data access, no sending.
//
// Look: the standard Premarket shell (emailTemplates.wrapEmail: logo, card, footer with Unsubscribe and Privacy,
// dark-mode rules) and the same pieces as the agent re-engagement email (agentReengagementEmail.js): property hero,
// prominent address, one large milestone number on a dark panel, one full-width button (VML in Outlook). Tables and
// inline styles only; the number is HTML text, never an image, so it still shows when pictures are blocked.
//
// Nothing about any buyer: no names, contact details, prices or other figures. No attachment: the button opens the
// agent's signed-in campaign report, where Premarket's own access rules apply. The footer's Unsubscribe is
// marketing-only: it never stops a campaign's operational emails.
import { wrapEmail, esc, COLORS } from './emailTemplates';
import { FONT, PANEL, TILE_LABEL, hero, button, para } from './agentReengagementEmail';

export const MILESTONES = Object.freeze([3, 10]);
export const CTA_TEXT = 'View your Premarket report';
const REASON = "You're receiving this because you're the selling agent for a Premarket campaign. Reply to this email to reach the Premarket team. Unsubscribing from Premarket updates won't stop emails about your campaigns.";

// Luke's copy, word for word, except the first line, which says the campaign "has reached" the milestone (Luke,
// 15 Dec 2026): still true when more opinions arrive before the email goes out. `lead` is that first line (it names
// the address); `body` follows the milestone panel.
const COPY = {
  3: {
    subject: (address) => `You're off to a great start! | ${address}`,
    previewText: (address) => `${address} has reached 3 buyer price opinions.`,
    lead: (addressHtml) => `Your Premarket campaign for ${addressHtml} has reached 3 buyer price opinions!`,
    body: [
      "That's a great starting point for a meaningful conversation with your vendor, backed by genuine buyer feedback.",
      'Keep sharing your campaign to build on these early insights and strengthen your next vendor conversation.',
    ],
    after: null,
  },
  10: {
    subject: () => '10 buyer opinions! Your database is doing the work.',
    previewText: (address) => `${address} has reached 10 buyer price opinions.`,
    lead: (addressHtml) => `Your Premarket campaign for ${addressHtml} has reached 10 buyer price opinions!`,
    body: [
      'Your buyer database is doing the work for you, providing valuable market feedback to support your pricing conversations.',
      'Now is a great opportunity to sit down with your vendor, share your Premarket report and discuss what the market is telling you.',
    ],
    after: 'Keep up the great work!',
  },
};

function milestonePanel(n) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 26px 0;">
  <tr><td bgcolor="${PANEL}" align="center" style="background-color:${PANEL}; border-radius:18px; padding:26px 16px 24px 16px; text-align:center;">
    <div style="font-family:${FONT}; font-size:76px; line-height:80px; font-weight:800; letter-spacing:-2px; color:#ffffff;">${n}</div>
    <div style="margin-top:8px; font-family:${FONT}; font-size:13px; line-height:18px; font-weight:700; letter-spacing:1.5px; text-transform:uppercase; color:${TILE_LABEL};">Buyer price opinions reached</div>
  </td></tr>
</table>`;
}

/**
 * @param {object} o
 * @param {3|10} o.milestone
 * @param {string} o.firstName        the agent's first name
 * @param {string} o.address          the short property address ('7/2311 Gold Coast Highway, Mermaid Beach')
 * @param {object|null} o.hero        { src, width, height, kind } (hphWeeklyHero.resolveHeroImages) or null
 * @param {string} o.ctaUrl           the agent's campaign report (/dashboard/property/{id}; sign-in required)
 * @param {string} o.recipientEmail   the address this copy goes to
 * @param {string} o.unsubscribeUrl   the marketing-only unsubscribe link (agentReengagement.marketingUnsubscribeUrl)
 * @param {object|null} o.test        { agent, maskedEmail }: a test copy for the approved inbox, never sent to an agent
 */
export function buildMilestoneEmail({ milestone, firstName, address, hero: heroImage = null, ctaUrl, recipientEmail, unsubscribeUrl, test = null }) {
  const copy = COPY[milestone];
  if (!copy) throw new Error(`Unknown milestone: ${milestone}`);
  const name = String(firstName || '').trim() || 'there';
  const subject = `${test ? '[TEST] ' : ''}${copy.subject(address)}`;
  const previewText = copy.previewText(address);

  const testBanner = test ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px 0;"><tr>
    <td bgcolor="#fffbeb" style="background-color:#fffbeb; border:1px solid #fcd34d; border-radius:12px; padding:12px 16px; font-family:${FONT}; font-size:13px; line-height:20px; color:#92400e;">
      <strong>TEST COPY, sent only to you.</strong> This is what ${esc(test.agent)} (${esc(test.maskedEmail)}) would receive when this campaign reaches ${milestone} genuine buyer price opinions. The Unsubscribe link in this copy changes nothing.
    </td></tr></table>` : '';

  const bodyHTML = `${testBanner}
<p style="margin:0 0 14px 0; font-family:${FONT}; font-size:12px; line-height:16px; font-weight:700; letter-spacing:2px; text-transform:uppercase; color:${COLORS.brand};">Campaign milestone</p>
<p class="t-ink" style="margin:0 0 16px 0; font-family:${FONT}; font-size:18px; line-height:28px; font-weight:600; color:${COLORS.ink};">Hi ${esc(name)},</p>
${para(copy.lead(`<strong class="t-ink" style="color:${COLORS.ink};">${esc(address)}</strong>`), ' margin-bottom:0;')}
${hero(heroImage, address)}
<h1 class="h1 t-ink" style="margin:20px 0 0 0; font-family:${FONT}; font-size:26px; line-height:32px; font-weight:800; letter-spacing:-0.4px; color:${COLORS.ink};">${esc(address)}</h1>
${milestonePanel(milestone)}
${copy.body.map((t, i) => para(esc(t), i === copy.body.length - 1 ? ' margin-bottom:0;' : '')).join('\n')}
${button(CTA_TEXT, esc(ctaUrl))}
${copy.after ? para(esc(copy.after)) : ''}
<p class="t-ink" style="margin:0; font-family:${FONT}; font-size:16px; line-height:24px; font-weight:700; color:${COLORS.ink};">Luke &amp; Phil</p>
<p class="t-muted" style="margin:0; font-family:${FONT}; font-size:14px; line-height:22px; color:${COLORS.muted};">Premarket Homes</p>`;

  const html = wrapEmail({
    previewText,
    bodyHTML,
    recipientEmail,
    reason: esc(REASON),
    orgLabel: 'Premarket Group Pty Ltd',
    unsubscribeUrl: esc(unsubscribeUrl),
  });

  const text = [
    test ? `TEST COPY, sent only to you. This is what ${test.agent} (${test.maskedEmail}) would receive when this campaign reaches ${milestone} genuine buyer price opinions.\n` : null,
    `Hi ${name},`,
    copy.lead(address),
    ...copy.body,
    `${CTA_TEXT}: ${ctaUrl}`,
    copy.after,
    'Luke & Phil\nPremarket Homes',
    '--',
    REASON,
    `Unsubscribe from Premarket updates: ${unsubscribeUrl}`,
    'Premarket Group Pty Ltd · premarket.homes',
  ].filter((x) => x !== null).join('\n\n');

  return { subject, previewText, html, text };
}
