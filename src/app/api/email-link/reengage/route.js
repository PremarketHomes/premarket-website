// GET /api/email-link/reengage?t=<signed token>
// Public: the "Launch your next Premarket campaign" button in the agent re-engagement email (services/agentReengagement.js).
// Records that the agent pressed it (a count and times, nothing else: no IP, no device), skipping link scanners, then
// ALWAYS goes to the create-campaign page, where a signed-out agent is sent to sign in and brought back.
// A missing, altered or unknown token still goes to the same page and records nothing.
import { readLinkToken, recordClick, SITE, CREATE_CAMPAIGN_PATH } from '../../services/agentReengagement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

const go = () => new Response(null, { status: 302, headers: { Location: `${SITE}${CREATE_CAMPAIGN_PATH}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });

export async function GET(request) {
  try {
    const id = readLinkToken(new URL(request.url).searchParams.get('t'));
    if (id) await recordClick(id, { userAgent: request.headers.get('user-agent') || '' });
  } catch (err) {
    console.error('re-engagement link: could not record the click:', err?.message);
  }
  return go();
}

// Link checkers often send HEAD first: answer it without recording anything.
export async function HEAD() { return go(); }
