// HPH weekly report: the email. "THE POWER OF PREMARKET | HPH Weekly Update".
//
// A port of the approved 26 Nov 2026 edition's builder (Desktop "Premarket - Weekly HPH Leaderboard/Template
// (reusable)/build/build.cjs"): the same design tokens, sections, headings, leaderboard and markup. What changed:
//   - every number comes from hphWeeklyFigures.js (live data at send time)
//   - the expired HPHNOVEMBER promotion is gone (no free campaign, no deadline badge, no "complimentary" section)
//   - case studies are written only from measured facts (no claims about how a campaign was distributed, no sales
//     outcomes, no testimonials); the screenshot images of edition 1 can't be captured automatically, so each case
//     study opens with a full-width 16:9 hero of its listing photo (hphWeeklyHero.js), then its figures, speed and
//     price insight as HTML
//   - serious buyers (Premarket's Serious Buyers figure, each buyer once) get a wide green tile under the headline
//     stats and in each case study that has any, plus "new serious buyers" in the 7-day line. Counts only: no buyer
//     detail, and never beside an individual price. A zero is left out rather than shown.
//   - the playbook encourages email AND SMS without claiming results it can't prove
//   - an internal note appears at the top only when something needs the recipient's attention (e.g. fewer than two
//     campaigns qualified as case studies)
// Email-safe: table layout, inline CSS, web-safe fonts, no JavaScript, no external CSS, absolute https images with
// explicit widths and alt text, hybrid columns with Outlook fallbacks. Stays readable when a client strips <style>
// (Gmail forwards, Outlook): every layout rule that matters is inline.
import { longDate, editionNumber } from './hphWeeklyTime';

export const SUBJECT_PREFIX = 'THE POWER OF PREMARKET | HPH Weekly Update | ';
export const LOGOS = {
  premarket: { src: 'https://premarket.homes/brand/premarket-on-dark.png', width: 150, height: 27, alt: 'Premarket' },
  office: { src: 'https://premarket.homes/offices/hph/logo-white.png', width: 98, height: 44, alt: 'Harcourts Property Hub' },
};

/* ── design tokens (unchanged from edition 1) ── */
const C = {
  navy: '#001f49', navy2: '#0b2b5c', navyLine: '#1d3f73', sky: '#9fc3ea',
  green: '#22c58b', greenText: '#047857', greenTint: '#ecfdf5', greenLine: '#a7f3d0',
  ink: '#0f172a', body: '#334155', muted: '#64748b', line: '#e2e8f0', page: '#e9eef5', white: '#ffffff',
  gold: '#c9a227', goldTint: '#fdf7e6', silver: '#8f9bab', silverTint: '#f2f5f9', bronze: '#b5763f', bronzeTint: '#fbf2e9',
  amber: '#92400e', amberTint: '#fffbeb', amberLine: '#fcd34d',
};
const FONT = "'Helvetica Neue',Helvetica,Arial,sans-serif";
const MEDALS = [[C.gold, C.goldTint, 'Gold'], [C.silver, C.silverTint, 'Silver'], [C.bronze, C.bronzeTint, 'Bronze']];

