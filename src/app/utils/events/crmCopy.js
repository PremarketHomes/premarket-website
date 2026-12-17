/**
 * Copy-ready wording an agent pastes into their OWN CRM (SMS and email) to share a Your Day campaign with their buyer
 * database. Premarket never sends anything to the agent's database: the agent sends it, under their own marketing
 * consent obligations. Pure and safe for client and server (used by the workspace and the campaign-ready email).
 *
 * Each channel uses its own link (…e for email, …s for SMS) so the campaign report can show which channel buyers came
 * from. The wording never states or implies a price, a price guide or an auction reserve.
 */

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** Short street address for an SMS ("12 Banksia Avenue, Paddington"). */
export function shortAddress(address) {
  const a = clean(address);
  if (!a) return 'a property I’m preparing for sale';
  const parts = a.split(',').map((p) => p.trim()).filter(Boolean);
  return parts.slice(0, 2).join(', ').replace(/\s+(QLD|NSW|VIC|SA|WA|TAS|NT|ACT)\s+\d{4}$/i, '');
}

/**
 * { sms, emailSubject, emailBody } for one campaign. `links` = { email, sms } (absolute URLs). `agentName` is the
 * agent's own name as they sign their messages.
 */
export function crmMessages({ address, links = {}, agentName = '' } = {}) {
  const where = shortAddress(address);
  const name = clean(agentName);
  const sign = name ? `\n\n${name}` : '';
  const smsLink = links.sms || links.email || '';
  const emailLink = links.email || links.sms || '';
  const sms = clean(`Hi, it's ${name || 'your Harcourts agent'}. Before ${where} goes to auction, I'd value your anonymous opinion on its price: ${smsLink} It takes 30 seconds. Reply STOP to opt out.`);
  const emailSubject = `Your opinion on ${where} before auction day`;
  const emailBody = [
    'Hi,',
    '',
    `I'm preparing ${where} for sale and I'd really value your opinion before auction day.`,
    '',
    `Have a look at the property and tell me what you think it's worth. Your price opinion is anonymous: it's never shown with your name. If you'd like to be kept up to date, you can separately register your interest.`,
    '',
    emailLink,
    '',
    'It only takes a moment and it genuinely helps.',
  ].join('\n') + sign;
  return { sms, emailSubject, emailBody };
}

/** Practical tips shown next to the copy (and in the campaign-ready email). */
export const CRM_TIPS = Object.freeze([
  'Send both an SMS and an email: buyers respond to different channels, and the report shows which one worked.',
  'Use your own CRM and send only to contacts who have agreed to hear from you (keep the opt-out wording).',
  'Send early in the campaign, then a short reminder a few days later.',
  'Share the QR code at open homes so walk-in buyers can give their opinion on the spot.',
]);
