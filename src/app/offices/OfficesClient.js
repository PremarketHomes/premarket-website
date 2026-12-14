'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import PublicSiteNav from '../components/public-site/PublicSiteNav';
import PublicSiteFooter from '../components/public-site/PublicSiteFooter';
import { playfairDisplay } from '../components/property-page/fonts';
import { Eyebrow, fadeUp } from '../components/marketing/MarketingShell';
import { ButtonPrimary } from '../components/marketing/Loading';

const playfair = { fontFamily: 'var(--font-playfair, serif)', fontWeight: 600 };

const INPUT_CLASS =
  'w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-base text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#e48900] focus:ring-2 focus:ring-orange-500/20 transition-all';

const LABEL_CLASS = 'block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2';

const BENEFITS = [
  {
    title: 'Evidence-backed price conversations',
    body: 'Agents take anonymous buyer opinions into the vendor meeting, instead of defending a number on their own.',
  },
  {
    title: 'Fewer stale overpriced listings',
    body: 'A campaign that has not sold can go back to the agent’s own buyers before the listing sits.',
  },
  {
    title: 'A professional vendor report',
    body: 'The report separates anonymous prices from the people who registered interest, so the agent can share the market picture.',
  },
  {
    title: 'Team usage reporting',
    body: 'Office leaders can see which agents are running campaigns, without reading a buyer’s price next to their name.',
  },
  {
    title: 'Onboarding help',
    body: 'We brief the office, help agents send the first campaign, and stay available while the habit forms.',
  },
];

const ROLLOUT = [
  { n: '01', title: '20-minute briefing', body: 'A short session for the principal and whoever else should hear it. No slide deck required.' },
  { n: '02', title: 'Agent onboarding', body: 'Agents create their account, add a property, and send it to buyers they already have.' },
  { n: '03', title: 'Weekly results updates', body: 'A regular look at campaigns run and opinions in, so the office can see what is working.' },
];

const INBOX = 'knockknock@premarket.homes';

