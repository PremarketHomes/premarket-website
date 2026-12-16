/**
 * The Your Day sharing QR card: one self-contained SVG (on screen, downloaded, printed on a window card or an A-frame),
 * built from the central event brand (yourdayBranding.js) and Premarket's own QR encoder (utils/qrCode.js), so the
 * campaign link never goes to a third-party image service. Pure: no React, no browser APIs.
 *
 * Layout (600 × 840, 5:7): navy band with the "Harcourts | YOUR DAY 2027" text wordmark, the QR code (navy on white,
 * error correction Q), the caption and address, the link as text, then "Powered by Premarket" and, until Harcourts
 * approves the branding, the concept notice.
 */
import { encodeQr, qrSvgPath } from '../qrCode';
import { YOURDAY_BRANDING, showConceptNotice } from './yourdayBranding';

export const QR_CARD = Object.freeze({ width: 600, height: 840, qrSize: 380, qrTop: 196 });

const xml = (v) => String(v ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** Shortens long text for one line of the card (the SVG can't wrap). */
const fit = (s, max) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/**
 * The branded QR card as an SVG string. `url` is the campaign's buyer link (the prop link); `address` is the line shown
 * under the caption (the agent's own campaign, as on its report). Throws only for an empty url.
 */
export function buildEventQrSvg({ url, address = '', brand = YOURDAY_BRANDING }) {
  const link = String(url || '').trim();
  if (!link) throw new Error('A link is needed for the QR code');
  const { width: W, height: H, qrSize, qrTop } = QR_CARD;
  const c = brand.colors;
  const qr = encodeQr(link, { ecc: brand.qr.ecc });
  const border = 2;
  const n = qr.size + border * 2;
  const scale = qrSize / n;
  const qrLeft = (W - qrSize) / 2;
  const shownLink = fit(link.replace(/^https?:\/\//, ''), 52);
  const notice = showConceptNotice(brand) ? fit(brand.buyerConceptNotice, 96) : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${xml(`${brand.event.name} QR code: ${shownLink}`)}" data-qr-value="${xml(link)}">
  <rect width="${W}" height="${H}" rx="28" fill="${c.white}"/>
  <path d="M28 0h${W - 56}a28 28 0 0 1 28 28v120H0V28A28 28 0 0 1 28 0z" fill="${c.navy}"/>
  <rect x="0" y="148" width="${W}" height="4" fill="${c.blue}"/>
  <g font-family="${FONT}" fill="${c.white}">
    <text x="${W / 2 - 14}" y="92" font-size="40" font-weight="600" letter-spacing="-1.4" text-anchor="end">${xml(brand.partner.wordmark)}</text>
    <rect x="${W / 2}" y="56" width="2" height="44" fill="${c.white}" opacity="0.35"/>
    <text x="${W / 2 + 16}" y="86" font-size="18" font-weight="500" letter-spacing="3">${xml(brand.event.shortName.toUpperCase())} <tspan fill="${c.blue}">${xml(brand.event.edition)}</tspan></text>
  </g>
  <rect x="${qrLeft - 14}" y="${qrTop - 14}" width="${qrSize + 28}" height="${qrSize + 28}" rx="18" fill="${c.white}" stroke="${c.mistBorder}" stroke-width="2"/>
  <g transform="translate(${qrLeft} ${qrTop}) scale(${scale})" shape-rendering="crispEdges">
    <rect width="${n}" height="${n}" fill="${brand.qr.background}"/>
    <path d="${qrSvgPath(qr, border)}" fill="${brand.qr.color}"/>
  </g>
  <g font-family="${FONT}" text-anchor="middle">
    <text x="${W / 2}" y="${qrTop + qrSize + 64}" font-size="26" font-weight="700" fill="${c.navy}" letter-spacing="-0.4">${xml(brand.qr.caption)}</text>
    ${address ? `<text x="${W / 2}" y="${qrTop + qrSize + 100}" font-size="19" fill="${c.ink}">${xml(fit(address, 48))}</text>` : ''}
    <text x="${W / 2}" y="${qrTop + qrSize + 134}" font-size="15" fill="${c.blueInk}">${xml(shownLink)}</text>
    <text x="${W / 2}" y="${H - 52}" font-size="13" fill="#64748b" letter-spacing="1.2">POWERED BY <tspan font-weight="700" fill="#334155" letter-spacing="0">${xml(brand.poweredBy.name)}</tspan></text>
    ${notice ? `<text x="${W / 2}" y="${H - 28}" font-size="11" fill="#94a3b8">${xml(notice)}</text>` : ''}
  </g>
</svg>`;
}

/** A safe file name for the download: "your-day-qr-12-smith-street.svg". */
export function qrFileName(address = '') {
  const slug = String(address || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `your-day-qr${slug ? `-${slug}` : ''}.svg`;
}
