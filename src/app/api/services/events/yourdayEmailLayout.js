/**
 * The Harcourts Your Day email layout: one branded template for every Your Day email, from the central brand
 * (utils/events/yourdayBranding.js). Pure (no Firebase, no sending), so it is previewed and unit-tested directly.
 *
 * Same email-safe rules as the Premarket design system (services/emailTemplates.js): tables, inline styles, solid
 * colours only (no gradients), system fonts, a bulletproof button with an Outlook VML version, a plain-text part.
 * Harcourts appears as a text wordmark (no logo image exists or may be invented), so the header shows even when an
 * inbox blocks images. Premarket is a quiet "Powered by Premarket" line. Until Harcourts approves the branding, every
 * email carries the concept notice.
 */
import { esc, toPlainText, BASE_URL } from '../emailTemplates';
import { YOURDAY_BRANDING, showConceptNotice } from '../../../utils/events/yourdayBranding';

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const GREY = Object.freeze({ page: '#f1f5f9', card: '#ffffff', body: '#475569', lead: '#334155', muted: '#64748b', faint: '#94a3b8', line: '#e2e8f0', panel: '#f8fafc' });

const DARK_CSS = `
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (max-width: 620px) { .yd-px { padding-left: 24px !important; padding-right: 24px !important; } .yd-h1 { font-size: 24px !important; } }
  @media (prefers-color-scheme: dark) {
    .yd-page { background-color: #0b1020 !important; }
    .yd-card { background-color: #121a2e !important; border-color: #243049 !important; }
    .yd-panel { background-color: #1a2440 !important; border-color: #243049 !important; }
    .yd-ink { color: #f1f5f9 !important; }
    .yd-body { color: #cbd5e1 !important; }
    .yd-muted { color: #94a3b8 !important; }
    a.yd-link { color: #7dd3fc !important; }
  }
`;

/** A paragraph: plain text (escaped here) or { html } for trusted markup the caller has already escaped. */
const para = (x, style) => {
  if (x == null || x === '') return '';
  const inner = typeof x === 'object' && typeof x.html === 'string' ? x.html : esc(x);
  return `<p class="yd-body" style="${style}">${inner}</p>`;
};

function button({ label, url }, brand) {
  const href = esc(url);
  const text = esc(label);
  const bg = brand.email.buttonBackground;
  const fg = brand.email.buttonText;
  const width = Math.min(360, Math.max(220, String(label).length * 9 + 72));
  return `<table role="presentation" align="center" border="0" cellspacing="0" cellpadding="0" style="margin:28px auto 18px auto;">
  <tr><td align="center" bgcolor="${bg}" style="background-color:${bg}; border-radius:999px;">
    <!--[if mso]>
    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:50px; v-text-anchor:middle; width:${width}px;" arcsize="50%" stroke="f" fillcolor="${bg}">
      <w:anchorlock/>
      <center style="color:${fg}; font-family:Arial, sans-serif; font-size:16px; font-weight:bold;">${text}</center>
    </v:roundrect>
    <![endif]-->
    <!--[if !mso]><!-- -->
    <a href="${href}" target="_blank" style="display:inline-block; min-width:${width - 64}px; padding:15px 34px; background-color:${bg}; color:${fg}; text-decoration:none; border-radius:999px; font-size:16px; font-weight:600; line-height:20px; text-align:center; font-family:${FONT};"><span style="color:${fg};">${text}</span></a>
    <!--<![endif]-->
  </td></tr>
</table>
<p class="yd-muted" style="margin:0 0 6px 0; text-align:center; font-size:12px; line-height:1.6; color:${GREY.muted}; word-break:break-all;">Button not working? Copy and paste this link into your browser:<br><a class="yd-link" href="${href}" style="color:${brand.email.link}; text-decoration:underline;">${href}</a></p>`;
}