export default function OfficesClient() {
  const [name, setName] = useState('');
  const [office, setOffice] = useState('');
  const [role, setRole] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [agents, setAgents] = useState('');
  const [company, setCompany] = useState('');
  const [status, setStatus] = useState({ state: 'idle', error: null });

  const message = [
    'Office briefing request',
    '',
    `Office: ${office}`,
    `Role: ${role}`,
    `Phone: ${phone}`,
    `Number of agents: ${agents}`,
    '',
    'Please book a 20-minute office briefing.',
  ].join('\n');

  const mailto = `mailto:${INBOX}?subject=${encodeURIComponent(`Office briefing — ${office || 'Premarket'}`)}&body=${encodeURIComponent(message)}`;

  async function onSubmit(e) {
    e.preventDefault();
    setStatus({ state: 'sending', error: null });
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: 'sales',
          name,
          email,
          message,
          company,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not send message');
      }
      setStatus({ state: 'sent', error: null });
      setName('');
      setOffice('');
      setRole('');
      setEmail('');
      setPhone('');
      setAgents('');
    } catch (err) {
      setStatus({ state: 'error', error: err.message });
    }
  }

  return (
    <div className={`bg-white text-slate-900 ${playfairDisplay.variable}`}>
      <PublicSiteNav />

      <section className="relative overflow-hidden bg-white pt-28 sm:pt-36 pb-16 sm:pb-20">
        <div className="absolute inset-x-0 top-0 h-[520px] bg-gradient-to-b from-orange-50/70 via-white to-white pointer-events-none" />
        <div className="relative max-w-3xl mx-auto px-5 sm:px-8 text-center">
          <Eyebrow>For principals</Eyebrow>
          <motion.h1
            variants={fadeUp}
            initial="hidden"
            animate="visible"
            custom={0.05}
            className="mt-6 text-4xl sm:text-6xl tracking-tight text-slate-900 leading-[1.05]"
            style={playfair}
          >
            Give every agent in your office real buyer feedback on price.
          </motion.h1>
          <motion.p
            variants={fadeUp}
            initial="hidden"
            animate="visible"
            custom={0.15}
            className="mt-6 text-lg sm:text-xl text-slate-600 leading-relaxed"
          >
            Premarket is how an agent sends one property — on or off market — to the buyers already
            in their database, and comes back with anonymous price opinions.
          </motion.p>
        </div>
      </section>

      <section className="bg-[#F8F5F0] border-y border-slate-200/80">
        <div className="max-w-3xl mx-auto px-5 sm:px-8 py-16 sm:py-24">
          <Eyebrow>Proven inside Harcourts</Eyebrow>
          <h2 className="text-3xl sm:text-4xl text-slate-900 leading-tight" style={playfair}>
            Launched at Harcourts Property Hub, Gold Coast, November 2026.
          </h2>
          <p className="mt-6 text-lg text-slate-600 leading-relaxed">
            34 campaigns and 169 anonymous buyer price opinions in the first weeks. Agents are
            already running second campaigns.
          </p>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-24">
        <h2 className="text-3xl sm:text-4xl text-slate-900 leading-tight max-w-xl" style={playfair}>
          What the office gets
        </h2>
        <ul className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-5">
          {BENEFITS.map((item) => (
            <li key={item.title} className="rounded-2xl border border-slate-200 p-6 sm:p-8">
              <h3 className="text-lg text-slate-900 mb-2" style={playfair}>{item.title}</h3>
              <p className="text-slate-600 leading-relaxed">{item.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-slate-50 border-y border-slate-200/70">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-24">
          <h2 className="text-3xl sm:text-4xl text-slate-900 leading-tight" style={playfair}>
            How a rollout works
          </h2>
          <ol className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-5">
            {ROLLOUT.map((step) => (
              <li key={step.n} className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8">
                <p className="text-xs font-semibold tracking-[0.18em] text-[#c64500] mb-4">{step.n}</p>
                <h3 className="text-lg text-slate-900 mb-2" style={playfair}>{step.title}</h3>
                <p className="text-slate-600 leading-relaxed">{step.body}</p>
              </li>
            ))}
          </ol>
          <p className="mt-10 text-lg text-slate-800 leading-relaxed max-w-3xl">
            $199 per campaign, billed to the office or agent. Ask us about office rollouts.
          </p>
        </div>
      </section>

      <section id="briefing" className="max-w-3xl mx-auto px-5 sm:px-8 py-16 sm:py-24">
        <h2 className="text-3xl sm:text-4xl text-slate-900 leading-tight" style={playfair}>
          Book an office briefing
        </h2>
        <p className="mt-4 text-slate-600 leading-relaxed">
          Tell us who to call. This uses the same inbox as the contact form.
        </p>

        <form onSubmit={onSubmit} className="mt-8 space-y-5">
          <input
            type="text"
            name="company"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="hidden"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label htmlFor="briefing-name" className={LABEL_CLASS}>Name</label>
              <input id="briefing-name" required value={name} onChange={(e) => setName(e.target.value)} className={INPUT_CLASS} autoComplete="name" />
            </div>
            <div>
              <label htmlFor="briefing-office" className={LABEL_CLASS}>Office</label>
              <input id="briefing-office" required value={office} onChange={(e) => setOffice(e.target.value)} className={INPUT_CLASS} autoComplete="organization" />
            </div>
            <div>
              <label htmlFor="briefing-role" className={LABEL_CLASS}>Role</label>
              <input id="briefing-role" required value={role} onChange={(e) => setRole(e.target.value)} className={INPUT_CLASS} placeholder="Principal" />
            </div>
            <div>
              <label htmlFor="briefing-email" className={LABEL_CLASS}>Email</label>
              <input id="briefing-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT_CLASS} autoComplete="email" />
            </div>
            <div>
              <label htmlFor="briefing-phone" className={LABEL_CLASS}>Phone</label>
              <input id="briefing-phone" type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} className={INPUT_CLASS} autoComplete="tel" />
            </div>
            <div>
              <label htmlFor="briefing-agents" className={LABEL_CLASS}>Number of agents</label>
              <input
                id="briefing-agents"
                type="number"
                required
                min="1"
                step="1"
                inputMode="numeric"
                value={agents}
                onChange={(e) => setAgents(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-2">
            <ButtonPrimary
              type="submit"
              isLoading={status.state === 'sending'}
              loadingLabel="Sending"
              disabled={status.state === 'sent'}
              trailingIcon={status.state !== 'sent'}
            >
              {status.state === 'sent' ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Sent
                </>
              ) : (
                'Book an office briefing'
              )}
            </ButtonPrimary>
            <a href={mailto} className="text-sm font-semibold text-[#c64500] hover:underline">
              Or email {INBOX}
            </a>
          </div>

          <AnimatePresence>
            {status.state === 'sent' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="flex items-start gap-3 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800"
              >
                <CheckCircle2 className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Briefing request received</p>
                  <p className="text-sm text-emerald-700/80 mt-0.5">
                    We will reply to arrange a time.
                  </p>
                </div>
              </motion.div>
            )}
            {status.state === 'error' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="flex items-start gap-3 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800"
              >
                <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">{status.error}</p>
                  <p className="text-sm text-rose-700/80 mt-0.5">
                    Email us directly at{' '}
                    <a href={mailto} className="underline font-semibold">{INBOX}</a>.
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </form>
      </section>

      <PublicSiteFooter />
    </div>
  );
}
