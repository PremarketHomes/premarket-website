// "Here's your Premarket report for [address]": the one-off re-engagement email to HPH's top selling agents
// (agentReengagement.js). A pure function of figures that were already worked out: no data access, no sending.
//
// Look: the standard Premarket shell (emailTemplates.wrapEmail: logo, card, footer with Unsubscribe and Privacy,
// dark-mode rules), with a property hero, a prominent address and large stat tiles on a dark panel: four tiles two by
// two, or three (two side by side and one full width beneath them) when there are no registered buyers.
// Email-safe: tables and inline styles only; the tiles use the hybrid "inline-block + Outlook ghost table" layout,
// so they sit side by side on desktop and Outlook and stack on a phone. Every number is HTML text, never an image, so
// the figures still show when a mail client blocks pictures.
//
// Honest by construction:
//   - a tile is only shown when there is something true to show: no zero "registered buyers" tile and no stand-in
//     figure in its place, and no median from fewer than 3 price opinions or one that the buyer slider's limits could
//     have moved (agentReengagement.campaignFigures decides; this file only renders)
//   - a median from fewer than 10 price opinions is called an early indication, never presented as settled
//   - counts only: no buyer name, contact detail or individual price appears anywhere in the email
//   - the footer's Unsubscribe is a marketing-only opt-out: it never stops a campaign's operational emails
import { wrapEmail, esc, COLORS } from './emailTemplates';

export const SUBJECT_PREFIX = "Here's your Premarket report for ";
export const CTA_TEXT = 'Launch your next Premarket campaign';
export const EARLY_INDICATION_BELOW = 10; // price opinions: below this a median is "an early indication"
const REASON = "You're receiving this because you've run a Premarket campaign with Harcourts Property Hub. Reply to this email to reach the Premarket team. Unsubscribing from Premarket updates won't stop emails about your campaigns.";
// FONT, PANEL, TILE_LABEL, CONTENT_WIDTH, hero, button and para are shared with the campaign milestone emails
// (campaignMilestoneEmail.js), so both look the same.
export const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
export const PANEL = '#0f172a';
const TILE = '#1e293b';
export const TILE_LABEL = '#fdba74';
const TILE_NOTE = '#94a3b8';
export const CONTENT_WIDTH = 502; // the card's inner width at 600px (wrapEmail: 600 - 2 x 1 border - 2 x 48 padding)
const TILE_MAX = 240; // two tiles side by side inside the panel's 10px padding (482px), with 2px to spare
const TILE_HEIGHT = 104; // inner height (plus padding): tiles in a row line up whether or not a label wraps or has a note