/* ── formatting ── */
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const int = (n) => Number(n).toLocaleString('en-AU');
const money = (n) => '$' + Math.round(n).toLocaleString('en-AU');
const pct = (n) => (n == null ? '–' : `${Number(n).toFixed(1)}%`);
const AEST = (iso) => new Date(new Date(iso).getTime() + 10 * 3600e3); // Queensland: UTC+10, no daylight saving
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const clock = (iso) => { const d = AEST(iso); const h = d.getUTCHours(); const m = String(d.getUTCMinutes()).padStart(2, '0'); return `${h % 12 || 12}:${m}${h < 12 ? 'am' : 'pm'}`; };
const dayDate = (iso) => { const d = AEST(iso); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const weekday = (iso) => DAYS[AEST(iso).getUTCDay()];
const shortDay = (iso) => { const d = AEST(iso); return `${DAYS[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
const longDay = (iso) => { const d = AEST(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const plural = (n, one, many) => `${int(n)} ${n === 1 ? one : many}`;
const duration = (min) => (min < 1 ? 'less than a minute' : min < 120 ? plural(min, 'minute', 'minutes') : min < 48 * 60 ? plural(Math.round(min / 60), 'hour', 'hours') : plural(Math.round(min / 1440), 'day', 'days'));
const PAYER_TEXT = { agent_or_vendor: 'Payable by either the agent or the vendor' };

/* ── building blocks (unchanged from edition 1) ── */
const NEW_BADGE = `<span style="display:inline-block;margin-left:6px;background:${C.green};border-radius:9px;padding:2px 7px;font-family:${FONT};font-size:10px;line-height:13px;font-weight:800;letter-spacing:1px;color:${C.white};vertical-align:2px;">NEW</span>`;
const td = (style, inner, attrs = '') => `<td ${attrs} style="${style}">${inner}</td>`;
const spacer = (h, bg) => `<tr><td height="${h}" style="height:${h}px;font-size:0;line-height:0;${bg ? `background:${bg};` : ''}"${bg ? ` bgcolor="${bg}"` : ''}>&nbsp;</td></tr>`;
const eyebrow = (t, color = C.greenText) => `<p style="margin:0 0 8px;font-family:${FONT};font-size:12px;line-height:16px;font-weight:700;letter-spacing:2px;color:${color};">${esc(t)}</p>`;
const h2 = (t, color = C.ink) => `<h2 class="h2" style="margin:0 0 12px;font-family:${FONT};font-size:28px;line-height:32px;font-weight:800;letter-spacing:-0.3px;color:${color};">${esc(t)}</h2>`;
const para = (t, color = C.body, extra = '') => `<p style="margin:0 0 12px;font-family:${FONT};font-size:16px;line-height:24px;color:${color};${extra}">${t}</p>`;
// Every full-width row's side padding has to survive a forward too. A forward drops the stylesheet, and a 32px side
// padding then leaves a 320–375px phone too little room (the logos, stat tiles and price tiles pushed the card wider
// than the screen). So the inline value is the phone's 18px, which a forward keeps; the stylesheet puts back 32px on
// desktop (a min-width media query) and Outlook for Windows, which ignores media queries, gets 32px directly.
const phonePad = (pad) => {
  const p = pad.trim().split(/\s+/);
  if (p.length >= 2 && p[1] === '32px') p[1] = '18px';
  if (p.length === 4 && p[3] === '32px') p[3] = '18px';
  return p.join(' ');
};
const rowOpen = (bg, pad, extra = '') => `<!--[if mso]><tr><td bgcolor="${bg}" style="background:${bg};padding:${pad};${extra}"><![endif]-->
<!--[if !mso]><!--><tr><td class="px" bgcolor="${bg}" style="background:${bg};padding:${phonePad(pad)};${extra}"><!--<![endif]-->`;
const section = (inner, { bg = C.white, pad = '36px 32px' } = {}) => `${rowOpen(bg, pad)}${inner}</td></tr>`;
const logo = (l) => `<img src="${l.src}" width="${l.width}" height="${l.height}" alt="${esc(l.alt)}" style="display:block;border:0;outline:none;text-decoration:none;width:${l.width}px;height:auto;max-width:${l.width}px;-ms-interpolation-mode:bicubic;font-family:${FONT};font-size:14px;line-height:18px;font-weight:700;color:#ffffff;">`;

// The case study's hero photo, full card width. A 16:9 hero carries its exact height so Outlook (which sizes images
// from their attributes) can't distort it; phones scale it down through width:100%/height:auto. The navy cell behind
// it keeps the alt text readable when a client blocks images.
const resolvedPhoto = (f) => (f.hero !== undefined ? f.hero : f.imageUrl ? { src: f.imageUrl, width: 600, height: null, kind: 'original' } : null);
function heroRow(f) {
  const h = resolvedPhoto(f);
  if (!h) return '';
  return `<tr><td align="center" bgcolor="${C.navy}" style="padding:0;background:${C.navy};font-family:${FONT};font-size:15px;line-height:21px;font-weight:700;color:${C.white};"><img src="${esc(h.src)}" width="${h.width}"${h.height ? ` height="${h.height}"` : ''} alt="${esc(`Listing photo: ${f.shortAddress}`)}" style="display:block;width:100%;max-width:${h.width}px;height:auto;border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;font-family:${FONT};font-size:15px;line-height:21px;font-weight:700;color:${C.white};"></td></tr>`;
}

// Three equal stat tiles in ONE table row (so they share a height); they stay in a row on phones.
function statRow(stats, { onNavy = false } = {}) {
  const bg = onNavy ? C.navy2 : C.white;
  const border = onNavy ? C.navyLine : C.line;
  const num = onNavy ? C.white : C.navy;
  const lab = onNavy ? C.sky : C.muted;
  const tile = (s) => td(
    // 3px sides inline, so a forward (no stylesheet) fits a narrow phone; the stylesheet puts back the original 6px (.tilepad)
    `width:32%;background:${bg};border:1px solid ${border};border-radius:12px;padding:16px 3px 14px;mso-padding-alt:16px 6px 14px;text-align:center;vertical-align:top;`,
    // the number never wraps and the label breaks only between words, even in a forward that allows breaks anywhere
    `<div class="stat" style="font-family:${FONT};font-size:34px;line-height:38px;font-weight:800;color:${num};letter-spacing:-0.5px;white-space:nowrap;">${esc(s.value)}</div>
     <div style="margin-top:6px;font-family:${FONT};font-size:11px;line-height:15px;font-weight:700;letter-spacing:1px;color:${lab};text-transform:uppercase;${WORDS}">${esc(s.label)}</div>
     ${s.note ? `<div style="margin-top:4px;font-family:${FONT};font-size:11px;line-height:14px;color:${lab};${WORDS}">${esc(s.note)}</div>` : ''}`,
    `class="tilepad" width="32%" valign="top" bgcolor="${bg}"`);
  const gap = '<td width="2%" style="width:2%;font-size:0;line-height:0;">&nbsp;</td>';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>${stats.map(tile).join(gap)}</tr></table>`;
}

// Serious buyers: one full-width tile under the stat tiles, the number beside its label, in the report's green.
// Everything is inline so a forward can't break it: the number never wraps and the words break only between words.
function buyersTile({ value, label, text }, { onNavy = false } = {}) {
  const bg = onNavy ? C.navy2 : C.greenTint;
  const border = onNavy ? `2px solid ${C.green}` : `1px solid ${C.greenLine}`;
  const num = onNavy ? C.green : C.greenText;
  const lab = onNavy ? C.white : C.greenText;
  const body = onNavy ? C.sky : C.body;
  return `<div style="height:12px;line-height:12px;font-size:0;">&nbsp;</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>
      <td bgcolor="${bg}" style="background:${bg};border:${border};border-radius:12px;padding:14px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td width="1%" valign="middle" style="padding:0 14px 0 2px;white-space:nowrap;font-family:${FONT};font-size:40px;line-height:44px;font-weight:800;letter-spacing:-0.5px;color:${num};">${esc(value)}</td>
          <td valign="middle" style="${WORDS}">
            <div style="font-family:${FONT};font-size:12px;line-height:16px;font-weight:800;letter-spacing:1.4px;color:${lab};text-transform:uppercase;${WORDS}">${esc(label)}</div>
            <div style="margin-top:3px;font-family:${FONT};font-size:13px;line-height:18px;color:${body};${WORDS}">${esc(text)}</div>
          </td>
        </tr></table>
      </td></tr></table>`;
}
const seriousLabel = (n) => (n === 1 ? 'Serious buyer identified' : 'Serious buyers identified');
const whoRegistered = (n) => (n === 1 ? 'A potential buyer who registered their interest' : 'Potential buyers who registered their interest');
// Since-launch serious buyers for the header tile, or null when there are none yet (a zero is never shown).
function hphBuyersFacts(t) {
  if (!(t.seriousBuyers > 0)) return null;
  const repeat = t.registrations > t.seriousBuyers ? ` Each buyer is counted once (${plural(t.registrations, 'registration', 'registrations')} in all).` : '';
  return { value: int(t.seriousBuyers), label: seriousLabel(t.seriousBuyers), text: `${whoRegistered(t.seriousBuyers)} through an HPH Premarket campaign since launch, on top of the price feedback.${repeat}` };
}
// A featured campaign's serious buyers, or null when it has none (the tile is left out rather than showing a zero).
function caseBuyersFacts(f) {
  if (!(f.seriousBuyers > 0)) return null;
  return { value: int(f.seriousBuyers), label: seriousLabel(f.seriousBuyers), text: `${whoRegistered(f.seriousBuyers)} through ${f.firstName}’s Premarket campaign, on top of the price feedback. Buyer details are never shown in this report.` };
}

/* ── context shared by every section ── */
function context(figures, { dateKey, test = false }) {
  const end = figures.period.end;
  const periodLabel = `since Premarket launched with HPH (${longDay(figures.period.start)}) to ${clock(end)} ${shortDay(end)} AEST`;
  const pr = figures.pricing || {};
  const price = Number(pr.retailCampaignPrice);
  const pricing = Number.isFinite(price) && price > 0 && PAYER_TEXT[pr.retailCampaignPayer]
    ? { amount: `$${int(price)}`, payer: PAYER_TEXT[pr.retailCampaignPayer], value: price }
    : null;
  const flags = [...(figures.flags || [])];
  if (!pricing) flags.push({ code: 'pricing-unavailable', message: 'HPH’s campaign price or payer is not the approved $199 agent-or-vendor setup, so the price section was left out. Check Office settings before forwarding.' });
  const snapshotLabel = `${clock(figures.snapshotAt)} AEST, ${dayDate(figures.snapshotAt)} ${AEST(figures.snapshotAt).getUTCFullYear()}`;
  // A test is a preview of the next edition, built from live data at the moment it is sent: say so, so it is never
  // mistaken for a copy of an edition already sent (whose case studies are never repeated).
  if (test) flags.unshift({ code: 'test-preview', message: `Test email: a preview of the ${longDate(dateKey)} edition, built from live data at ${snapshotLabel}. Case studies come from the 7 days before this moment, and campaigns featured in an edition already sent are never repeated, so they can differ from an earlier email. The weekly delivery is not affected.` });
  return { F: figures, dateKey, periodLabel, pricing, flags, headings: headings(figures.featured), snapshotLabel };
}

/* ── sections ── */
// Shown only when something needs the recipient's attention before forwarding. Never names or ranks agents.
const NOTIFY = new Set(['test-preview', 'insufficient-case-studies', 'pricing-unavailable', 'empty-leaderboard']);
function internalNote(X) {
  const items = X.flags.filter((f) => NOTIFY.has(f.code));
  if (!items.length) return '';
  return `${rowOpen(C.amberTint, '16px 32px', `border-bottom:2px solid ${C.amberLine};`)}
    <p style="margin:0 0 6px;font-family:${FONT};font-size:11px;line-height:15px;font-weight:800;letter-spacing:1.6px;color:${C.amber};">INTERNAL NOTE · REMOVE BEFORE FORWARDING</p>
    ${items.map((f) => `<p style="margin:0 0 4px;font-family:${FONT};font-size:14px;line-height:20px;color:${C.ink};">${esc(f.message)}</p>`).join('')}
  </td></tr>`;
}

function header(X) {
  const t = X.F.totals;
  const w = X.F.week;
  const buyers = hphBuyersFacts(t);
  // The title is 44px on desktop and 33px on phones. Inline it carries the phone size (a forward keeps that, and
  // "PREMARKET" at 44px is wider than a narrow phone); the stylesheet restores 44px on desktop, and Outlook for Windows
  // gets its own 44px copy.
  const h1Style = (size, line) => `margin:0;font-family:${FONT};font-size:${size}px;line-height:${line}px;font-weight:800;letter-spacing:-0.5px;color:${C.white};`;
  return `${rowOpen(C.navy, '22px 32px 0')}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="left" valign="middle">${logo(LOGOS.premarket)}</td>
      <td align="right" valign="middle">${logo(LOGOS.office)}</td>
    </tr></table>
  </td></tr>
  ${rowOpen(C.navy, '34px 32px 10px', 'text-align:center;')}
    <p style="margin:0 0 14px;font-family:${FONT};font-size:12px;line-height:16px;font-weight:700;letter-spacing:2.4px;color:${C.sky};">EDITION ${editionNumber(X.dateKey)} &nbsp;·&nbsp; ${esc(longDate(X.dateKey).toUpperCase())}</p>
    <!--[if mso]><h1 style="${h1Style(44, 46)}">THE POWER OF PREMARKET</h1><![endif]-->
    <!--[if !mso]><!--><h1 class="h1" style="${h1Style(33, 36)}${WORDS}">THE POWER OF PREMARKET</h1><!--<![endif]-->
    <p style="margin:14px 0 0;font-family:${FONT};font-size:17px;line-height:24px;font-weight:800;letter-spacing:2.6px;color:${C.green};">THE WEEKLY HPH LEADERBOARD 🏆</p>
    <p style="margin:18px auto 0;max-width:440px;font-family:${FONT};font-size:17px;line-height:25px;color:#d6e3f3;">Since Premarket launched with HPH, here are the results.</p>
    <p class="headline" style="margin:12px 0 0;font-family:${FONT};font-size:30px;line-height:36px;font-weight:800;letter-spacing:0.5px;color:${C.white};">HUGE RESULTS, GUYS! 🎉</p>
  </td></tr>
  ${rowOpen(C.navy, '22px 32px 34px')}
    ${statRow([
      { value: int(t.priceOpinions), label: 'Price opinions' },
      { value: int(t.views), label: 'Buyer views' },
      { value: int(t.agentsWithCampaigns), label: 'Agents on Premarket' },
    ], { onNavy: true })}
    ${buyers ? buyersTile(buyers, { onNavy: true }) : ''}
    <p style="margin:12px 0 0;font-family:${FONT};font-size:12px;line-height:17px;color:${C.sky};text-align:center;">Across <strong style="color:${C.white};">${plural(t.campaigns, 'Harcourts Property Hub campaign', 'Harcourts Property Hub campaigns')}</strong> ${esc(X.periodLabel)}.</p>
    <p style="margin:6px 0 0;font-family:${FONT};font-size:12px;line-height:17px;color:${C.sky};text-align:center;">In the last 7 days: <strong style="color:${C.white};">${plural(w.newCampaigns, 'new campaign', 'new campaigns')}</strong> · <strong style="color:${C.white};">${plural(w.views, 'buyer view', 'buyer views')}</strong> · <strong style="color:${C.white};">${plural(w.priceOpinions, 'price opinion', 'price opinions')}</strong>${w.newSeriousBuyers > 0 ? ` · <strong style="color:${C.green};">${plural(w.newSeriousBuyers, 'new serious buyer', 'new serious buyers')}</strong>` : ''}</p>
  </td></tr>`;
}

// The leaderboard has to survive being forwarded. A forward drops the <style> block (its classes and media queries go
// with it), and Outlook on iPhone also lets words break anywhere: the old fixed-width number columns then left the
// agent column about 40px wide, wrapping names every few letters. So everything the table needs on a phone is inline:
//  - names and suburbs break only between words, whatever the forwarding app does (word-break:normal);
//  - numbers and column labels never wrap (white-space:nowrap);
//  - the rank column keeps its fixed 52px (the badge is a fixed size); the three number columns have percentage
//    widths, so on a phone they shrink to their contents and the agent column takes the rest, while on desktop
//    (Outlook for Windows included) they come out at the original widths;
//  - inline paddings are the tight phone values, and the rows sit 12px from the card edge instead of 32px.
// The stylesheet, which the email keeps until someone forwards it, puts back the original spacing exactly (.lb* rules).
const WORDS = 'word-break:normal;overflow-wrap:break-word;word-wrap:break-word;';
function leaderboard(X) {
  const full = X.F.leaderboard.slice(0, 6);
  const leader = full[0];
  // widths go in both the attribute and the style: some forwarders drop one or the other
  const th = (t, align, w = '', cls = '') => `<th class="lbth${cls}" align="${align}" ${w ? `width="${w}"` : ''} style="${w ? `width:${w.endsWith('%') ? w : `${w}px`};` : ''}padding:0 4px 8px;font-family:${FONT};font-size:10px;line-height:13px;font-weight:700;letter-spacing:0.5px;color:${C.muted};text-align:${align};white-space:nowrap;">${t}</th>`;
  const rows = full.map((g, i) => {
    const [ring, tint, medal] = MEDALS[i] || [C.line, C.white, null];
    const badge = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="34" height="34" align="center" valign="middle" bgcolor="${medal ? ring : C.white}" style="width:34px;height:34px;border-radius:17px;background:${medal ? ring : C.white};border:${medal ? 'none' : `2px solid ${C.line}`};font-family:${FONT};font-size:16px;line-height:34px;font-weight:800;color:${medal ? C.white : C.muted};text-align:center;white-space:nowrap;"${medal ? ` title="${medal}"` : ''}>${g.rank}</td></tr></table>`;
    const cell = (inner, align, extra = '', cls = '') => `<td class="lbcell${cls}" align="${align}" valign="middle" style="padding:12px 4px;border-top:1px solid ${i === 0 ? 'transparent' : C.line};${extra}">${inner}</td>`;
    const big = (t, color = C.navy) => `<span class="lbnum" style="font-family:${FONT};font-size:${i < 3 ? 24 : 20}px;line-height:26px;font-weight:800;color:${color};white-space:nowrap;">${t}</span>`;
    const small = (t) => `<span class="lbsmall" style="font-family:${FONT};font-size:15px;line-height:20px;font-weight:700;color:${C.body};white-space:nowrap;">${t}</span>`;
    return `<tr bgcolor="${tint}" style="background:${tint};">
      ${cell(badge, 'left', `padding-left:6px;${medal ? `border-left:4px solid ${ring};` : 'border-left:4px solid transparent;'}`, ' lbrank')}
      ${cell(`<div class="lbname" style="font-family:${FONT};font-size:16px;line-height:20px;font-weight:800;color:${C.ink};${WORDS}">${esc(g.agent)}${g.newThisWeek ? NEW_BADGE : ''}</div>
              <div class="lbaddr" style="font-family:${FONT};font-size:12px;line-height:16px;color:${C.muted};${WORDS}">${esc(g.campaigns.join(' · '))}</div>`, 'left', WORDS)}
      ${cell(big(int(g.priceOpinions)), 'right', 'white-space:nowrap;')}
      ${cell(small(int(g.views)), 'right', 'white-space:nowrap;')}
      ${cell(small(pct(g.conversionPct)), 'right', 'padding-right:8px;white-space:nowrap;', ' lbconv')}
    </tr>`;
  }).join('');
  const intro = `
    ${eyebrow('THE LEADERBOARD · SINCE LAUNCH')}
    ${h2('Who’s leading HPH since launch')}
    ${leader ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px;"><tr>
      <td bgcolor="${C.navy}" style="background:${C.navy};border-radius:12px;padding:14px 18px;">
        <p style="margin:0;font-family:${FONT};font-size:12px;line-height:16px;font-weight:700;letter-spacing:2px;color:${C.gold};">🏆 LEADING SINCE LAUNCH</p>
        <p style="margin:4px 0 0;font-family:${FONT};font-size:20px;line-height:26px;font-weight:800;color:${C.white};">${esc(leader.agent)} <span style="font-weight:400;color:${C.sky};">· ${plural(leader.priceOpinions, 'anonymous price opinion', 'anonymous price opinions')}</span></p>
      </td></tr></table>` : ''}`;
  const footnote = `<p style="margin:14px 0 0;font-family:${FONT};font-size:12px;line-height:17px;color:${C.muted};">Ranked by anonymous price opinions ${esc(X.periodLabel)}, then by conversion. Views are buyer page views in the same period; conversion = price opinions ÷ views. Interest registrations without a price are not counted as price opinions. Test campaigns and internal test submissions are excluded. Agents with more than one campaign are combined.</p>`;
  if (!rows) return section(`${intro}${para('The leaderboard fills up as soon as the first price opinions arrive.')}${footnote}`);
  // The rows get a band of their own so they can sit nearer the card edge than the text. Outlook for Windows ignores
  // media queries, so it is given the original 32px directly.
  return `${section(intro, { pad: '36px 32px 0' })}
<!--[if mso]><tr><td bgcolor="${C.white}" style="background:${C.white};padding:0 32px;"><![endif]-->
<!--[if !mso]><!--><tr><td class="lbpad" bgcolor="${C.white}" style="background:${C.white};padding:0 12px;"><!--<![endif]-->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
      <tr>${th('RANK', 'left', '52', ' lbw52')}${th('AGENT', 'left')}${th('PRICE<br>OPINIONS', 'right', '15%', ' lbw70')}${th('VIEWS', 'right', '13%', ' lbw58')}${th('CONV.', 'right', '14%', ' lbw64')}</tr>
      ${rows}
    </table>
</td></tr>
${section(footnote, { pad: '0 32px 36px' })}`;
}

// A shoutout to everyone getting started. Deliberately names, ranks and counts NO individual agents outside the Top 6:
// nobody is singled out for fewer views or opinions.
function shoutout(X) {
  const n = X.F.totals.newAgentsThisWeek;
  return section(`
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td bgcolor="${C.greenTint}" style="background:${C.greenTint};border:1px solid ${C.greenLine};border-radius:16px;padding:28px 24px 16px;text-align:center;">
        ${h2('A BIG SHOUTOUT TO EVERYONE GETTING STARTED! 🎉')}
        ${para(esc('To every agent who’s taken the leap and launched their first Premarket campaign — thank you! It’s fantastic to see more of the HPH team getting involved and putting their buyer databases to work.'))}
        ${n > 0 ? para(`<strong style="color:${C.ink};">${esc(n === 1 ? 'One more agent launched their first Premarket campaign this week. Welcome aboard!' : `${int(n)} more agents launched their first Premarket campaign this week. Welcome aboard!`)}</strong>`) : ''}
        ${para(esc('We’re only just getting started, and we can’t wait to see what the coming weeks bring!'))}
      </td></tr></table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;"><tr>
      <td bgcolor="${C.navy}" style="background:${C.navy};border-radius:14px;padding:22px 22px 20px;text-align:center;">
        <p style="margin:0 0 6px;font-family:${FONT};font-size:22px;line-height:28px;font-weight:800;color:${C.white};">Haven’t launched your first campaign yet?</p>
        <p style="margin:0 0 10px;font-family:${FONT};font-size:16px;line-height:23px;color:#d6e3f3;">Contact your HPH BSO and they’ll set it up for you.</p>
        <p style="margin:0;"><span style="display:inline-block;background:${C.green};border-radius:20px;padding:8px 16px;font-family:${FONT};font-size:14px;line-height:18px;font-weight:800;color:${C.white};">📧 Email + 📱 SMS it to your database</span></p>
        ${X.pricing ? `<p style="margin:12px 0 0;font-family:${FONT};font-size:14px;line-height:20px;color:${C.sky};">Just ${esc(X.pricing.amount)} per campaign, ${esc(X.pricing.payer.replace(/^Payable/, 'payable'))} (details below).</p>` : ''}
      </td></tr></table>
  `, { pad: '8px 32px 36px' });
}

// Every heading is backed by the case study's own figures; the second case study never repeats the first's heading.
function headingOptions(f) {
  const first = f.firstName.toUpperCase();
  return [
    f.surge && f.surge.firstOpinionMinutes !== null && f.surge.firstOpinionMinutes <= 10 && `${first}’S BUYERS RESPONDED IN MINUTES.`,
    f.surge && f.surge.h2.priceOpinions >= 5 && `${first}’S BUYERS DIDN’T WAIT.`,
    f.weekPriceOpinions >= 10 && `${first}’S BUYERS HAD PLENTY TO SAY.`,
    `${first}’S BUYERS HAD THEIR SAY.`,
  ].filter(Boolean).map((h) => ({ h, key: h.slice(first.length) }));
}
function headings(featured) {
  const used = new Set();
  return featured.map((f) => {
    const opts = headingOptions(f);
    const pick = opts.find((o) => !used.has(o.key)) || opts[opts.length - 1];
    used.add(pick.key);
    return pick.h;
  });
}

function copyFor(f) {
  const launched = f.createdAt ? ` on ${dayDate(f.createdAt)}` : '';
  const weekPart = f.weekPriceOpinions !== f.priceOpinions ? `, ${int(f.weekPriceOpinions)} of them in the last 7 days` : '';
  return `${f.firstName} launched this campaign on Premarket${launched}. Buyers have viewed it ${plural(f.views, 'time', 'times')} and shared ${plural(f.priceOpinions, 'anonymous price opinion', 'anonymous price opinions')}${weekPart}.`;
}

// Serious buyers have a tile of their own (caseBuyersFacts), so the third tile is always about speed or conversion.
function thirdStat(f) {
  if (f.surge && f.surge.h2.priceOpinions >= 3) return { value: int(f.surge.h2.priceOpinions), label: 'Price opinions in the first 2 hours' };
  return { value: pct(f.conversionPct), label: 'Of views became price opinions' };
}

function speedLine(f) {
  const s = f.surge;
  if (s) {
    const first = s.firstOpinionMinutes === null ? '' : s.firstOpinionMinutes < 1
      ? ', the first price opinion arrived <strong>within a minute</strong>.'
      : `, the first price opinion arrived <strong>${plural(s.firstOpinionMinutes, 'minute', 'minutes')}</strong> later.`;
    return `When buyer activity surged at <strong>${clock(s.at)} on ${esc(weekday(s.at))}</strong>${first || ','} <strong>${int(s.h1.views)} views and ${plural(s.h1.priceOpinions, 'price opinion', 'price opinions')}</strong> followed in the first hour${s.h2.priceOpinions > s.h1.priceOpinions ? `, and ${int(s.h2.priceOpinions)} within two hours` : ''}.`;
  }
  if (f.minutesFirstViewToFirstOpinion !== null) {
    return `Buyers started viewing at <strong>${clock(f.firstViewAt)} on ${esc(weekday(f.firstViewAt))}</strong>, and the first price opinion arrived <strong>${duration(f.minutesFirstViewToFirstOpinion)}</strong> later.`;
  }
  return '';
}

// Words for the price comparison, shared by the HTML card and the plain text. Never says "value" or "valuation".
function priceFacts(f) {
  const l = f.limits || {};
  const atLimits = (l.atFloor || 0) + (l.atCeiling || 0);
  const base = f.listedPrice ? 'the listed price' : 'the campaign’s price guide';
  const limitNote = [
    l.atFloor ? `${int(l.atFloor)} of the ${int(f.priceOpinions)} opinions were at ${money(l.sliderMin)}, the lowest price the buyer slider allows (25% below ${base}), so those buyers may have gone lower.` : '',
    l.atCeiling ? `${int(l.atCeiling)} of the ${int(f.priceOpinions)} opinions were at ${money(l.sliderMax)}, the highest price the buyer slider allows (25% above ${base}), so those buyers may have gone higher.` : '',
    atLimits ? 'This doesn’t change the median: it would be the same either way.' : '',
  ].filter(Boolean).join(' ');
  const out = {
    basis: `Based on ${plural(f.priceOpinions, 'anonymous price opinion', 'anonymous price opinions')}`,
    range: atLimits ? '' : `Opinions ranged from ${money(f.lowOpinion)} to ${money(f.highOpinion)}.`,
    limitNote,
    note: 'Buyer opinions represent feedback from participating buyers, not a formal property valuation.',
  };
  if (f.listedPrice) {
    // Rounded exactly like the vendor report's "Listing vs Median" (reportService.js), so the two never disagree.
    const signed = Math.round(((f.medianOpinion - f.listedPrice) / f.listedPrice) * 100);
    const p = Math.abs(signed);
    const dir = signed < 0 ? 'below' : signed > 0 ? 'above' : null;
    Object.assign(out, {
      listed: f.listedPrice,
      diffBig: dir ? `${dir === 'below' ? '−' : '+'}${p}%` : '0%',
      diffLine: dir ? `Median Buyer Opinion is ${p}% ${dir} the listed price` : 'Median Buyer Opinion is in line with the listed price',
    });
  }
  return out;
}

// Listed price vs Median Buyer Opinion (edition 1's card), or the median on its own when there is no single listed price.
function priceCard(f) {
  if (!f.medianOpinion) return '';
  const p = priceFacts(f);
  const tile = (label, value, { bg, labelColor, valueColor, border, width = '46%' }) => td(
    `width:${width};background:${bg};border:${border};border-radius:12px;padding:14px 4px 13px;mso-padding-alt:14px 10px 13px;text-align:center;vertical-align:middle;`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="28" valign="bottom" align="center" style="height:28px;font-family:${FONT};font-size:11px;line-height:14px;font-weight:800;letter-spacing:1.2px;color:${labelColor};text-transform:uppercase;text-align:center;">${esc(label)}</td></tr></table>
     <div class="pricebig" style="margin-top:6px;font-family:${FONT};font-size:22px;line-height:28px;font-weight:800;letter-spacing:-0.5px;color:${valueColor};white-space:nowrap;">${money(value)}</div>`,
    `class="pricepad" width="${width}" valign="middle" bgcolor="${bg}"`); // 4px sides inline (forward-safe), 10px restored by .pricepad
  const navyTile = (width) => tile('Median Buyer Opinion', f.medianOpinion, { bg: C.navy, labelColor: C.sky, valueColor: C.white, border: `1px solid ${C.navy}`, width });
  const tiles = p.listed
    ? `${tile('Listed price', p.listed, { bg: '#f1f5f9', labelColor: C.muted, valueColor: C.ink, border: `1px solid ${C.line}` })}
        <td width="8%" align="center" valign="middle" style="width:8%;font-family:${FONT};font-size:13px;line-height:16px;font-weight:800;color:${C.muted};white-space:nowrap;">vs</td>
        ${navyTile('46%')}`
    : `<td width="20%" style="width:20%;font-size:0;line-height:0;">&nbsp;</td>${navyTile('60%')}<td width="20%" style="width:20%;font-size:0;line-height:0;">&nbsp;</td>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 6px;"><tr>
    <td style="border:2px solid ${C.navy};border-radius:16px;padding:18px 16px 16px;">
      <p style="margin:0 0 12px;font-family:${FONT};font-size:12px;line-height:16px;font-weight:700;letter-spacing:1.8px;color:${C.greenText};text-align:center;">PRICE INSIGHT</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>${tiles}</tr></table>
      ${p.listed ? `<p style="margin:14px 0 0;text-align:center;"><span style="display:inline-block;background:${C.goldTint};border:1px solid #ecd9a0;border-radius:20px;padding:7px 14px;font-family:${FONT};font-size:15px;line-height:20px;color:${C.ink};"><strong style="font-size:17px;">${esc(p.diffBig)}</strong>&nbsp; compared with the listed price</span></p>` : ''}
      <p style="margin:8px 0 0;font-family:${FONT};font-size:14px;line-height:20px;font-weight:700;color:${C.navy};text-align:center;">${esc(p.basis)}</p>
      ${p.limitNote ? `<p style="margin:10px 0 0;font-family:${FONT};font-size:13px;line-height:19px;color:${C.body};text-align:center;">${esc(p.limitNote)}</p>` : ''}
      <p style="margin:12px 0 0;font-family:${FONT};font-size:14px;line-height:21px;color:${C.body};text-align:center;">${p.range ? `${esc(p.range)} ` : ''}That’s the kind of early, evidence-based feedback that makes the vendor conversation easier.</p>
      <p style="margin:10px 0 0;font-family:${FONT};font-size:12px;line-height:17px;color:${C.muted};text-align:center;">${esc(p.note)}</p>
    </td></tr></table>`;
}

function caseStudy(f, i, heading) {
  const speed = speedLine(f);
  const buyers = caseBuyersFacts(f);
  return `${section(eyebrow(`CASE STUDY ${i + 1} · ${f.suburb.toUpperCase()}`), { pad: '34px 32px 0' })}
  ${heroRow(f)}
  ${section(`
    <p style="margin:0 0 4px;font-family:${FONT};font-size:20px;line-height:26px;font-weight:800;color:${C.navy};">${esc(f.shortAddress)}</p>
    <p style="margin:0 0 18px;font-family:${FONT};font-size:14px;line-height:20px;color:${C.muted};">${esc(f.agent)} &nbsp;·&nbsp; Harcourts Property Hub</p>
    ${h2(heading)}
    ${para(esc(copyFor(f)))}
    <div style="height:8px;line-height:8px;font-size:0;">&nbsp;</div>
    ${statRow([{ value: int(f.views), label: 'Property views' }, { value: int(f.priceOpinions), label: 'Anonymous price opinions' }, thirdStat(f)])}
    ${buyers ? buyersTile(buyers) : ''}
    ${speed ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 8px;"><tr>
      <td style="border-left:4px solid ${C.green};padding:4px 0 4px 14px;font-family:${FONT};font-size:15px;line-height:22px;color:${C.body};">⏱&nbsp; ${speed}</td></tr></table>` : ''}
    ${priceCard(f)}
  `, { pad: '22px 32px 36px' })}`;
}

const PLAYBOOK = [
  'The strategy is simple: send your Premarket campaign to your existing buyer database by email AND by SMS.',
  'Email reaches buyers at their desk. SMS reaches them on their phone. Using both gives every buyer on your database the chance to have their say.',
  'No complicated marketing strategy. No waiting weeks for feedback.',
  'Just real buyers, real opinions and better information.',
];
const TAKEAWAY = 'Your database already has buyers. Premarket helps you understand what they’re thinking.';
function together(F) {
  if (F.featured.length < 2) return null;
  const [a, b] = F.featured;
  return { opinions: a.priceOpinions + b.priceOpinions, views: a.views + b.views, seriousBuyers: F.featuredSeriousBuyers || 0 };
}
const togetherLine = (tg, strong = (s) => s) => (tg.seriousBuyers > 0
  ? `This week’s two case studies: ${strong(plural(tg.opinions, 'anonymous price opinion', 'anonymous price opinions'))}, ${strong(plural(tg.views, 'property view', 'property views'))} and ${strong(plural(tg.seriousBuyers, 'serious buyer', 'serious buyers'))} between them.`
  : `This week’s two case studies: ${strong(`${int(tg.opinions)} anonymous price opinions`)} and ${strong(`${int(tg.views)} property views`)} between them.`);
function strategy(X) {
  const tg = together(X.F);
  return section(`
    ${eyebrow('THE PLAYBOOK', C.green)}
    ${h2('EMAIL + SMS. EVERY CAMPAIGN.', C.white)}
    ${PLAYBOOK.map((p) => para(esc(p), '#d6e3f3')).join('')}
    ${tg ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 22px;"><tr>
      <td bgcolor="${C.navy2}" style="background:${C.navy2};border:1px solid ${C.navyLine};border-radius:12px;padding:14px 16px;font-family:${FONT};font-size:14px;line-height:21px;color:${C.sky};text-align:center;">
        ${togetherLine(tg, (s) => `<strong style="color:${C.white};">${s}</strong>`)}
      </td></tr></table>` : '<div style="height:10px;line-height:10px;font-size:0;">&nbsp;</div>'}
    <p class="quote" style="margin:0;font-family:${FONT};font-size:26px;line-height:34px;font-weight:800;color:${C.white};letter-spacing:-0.2px;"><span style="color:${C.green};">“</span>${esc(TAKEAWAY)}<span style="color:${C.green};">”</span></p>
  `, { bg: C.navy, pad: '40px 32px 44px' });
}

const pricingCopy = (amount) => `Dave believes so strongly in what Premarket can deliver for Harcourts Property Hub that the office is subsidizing the ongoing cost to just ${amount} per campaign, payable by either the agent or vendor.`;
// The price and its copy sit side by side on desktop and stack on a phone. They're two inline blocks (186px + 300px =
// the card's 486px inner width) rather than table cells, so they also stack in a forwarded copy, which has no
// stylesheet: as cells, the copy was squeezed into a ~85px column and broke mid-word. Outlook for Windows keeps the
// original two-cell table.
function pricingSection(X) {
  if (!X.pricing) return '';
  return section(`
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="border:1px solid ${C.line};border-radius:16px;padding:26px 24px;">
        ${eyebrow('ONGOING CAMPAIGN PRICE')}
        <div style="font-size:0;line-height:0;"><!--[if mso]><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="170" valign="middle" style="padding:0 16px 8px 0;"><![endif]--><div class="stackcell" style="display:inline-block;width:100%;max-width:186px;vertical-align:middle;"><div class="stackpad" style="padding:0 16px 8px 0;mso-padding-alt:0;">
            <div style="font-family:${FONT};font-size:52px;line-height:54px;font-weight:800;color:${C.navy};letter-spacing:-1px;white-space:nowrap;">${esc(X.pricing.amount)}</div>
            <div style="font-family:${FONT};font-size:14px;line-height:19px;font-weight:700;color:${C.ink};">total per campaign</div>
            <div style="font-family:${FONT};font-size:12px;line-height:17px;color:${C.muted};${WORDS}">${esc(X.pricing.payer)}</div>
          </div></div><!--[if mso]></td><td valign="middle" style="padding:0 0 8px;"><![endif]--><div class="stackcell" style="display:inline-block;width:100%;max-width:300px;vertical-align:middle;"><div style="padding:0 0 8px;mso-padding-alt:0;font-family:${FONT};font-size:16px;line-height:24px;color:${C.body};${WORDS}">${esc(pricingCopy(X.pricing.amount))}</div></div><!--[if mso]></td></tr></table><![endif]--></div>
      </td></tr></table>
  `, { pad: '36px 32px 36px' });
}

const CLOSING_COPY = 'Contact your HPH BSO to set up your next Premarket campaign, then send it to your database by email and SMS. We’ll see you on the leaderboard next Thursday.';
function closing() {
  return section(`
    ${h2('Ready to put your database to work?', C.white)}
    ${para(esc(CLOSING_COPY), '#d6e3f3', 'margin-bottom:18px;')}
    <p style="margin:0;font-family:${FONT};font-size:14px;line-height:20px;font-weight:800;letter-spacing:1.4px;color:${C.green};">HARCOURTS PROPERTY HUB × PREMARKET</p>
  `, { bg: C.navy, pad: '38px 32px 40px' });
}

// How serious buyers are counted and how case studies are chosen, in plain words (shared by the HTML and the text).
const SERIOUS_NOTE = 'Serious buyers are Premarket’s Serious Buyers figure: buyers who registered their interest through a campaign. Each buyer is counted once, however many registrations they made. Registrations are kept separate from anonymous price opinions, never linked to them and never counted as one.';
// A past edition rebuilt in the current design keeps the case studies it was sent with, which may have been ranked by
// an earlier rule: its note then states only the guardrails that applied, not the current order.
const selectionNote = (X) => `Case studies: chosen from campaigns with at least 5 price opinions in the 7 days to ${shortDay(X.F.period.end)}, one per agent and never featured before${X.F.forcedFeatured ? '' : ', by serious buyers identified in those 7 days, then price opinions, conversion and speed of response'}.`;
function footer(X) {
  return `${rowOpen(C.page, '22px 32px 30px', `font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};`)}
    <p style="margin:0 0 8px;">Results from Premarket’s live campaign records at ${esc(X.snapshotLabel)}. Leaderboard period: ${esc(X.periodLabel)}. ${esc(selectionNote(X))}</p>
    <p style="margin:0 0 8px;">${esc(SERIOUS_NOTE)}</p>
    <p style="margin:0 0 8px;">Price opinions are anonymous buyer feedback, shown in aggregate only. They are not a valuation or appraisal. No buyer’s identity is shared in this email.</p>
    <p style="margin:0;">Internal update for Harcourts Property Hub team members. Please don’t forward outside HPH.</p>
  </td></tr>`;
}

function previewText(X) {
  const t = X.F.totals;
  return t.seriousBuyers > 0
    ? `${int(t.priceOpinions)} price opinions, ${plural(t.seriousBuyers, 'serious buyer', 'serious buyers')} and ${int(t.views)} buyer views since launch. Who’s leading HPH this week?`
    : `${int(t.priceOpinions)} price opinions and ${int(t.views)} buyer views since launch. Who’s leading HPH this week?`;
}

function htmlDocument(X, subject) {
  const body = [
    internalNote(X),
    header(X),
    leaderboard(X),
    shoutout(X),
    ...X.F.featured.map((f, i) => (i ? spacer(10, C.page) : '') + caseStudy(f, i, X.headings[i])),
    strategy(X),
    pricingSection(X),
    closing(),
    footer(X),
  ].join('\n');
  return `<!doctype html>
<html lang="en-AU" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(subject)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>
  body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
  table,td{mso-table-lspace:0pt;mso-table-rspace:0pt;border-collapse:collapse;}
  img{-ms-interpolation-mode:bicubic;}
  a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important;}
  /* Prices are 22px inline so they fit a phone even when a forward strips this block; desktop clients get edition 1's 27px. */
  /* Leaderboard (.lb*): its inline values are the forward-proof ones (see leaderboard()). The rules below put back the
     original spacing and column widths in the email as sent. They live ONLY inside media queries, because some
     forwarding editors (Outlook on the web's, for one) copy plain stylesheet rules into inline styles but skip media
     queries: a plain rule here would carry the old fixed widths into every forwarded copy. */
  @media only screen and (min-width:621px){
    .px{padding-left:32px!important;padding-right:32px!important;}
    .h1{font-size:44px!important;line-height:46px!important;}
    .tilepad{padding-left:6px!important;padding-right:6px!important;}
    .pricepad{padding-left:10px!important;padding-right:10px!important;}
    .pricebig{font-size:27px!important;line-height:32px!important;}
    .lbth{padding-left:6px!important;padding-right:6px!important;letter-spacing:1.2px!important;}
    .lbcell{padding-left:5px!important;padding-right:5px!important;}
    .lbrank{padding-left:10px!important;}
    .lbconv{padding-right:12px!important;}
    .lbpad{padding-left:32px!important;padding-right:32px!important;}
    .lbw52{width:52px!important;} .lbw70{width:70px!important;} .lbw58{width:58px!important;} .lbw64{width:64px!important;}
  }
  @media only screen and (max-width:620px){
    .lbth{padding-left:6px!important;padding-right:6px!important;letter-spacing:1.2px!important;}
    .lbw52{width:52px!important;} .lbw70{width:70px!important;} .lbw58{width:58px!important;} .lbw64{width:64px!important;}
    .px{padding-left:18px!important;padding-right:18px!important;}
    .tilepad{padding-left:6px!important;padding-right:6px!important;}
    .pricepad{padding-left:10px!important;padding-right:10px!important;}
    .h1{font-size:33px!important;line-height:36px!important;}
    .headline{font-size:25px!important;line-height:30px!important;}
    .pricebig{font-size:19px!important;line-height:24px!important;letter-spacing:-0.3px!important;}
    .h2{font-size:24px!important;line-height:28px!important;}
    .stat{font-size:28px!important;line-height:32px!important;}
    .lbnum{font-size:20px!important;}
    .lbsmall{font-size:13px!important;}
    .lbname{font-size:15px!important;}
    .quote{font-size:22px!important;line-height:29px!important;}
    .stackcell{display:block!important;width:100%!important;max-width:none!important;}
    .stackpad{padding-right:0!important;}
    .lbaddr{display:none!important;}
    .lbcell{padding-left:4px!important;padding-right:4px!important;}
    .lbpad{padding-left:18px!important;padding-right:18px!important;}
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.page};" bgcolor="${C.page}">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${esc(previewText(X))}${'&#847; &zwnj; &nbsp; '.repeat(30)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background:${C.page};">
<tr><td align="center" style="padding:20px 10px;" class="outer">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto;background:${C.white};border-radius:18px;overflow:hidden;" bgcolor="${C.white}">
${body}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>
`;
}

/* ── plain text ── */
function plainText(X) {
  const t = X.F.totals;
  const w = X.F.week;
  const line = '—'.repeat(40);
  const out = [];
  const notes = X.flags.filter((f) => NOTIFY.has(f.code));
  if (notes.length) out.push('INTERNAL NOTE (remove before forwarding)', ...notes.map((f) => `• ${f.message}`), '', line);
  out.push('THE POWER OF PREMARKET', 'THE WEEKLY HPH LEADERBOARD', `Edition ${editionNumber(X.dateKey)} · ${longDate(X.dateKey)}`, '',
    'Since Premarket launched with HPH, here are the results.', 'HUGE RESULTS, GUYS!', '',
    `Since launch: ${int(t.priceOpinions)} price opinions · ${int(t.views)} buyer views · ${int(t.agentsWithCampaigns)} agents on Premarket · ${int(t.campaigns)} campaigns`);
  const hb = hphBuyersFacts(t);
  if (hb) out.push(`${hb.label.toUpperCase()} SINCE LAUNCH: ${hb.value}. ${hb.text}`);
  out.push(`In the last 7 days: ${plural(w.newCampaigns, 'new campaign', 'new campaigns')} · ${plural(w.views, 'buyer view', 'buyer views')} · ${plural(w.priceOpinions, 'price opinion', 'price opinions')}${w.newSeriousBuyers > 0 ? ` · ${plural(w.newSeriousBuyers, 'new serious buyer', 'new serious buyers')}` : ''}`, '', line,
    'THE LEADERBOARD · SINCE LAUNCH', '');
  for (const g of X.F.leaderboard.slice(0, 6)) out.push(`${g.rank}. ${g.agent}${g.newThisWeek ? ' (NEW)' : ''} — ${plural(g.priceOpinions, 'price opinion', 'price opinions')} · ${int(g.views)} views · ${pct(g.conversionPct)} conversion (${g.campaigns.join(', ')})`);
  out.push('', `Ranked by anonymous price opinions ${X.periodLabel}, then by conversion (price opinions ÷ views). Registrations without a price, test campaigns and internal test submissions are not counted.`, '', line,
    'A BIG SHOUTOUT TO EVERYONE GETTING STARTED!', '',
    'To every agent who’s taken the leap and launched their first Premarket campaign — thank you! It’s fantastic to see more of the HPH team getting involved and putting their buyer databases to work.');
  if (t.newAgentsThisWeek > 0) out.push(t.newAgentsThisWeek === 1 ? 'One more agent launched their first Premarket campaign this week. Welcome aboard!' : `${int(t.newAgentsThisWeek)} more agents launched their first Premarket campaign this week. Welcome aboard!`);
  out.push('We’re only just getting started, and we can’t wait to see what the coming weeks bring!', '',
    'Haven’t launched your first campaign yet? Contact your HPH BSO and they’ll set it up for you. Then email AND SMS it to your database.', '', line);
  X.F.featured.forEach((f, i) => {
    const s3 = thirdStat(f);
    const cb = caseBuyersFacts(f);
    out.push(`CASE STUDY ${i + 1}: ${f.shortAddress} (${f.agent})`, '', X.headings[i], copyFor(f), '',
      `• ${int(f.views)} property views`, `• ${int(f.priceOpinions)} anonymous price opinions`, `• ${s3.value} ${s3.label.toLowerCase()}`);
    if (cb) out.push(`• ${cb.value} ${cb.label.toLowerCase()}: ${cb.text}`);
    const speed = speedLine(f).replace(/<[^>]+>/g, '');
    if (speed) out.push('', speed);
    if (f.medianOpinion) {
      const p = priceFacts(f);
      out.push('', 'PRICE INSIGHT', ...(p.listed ? [`Listed price: ${money(p.listed)}`] : []), `Median Buyer Opinion: ${money(f.medianOpinion)}`,
        ...(p.listed ? [`${p.diffBig}: ${p.diffLine}`] : []), `${p.basis}.`, ...(p.range ? [p.range] : []), ...(p.limitNote ? [p.limitNote] : []), p.note);
    }
    out.push('', line);
  });
  const tg = together(X.F);
  out.push('THE PLAYBOOK: EMAIL + SMS. EVERY CAMPAIGN.', '', ...PLAYBOOK, '',
    ...(tg ? [togetherLine(tg), ''] : []),
    `"${TAKEAWAY}"`, '', line);
  if (X.pricing) out.push(`ONGOING CAMPAIGN PRICE: ${X.pricing.amount} total per campaign (${X.pricing.payer.toLowerCase()})`, pricingCopy(X.pricing.amount), '', line);
  out.push('Ready to put your database to work?', CLOSING_COPY, '', 'HARCOURTS PROPERTY HUB × PREMARKET', '', line,
    `Results from Premarket’s live campaign records at ${X.snapshotLabel}. ${selectionNote(X)} ${SERIOUS_NOTE} Price opinions are anonymous buyer feedback, shown in aggregate only; they are not a valuation or appraisal. No buyer’s identity is shared in this email. Internal update for Harcourts Property Hub team members. Please don’t forward outside HPH.`);
  return out.join('\n') + '\n';
}

/**
 * Builds the email from computed figures. `dateKey` is the Brisbane delivery date ('YYYY-MM-DD').
 * Returns { subject, html, text, previewText, flags }.
 */
export function buildHphWeeklyEmail(figures, { dateKey, test = false } = {}) {
  if (!dateKey) throw new Error('dateKey is required');
  const X = context(figures, { dateKey, test });
  const subject = `${test ? '[TEST] ' : ''}${SUBJECT_PREFIX}${longDate(dateKey)}`;
  return { subject, html: htmlDocument(X, subject), text: plainText(X), previewText: previewText(X), flags: X.flags };
}
