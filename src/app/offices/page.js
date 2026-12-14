import OfficesClient from './OfficesClient';

export const metadata = {
  title: 'Office briefings for principals',
  description:
    'Give every agent in your office real buyer feedback on price. $199 per campaign, billed to the office or agent. Book a 20-minute briefing.',
  alternates: { canonical: 'https://premarket.homes/offices' },
  openGraph: {
    title: 'Office briefings for principals | Premarket',
    description:
      'Launched at Harcourts Property Hub, Gold Coast, November 2026. Book an office briefing.',
    url: 'https://premarket.homes/offices',
    type: 'website',
  },
};

export default function OfficesPage() {
  return <OfficesClient />;
}