const int = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const brisbane = (iso) => new Date(Date.parse(iso) + 10 * 3600e3); // Queensland: UTC+10, no daylight saving
export const longDate = (iso) => { const d = brisbane(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const clock = (iso) => { const d = brisbane(iso); const h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`; };

/** $700K, $1.18M, $1.125M: short enough to stay on one line in a phone-width tile. */
export function compactMoney(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  const trim = (s) => s.replace(/\.?0+$/, '');
  if (n >= 1e6) return `$${trim((n / 1e6).toFixed(3))}M`;
  if (n >= 1e3) return `$${trim((n / 1e3).toFixed(1))}K`;
  return `$${Math.round(n)}`;
}

/** The note under a median: how many price opinions it comes from, and "early indication" below 10. */
export function medianNote(priceOpinions) {
  return priceOpinions < EARLY_INDICATION_BELOW ? `Early indication · ${int(priceOpinions)} opinions` : `From ${int(priceOpinions)} price opinions`;
}

/**
 * The tiles, in the order Luke asked for: views, anonymous price opinions, registered interested buyers, median price
 * opinion. With no registered buyer that tile is simply left out (three tiles); nothing stands in for it. A median
 * that can't be shown honestly is left out too.
 * @param f { views, priceOpinions, registered, medianOpinion }  (medianOpinion null = don't show one)
 */
export function reengagementTiles(f) {
  const tiles = [
    { key: 'views', value: int(f.views), label: 'Property views' },
    { key: 'priceOpinions', value: int(f.priceOpinions), label: f.priceOpinions === 1 ? 'Anonymous buyer price opinion' : 'Anonymous buyer price opinions' },
  ];
  if (f.registered > 0) tiles.push({ key: 'registered', value: int(f.registered), label: f.registered === 1 ? 'Registered interested buyer' : 'Registered interested buyers' });
  const money = compactMoney(f.medianOpinion);
  if (money) tiles.push({ key: 'median', value: money, label: 'Median buyer price opinion', note: medianNote(f.priceOpinions) });
  return tiles;
}

// On a phone the tiles stack; this lets every stacked tile use the full width (clients without media queries keep
// the narrower tiles, which still read well).
const EXTRA_CSS = `
  @media only screen and (max-width: 520px) { .re-tile { max-width: 100% !important; } }`;

function tile(t, { wide = false } = {}) {
  return `<div class="re-tile" style="display:inline-block; width:100%; max-width:${wide ? TILE_MAX * 2 : TILE_MAX}px; vertical-align:top; font-size:16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:5px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td bgcolor="${TILE}" height="${TILE_HEIGHT}" valign="middle" style="background-color:${TILE}; border-radius:14px; height:${TILE_HEIGHT}px; padding:16px 12px 14px 12px; text-align:center; vertical-align:middle;">
        <div style="font-family:${FONT}; font-size:34px; line-height:38px; font-weight:800; letter-spacing:-0.5px; color:#ffffff; white-space:nowrap;">${esc(t.value)}</div>
        <div style="margin-top:8px; font-family:${FONT}; font-size:11px; line-height:15px; font-weight:700; letter-spacing:1px; text-transform:uppercase; color:${TILE_LABEL};">${esc(t.label)}</div>
        ${t.note ? `<div style="margin-top:5px; font-family:${FONT}; font-size:12px; line-height:16px; color:${TILE_NOTE};">${esc(t.note)}</div>` : ''}
      </td>
    </tr></table>
  </td></tr></table>
</div>`;
}

function tilePanel(tiles) {
  // Two to a row; an odd last tile spans the full width beneath them. Outlook (Word engine) ignores inline-block, so a
  // ghost table lays the rows out there.
  const rows = [];
  for (let i = 0; i < tiles.length; i += 2) rows.push(tiles.slice(i, i + 2));
  const body = rows.map((row) => `<!--[if mso]><table role="presentation" width="${TILE_MAX * 2}" cellpadding="0" cellspacing="0" border="0" align="center"><tr><![endif]-->
${row.map((t) => `<!--[if mso]><td width="${row.length === 1 ? TILE_MAX * 2 : TILE_MAX}" valign="top" align="center"><![endif]-->${tile(t, { wide: row.length === 1 })}<!--[if mso]></td><![endif]-->`).join('\n')}
<!--[if mso]></tr></table><![endif]-->`).join('\n');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 10px 0;">
  <tr><td bgcolor="${PANEL}" align="center" style="background-color:${PANEL}; border-radius:18px; padding:10px; text-align:center; font-size:0; line-height:0;">
${body}
  </td></tr>
</table>`;
}

export function hero(h, address) {
  if (!h?.src) return '';
  const height = h.kind === 'hero' && h.width && h.height ? ` height="${Math.round((CONTENT_WIDTH * h.height) / h.width)}"` : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0 0;">
  <tr><td bgcolor="${PANEL}" style="background-color:${PANEL}; border-radius:16px; font-family:${FONT}; font-size:14px; line-height:20px; font-weight:700; color:#ffffff; text-align:center;">
    <img src="${esc(h.src)}" width="${CONTENT_WIDTH}"${height} alt="${esc(`Listing photo: ${address}`)}" style="display:block; width:100%; max-width:${CONTENT_WIDTH}px; height:auto; border:0; outline:none; text-decoration:none; border-radius:16px; -ms-interpolation-mode:bicubic; font-family:${FONT}; font-size:14px; line-height:20px; font-weight:700; color:#ffffff;" />
  </td></tr>
</table>`;
}

// The standard orange button (emailTemplates.ctaButton's look), full width so it fits a phone: the shared one keeps a
// 296px minimum that is wider than a phone's card. Outlook (Word) draws it from VML.
export function button(text, href) {
  return `<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin:26px 0 26px 0;">
  <tr><td align="center" bgcolor="${COLORS.brand}" style="background-color:${COLORS.brand}; border-radius:12px;">
    <!--[if mso]>
    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:54px; v-text-anchor:middle; width:${CONTENT_WIDTH}px;" arcsize="22%" stroke="f" fillcolor="${COLORS.brand}">
      <w:anchorlock/>
      <center style="color:#ffffff; font-family:Arial, sans-serif; font-size:17px; font-weight:bold;">${text}</center>
    </v:roundrect>
    <![endif]-->
    <!--[if !mso]><!-- -->
    <a href="${href}" target="_blank" style="display:block; padding:17px 16px; background-color:${COLORS.brand}; color:#ffffff; text-decoration:none; border-radius:12px; font-family:${FONT}; font-size:17px; font-weight:700; letter-spacing:0.1px; line-height:20px; text-align:center;"><span style="color:#ffffff;">${text}</span></a>
    <!--<![endif]-->
  </td></tr>
</table>`;
}

export const para = (html, extra = '') => `<p class="t-body" style="margin:0 0 16px 0; font-family:${FONT}; font-size:16px; line-height:26px; color:${COLORS.body};${extra}">${html}</p>`;

/**
 * @param {object} o
 * @param {string} o.firstName        the agent's first name
 * @param {string} o.address          the short property address ('7/2311 Gold Coast Highway, Mermaid Beach')
 * @param {object} o.figures          { views, priceOpinions, registered, medianOpinion }
 * @param {object|null} o.hero        { src, width, height, kind } (hphWeeklyHero.resolveHeroImages) or null
 * @param {string|null} o.launchedAt  ISO time the campaign was created
 * @param {string} o.asAt             ISO time the figures were read
 * @param {string} o.ctaUrl           where the button goes (the agent's create-campaign page, possibly via the click link)
 * @param {string} o.recipientEmail   the address this copy goes to
 * @param {string} o.unsubscribeUrl   the marketing-only unsubscribe link (agentReengagement.marketingUnsubscribeUrl)
 * @param {object|null} o.test        { agent, maskedEmail }: a test copy for the approved inbox, never sent to an agent
 */
export function buildReengagementEmail({ firstName, address, figures, hero: heroImage = null, launchedAt = null, asAt, ctaUrl, recipientEmail, unsubscribeUrl, test = null }) {
  const tiles = reengagementTiles(figures);
  const name = String(firstName || '').trim() || 'there';
  const subject = `${test ? '[TEST] ' : ''}${SUBJECT_PREFIX}${address}`;
  const previewText = `${int(figures.priceOpinions)} buyer price ${figures.priceOpinions === 1 ? 'opinion' : 'opinions'} and ${int(figures.views)} views on ${address}. Your report is attached.`;

  const testBanner = test ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px 0;"><tr>
    <td bgcolor="#fffbeb" style="background-color:#fffbeb; border:1px solid #fcd34d; border-radius:12px; padding:12px 16px; font-family:${FONT}; font-size:13px; line-height:20px; color:#92400e;">
      <strong>TEST COPY, sent only to you.</strong> This is what ${esc(test.agent)} (${esc(test.maskedEmail)}) would receive. In this copy only, registered buyers' names and contact details in the attached report are anonymised, the button is not tracked and the Unsubscribe link changes nothing.
    </td></tr></table>` : '';

  const launched = launchedAt ? `<p class="t-muted" style="margin:6px 0 0 0; font-family:${FONT}; font-size:13px; line-height:20px; color:${COLORS.muted};">Premarket campaign launched ${esc(longDate(launchedAt))}</p>` : '';

  const bodyHTML = `${testBanner}
<p style="margin:0 0 14px 0; font-family:${FONT}; font-size:12px; line-height:16px; font-weight:700; letter-spacing:2px; text-transform:uppercase; color:${COLORS.brand};">Your Premarket results</p>
<p class="t-ink" style="margin:0 0 16px 0; font-family:${FONT}; font-size:18px; line-height:28px; font-weight:600; color:${COLORS.ink};">Morning ${esc(name)},</p>
${para(`Check out the results you've generated using Premarket for <strong class="t-ink" style="color:${COLORS.ink};">${esc(address)}</strong>!`, ' margin-bottom:0;')}
${hero(heroImage, address)}
<h1 class="h1 t-ink" style="margin:20px 0 0 0; font-family:${FONT}; font-size:26px; line-height:32px; font-weight:800; letter-spacing:-0.4px; color:${COLORS.ink};">${esc(address)}</h1>
${launched}
${tilePanel(tiles)}
<p class="t-muted" style="margin:0 0 28px 0; font-family:${FONT}; font-size:12px; line-height:18px; color:${COLORS.muted}; text-align:center;">Live Premarket figures at ${esc(clock(asAt))}, ${esc(longDate(asAt))}. Buyer price opinions are anonymous.</p>
${para("We've attached your latest Premarket report, ready to use in your next vendor conversation.")}
${para("Whether you're aligning price expectations, preparing for a reserve meeting or discussing your next marketing strategy, you've now got genuine buyer feedback to support your recommendations.")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px 0;"><tr>
  <td class="bg-warm line" bgcolor="${COLORS.warm}" style="background-color:${COLORS.warm}; border-left:4px solid ${COLORS.brand}; border-radius:12px; padding:18px 20px; font-family:${FONT}; font-size:17px; line-height:26px; font-weight:700; color:${COLORS.ink};"><span class="t-ink" style="color:${COLORS.ink};">You're not just giving your vendor your professional opinion — you're backing it up with real buyer feedback.</span></td>
</tr></table>
${para('Imagine walking into your next listing presentation or vendor meeting armed with this level of market intelligence.')}
${para("Have another property in mind? Let's put your buyer database to work again!", ' margin-bottom:0;')}
${button(CTA_TEXT, esc(ctaUrl))}
${para('Thanks for being part of the Premarket journey.')}
<p class="t-ink" style="margin:0; font-family:${FONT}; font-size:16px; line-height:24px; font-weight:700; color:${COLORS.ink};">Luke &amp; Phil</p>
<p class="t-muted" style="margin:0; font-family:${FONT}; font-size:14px; line-height:22px; color:${COLORS.muted};">Premarket Homes</p>`;

  const html = wrapEmail({
    previewText,
    bodyHTML,
    recipientEmail,
    reason: esc(REASON),
    orgLabel: 'Premarket Group Pty Ltd',
    unsubscribeUrl: esc(unsubscribeUrl),
    extraCss: EXTRA_CSS,
  });

  const tileText = tiles.map((t) => `- ${t.label}: ${t.value}${t.note ? ` (${t.note})` : ''}`).join('\n');
  const text = [
    test ? `TEST COPY, sent only to you. This is exactly what ${test.agent} (${test.maskedEmail}) would receive.\n` : null,
    `Morning ${name},`,
    `Check out the results you've generated using Premarket for ${address}!`,
    `${address}${launchedAt ? `\nPremarket campaign launched ${longDate(launchedAt)}` : ''}`,
    tileText,
    `Live Premarket figures at ${clock(asAt)}, ${longDate(asAt)}. Buyer price opinions are anonymous.`,
    "We've attached your latest Premarket report, ready to use in your next vendor conversation.",
    "Whether you're aligning price expectations, preparing for a reserve meeting or discussing your next marketing strategy, you've now got genuine buyer feedback to support your recommendations.",
    "You're not just giving your vendor your professional opinion — you're backing it up with real buyer feedback.",
    'Imagine walking into your next listing presentation or vendor meeting armed with this level of market intelligence.',
    "Have another property in mind? Let's put your buyer database to work again!",
    `${CTA_TEXT}: ${ctaUrl}`,
    'Thanks for being part of the Premarket journey.',
    'Luke & Phil\nPremarket Homes',
    '--',
    REASON,
    `Unsubscribe from Premarket updates: ${unsubscribeUrl}`,
    'Premarket Group Pty Ltd · premarket.homes',
  ].filter((x) => x !== null).join('\n\n');

  return { subject, previewText, html, text, tiles };
}
