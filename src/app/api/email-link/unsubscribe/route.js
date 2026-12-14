// /api/email-link/unsubscribe?t=<signed token>
// Public: "Unsubscribe from Premarket updates" in the agent re-engagement email (services/agentReengagement.js), in
// the footer and in the List-Unsubscribe header. A MARKETING-ONLY opt-out: it sets users.marketingUnsubscribed and
// never the account-wide `unsubscribed` flag, so emails about the agent's own campaigns (buyer registrations, campaign
// links) continue.
//   GET   shows a confirmation page with a button (mail scanners open links; opening one changes nothing)
//   POST  records the opt-out: the page's button, or a mail app's one-click unsubscribe (RFC 8058)
// The token names the account and is signed; a missing or altered token changes nothing and says how else to opt out.
// Test copies and previews carry t=test, which changes nothing.
import { readMarketingUnsubscribeToken, recordMarketingUnsubscribe, REPLY_TO } from '../../services/agentReengagement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

const HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' };

function page(title, body, status = 200) {
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Premarket</title></head>
<body style="margin:0; background:#f1f5f9; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color:#0f172a;">
<main style="max-width:480px; margin:48px auto; padding:0 16px;">
<div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:18px; padding:32px 28px;">
<p style="margin:0 0 12px; font-size:12px; font-weight:700; letter-spacing:2px; text-transform:uppercase; color:#ea580c;">Premarket</p>
<h1 style="margin:0 0 14px; font-size:22px; line-height:1.3;">${title}</h1>
${body}
</div>
<p style="margin:18px 0 0; text-align:center; font-size:12px; color:#64748b;">Premarket Group Pty Ltd · <a href="https://premarket.homes/privacy" style="color:#64748b;">Privacy</a></p>
</main></body></html>`, { status, headers: HEADERS });
}
const p = (t) => `<p style="margin:0 0 14px; font-size:15px; line-height:1.6; color:#334155;">${t}</p>`;
const KEEPS = p('You will still receive emails about your own Premarket campaigns, such as new buyer registrations.');

const testPage = () => page('This is a test copy', p('Unsubscribe links in test copies change nothing. In the email an agent receives, this link unsubscribes them from Premarket updates.'));
const badLink = () => page('This link has expired or is incomplete', p(`To unsubscribe from Premarket updates, reply to the email with “Unsubscribe”, or email <a href="mailto:${REPLY_TO}?subject=Unsubscribe" style="color:#ea580c;">${REPLY_TO}</a>. We’ll action it within 5 business days.`), 400);

export async function GET(request) {
  const t = new URL(request.url).searchParams.get('t');
  if (t === 'test') return testPage();
  if (!readMarketingUnsubscribeToken(t)) return badLink();
  return page('Unsubscribe from Premarket updates?', `${p('You’ll stop receiving Premarket updates and offers like this one.')}${KEEPS}
<form method="post" style="margin:20px 0 0;"><button type="submit" style="width:100%; padding:14px 16px; border:0; border-radius:12px; background:#ea580c; color:#ffffff; font-size:16px; font-weight:700; cursor:pointer;">Unsubscribe</button></form>`);
}

export async function POST(request) {
  const t = new URL(request.url).searchParams.get('t');
  if (t === 'test') return testPage();
  const uid = readMarketingUnsubscribeToken(t);
  if (!uid) return badLink();
  try {
    await recordMarketingUnsubscribe(uid);
  } catch (err) {
    console.error('marketing unsubscribe failed:', err?.message);
    return page('Something went wrong', p(`Please try again, or email <a href="mailto:${REPLY_TO}?subject=Unsubscribe" style="color:#ea580c;">${REPLY_TO}</a> and we’ll unsubscribe you.`), 500);
  }
  return page('You’re unsubscribed', `${p('You won’t receive Premarket updates and offers like this one again.')}${KEEPS}`);
}
