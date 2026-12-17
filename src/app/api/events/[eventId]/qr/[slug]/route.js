import { NextResponse } from 'next/server';
import { eventHandler } from '../../../../services/events/eventRoute';
import { publicOrigin } from '../../../../services/events/eventOrigin';
import { parsePropSlug, propLinkUrl } from '../../../../../utils/shortLinks';
import { qrPng } from '../../../../services/qrPng';

export const dynamic = 'force-dynamic';

/**
 * GET /api/events/{id}/qr/prop{number}[e|s] — the QR code (PNG) for a campaign's prop link, for the campaign-ready email.
 * Encodes only a prop link on this site (never arbitrary text) and reads nothing: an unknown number just encodes a link
 * that resolves to "not found". Drawn by Premarket itself (no third-party QR service).
 */
export const GET = eventHandler(async ({ params }) => {
  const parsed = parsePropSlug(String(params.slug || '').replace(/\.png$/i, ''));
  if (!parsed) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const png = qrPng(propLinkUrl(parsed.number, publicOrigin(), parsed.channel || undefined), { scale: 8 });
  return new NextResponse(png, {
    status: 200,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Robots-Tag': 'noindex', 'Content-Length': String(png.length) },
  });
}, { auth: 'none' });