function detailTable(rows) {
  const body = rows
    .filter((r) => Array.isArray(r) && r.length === 2)
    .map(([label, value], i) => `<tr>
      <td class="yd-muted" width="40%" valign="top" style="padding:10px 12px 10px 0; ${i ? `border-top:1px solid ${GREY.line}; ` : ''}font-size:12px; font-weight:600; color:${GREY.muted}; text-transform:uppercase; letter-spacing:0.6px;">${esc(label)}</td>
      <td class="yd-ink" valign="top" style="padding:10px 0; ${i ? `border-top:1px solid ${GREY.line}; ` : ''}font-size:14px; font-weight:600; color:#0f172a; line-height:1.4; word-break:break-word;">${esc(value)}</td>
    </tr>`)
    .join('');
  if (!body) return '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0;">
  <tr><td class="yd-panel" bgcolor="${GREY.panel}" style="background-color:${GREY.panel}; border:1px solid ${GREY.line}; border-radius:14px; padding:6px 22px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${body}</table>
  </td></tr>
</table>`;
}

/**
 * Renders a Your Day email. Every text field is PLAIN TEXT and escaped here, except `paragraphs` items given as
 * { html } (trusted, already-escaped markup). Returns { subject, html, text }.
 *
 *   subject         the subject line (also the default preheader)
 *   preheader       optional inbox preview text
 *   heading         the main heading
 *   greetingName    "Hi {name}," (omit for no greeting)
 *   paragraphs      [string | { html }]: the first is the larger lead paragraph
 *   details         optional [[label, value]] rows (plain text)
 *   cta             optional { label, url }: a navy button plus a copy-and-paste link
 *   afterCta        optional [string | { html }]: paragraphs after the button (e.g. "This link expires in 14 days")
 *   footerNote      optional small print above the footer (defaults to the brand's)
 *   recipientEmail  for the unsubscribe link
 *   reason          "You're receiving this because …" (plain text)
 *   showUnsubscribe default true; false for transactional account emails (activation, password recovery)
 *   orgLabel        footer copyright name (default 'Premarket')
 */
export function renderYourDayEmail({
  subject,
  preheader,
  heading,
  greetingName,
  paragraphs = [],
  details = null,
  cta = null,
  afterCta = [],
  footerNote,
  recipientEmail = '',
  reason = '',
  showUnsubscribe = true,
  orgLabel = 'Premarket',
  brand = YOURDAY_BRANDING,
} = {}) {
  const c = brand.colors;
  const e = brand.email;
  const preview = preheader || subject || '';
  const padded = preview ? `${esc(preview)}${'&#8199;&zwnj;'.repeat(40)}` : '';
  const year = new Date().getFullYear();
  const unsubUrl = `${BASE_URL}/unsubscribe?email=${encodeURIComponent(recipientEmail || '')}`;
  const note = footerNote === undefined ? e.footerNote : footerNote;

  const [first, ...rest] = (paragraphs || []).filter((x) => x != null && x !== '');
  const leadStyle = `margin:0 0 16px 0; font-size:17px; line-height:1.65; color:${GREY.lead};`;
  const pStyle = `margin:0 0 16px 0; font-size:15px; line-height:1.7; color:${GREY.body};`;

  const bodyHTML = [
    heading ? `<h1 class="yd-h1 yd-ink" style="margin:0 0 20px 0; font-size:28px; line-height:1.2; font-weight:700; color:${c.navy}; letter-spacing:-0.6px;">${esc(heading)}</h1>` : '',
    greetingName !== undefined && greetingName !== null ? `<p class="yd-ink" style="margin:0 0 14px 0; font-size:16px; font-weight:600; color:#0f172a;">Hi ${esc(greetingName || 'there')},</p>` : '',
    para(first, leadStyle),
    ...rest.map((x) => para(x, pStyle)),
    Array.isArray(details) ? detailTable(details) : '',
    cta && cta.url && cta.label ? button(cta, brand) : '',
    ...(afterCta || []).map((x) => para(x, `margin:12px 0 0 0; font-size:13px; line-height:1.6; color:${GREY.muted};`)),
    `<p class="yd-body" style="margin:26px 0 0 0; font-size:14px; line-height:1.6; color:${GREY.body};">Kind regards,<br/><strong class="yd-ink" style="color:#0f172a;">The Premarket team</strong></p>`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <meta name="x-apple-disable-message-reformatting">
  <title>${esc(brand.event.name)}</title>
  <!--[if mso]>
  <noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
  <style>table, td, p, a, h1 { font-family: Arial, Helvetica, sans-serif !important; }</style>
  <![endif]-->
  <style>${DARK_CSS}</style>
</head>
<body class="yd-page" bgcolor="${GREY.page}" style="margin:0; padding:0; background-color:${GREY.page}; font-family:${FONT}; color:${GREY.body}; -webkit-text-size-adjust:100%;">
  <div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; line-height:1px; color:${GREY.page};">${padded}</div>
  <table role="presentation" class="yd-page" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${GREY.page}" style="background-color:${GREY.page};">
    <tr><td align="center" style="padding:28px 16px 40px 16px;">
      <!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:600px;">

        <!-- Harcourts Your Day lockup (text wordmark) -->
        <tr><td bgcolor="${e.headerBackground}" style="background-color:${e.headerBackground}; border-radius:18px 18px 0 0; padding:26px 40px 22px 40px;" class="yd-px" data-yd-header="1">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
            <td style="font-family:${FONT}; font-size:26px; font-weight:700; letter-spacing:-0.8px; color:${e.headerText}; line-height:1;">${esc(brand.partner.wordmark)}</td>
            <td style="padding:0 14px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="1" height="24" bgcolor="#4d6383" style="width:1px; height:24px; background-color:#4d6383; font-size:0; line-height:0;">&nbsp;</td></tr></table></td>
            <td style="font-family:${FONT}; font-size:12px; font-weight:600; letter-spacing:2.6px; text-transform:uppercase; color:${e.headerText}; line-height:1;">${esc(brand.event.shortName)} <span style="color:${e.accent};">${esc(brand.event.edition)}</span></td>
          </tr></table>
        </td></tr>
        <tr><td height="3" bgcolor="${e.accent}" style="height:3px; line-height:3px; font-size:0; background-color:${e.accent};">&nbsp;</td></tr>

        <!-- Card -->
        <tr><td class="yd-card" bgcolor="${GREY.card}" style="background-color:${GREY.card}; border:1px solid ${GREY.line}; border-top:0; border-radius:0 0 18px 18px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr><td class="yd-px" style="padding:38px 44px 36px 44px;">
              ${bodyHTML}
            </td></tr>
          </table>
        </td></tr>

        <!-- Footer -->
        <tr><td align="center" style="padding:24px 24px 0 24px;">
          <p class="yd-muted" style="margin:0 0 12px 0; font-size:11px; font-weight:600; letter-spacing:1.4px; text-transform:uppercase; color:${GREY.faint};">${esc(brand.poweredBy.label)}</p>
          ${showConceptNotice(brand) ? `<p class="yd-muted" style="margin:0 0 12px 0; font-size:12px; line-height:1.6; color:${GREY.muted};" data-yd-concept="1">${esc(brand.conceptNotice)}</p>` : ''}
          ${note ? `<p class="yd-muted" style="margin:0 0 12px 0; font-size:12px; line-height:1.6; color:${GREY.muted};">${esc(note)}</p>` : ''}
          ${reason ? `<p class="yd-muted" style="margin:0 0 14px 0; font-size:12px; line-height:1.6; color:${GREY.faint};">${esc(reason)}</p>` : ''}
          <p class="yd-muted" style="margin:0 0 8px 0; font-size:12px; line-height:1.6; color:${GREY.faint};">
            ${showUnsubscribe ? `<a class="yd-link" href="${unsubUrl}" style="color:${GREY.faint}; text-decoration:underline;">Unsubscribe</a>&nbsp;&nbsp;&middot;&nbsp;&nbsp;` : ''}<a class="yd-link" href="${BASE_URL}/privacy" style="color:${GREY.faint}; text-decoration:underline;">Privacy</a>&nbsp;&nbsp;&middot;&nbsp;&nbsp;<a class="yd-link" href="${BASE_URL}" style="color:${GREY.faint}; text-decoration:underline;">premarket.homes</a>
          </p>
          <p class="yd-muted" style="margin:0; font-size:11px; line-height:1.5; color:${GREY.faint};">&copy; ${year} ${esc(orgLabel)}. All rights reserved.</p>
        </td></tr>

      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;

  return { subject: subject || brand.event.name, html, text: toPlainText(html) };
}
