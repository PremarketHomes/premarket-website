# DRAFT — Premarket privacy policy

**Status: DRAFT. For legal review. Do not publish.**

This file is not the privacy policy on premarket.homes. The page at `/privacy` is unchanged. Nothing in this draft should be copied to that page, or to any other public page, until a lawyer has reviewed it.

Premarket Group Pty Ltd · premarket.homes · Contact: knockknock@premarket.homes

This draft describes how the product actually behaves in the code reviewed for this draft (December 2026). Where the code does not state a rule, the gap is marked **for legal review** rather than filled in.

---

## 1. Who this is about

Premarket is a tool for real estate agents. An agent adds a property (on or off market) and sends a private link to buyers in the agent’s own database. Buyers can give an anonymous price opinion, and they can separately register interest.

Buyers do not need a Premarket account to do either. Buyer sign-up and the public property directory have been retired. A buyer reaches a campaign only through its link.

## 2. Buyer data we collect

### Opening a campaign

When someone opens a campaign link, the product records a view count and a per-visit record (a random device id, user agent, and time). Those visit records are server-only. They are not written onto the price opinion.

### Anonymous price opinion

A price opinion is stored as its own record. It holds:

- the amount
- which campaign it belongs to
- a random id for that browser tab, so the same tab can update its own opinion
- the time it was created or updated

It does not hold a name, email, phone, Premarket account, or the persistent device id.

The buyer confirms the amount on the page. The page states that the opinion stays anonymous and that no signup is required. The opinion is not an offer to purchase.

### Registering interest

If a buyer chooses to register interest, that is a **different record**. It holds:

- name
- email
- phone
- the answers they give (for example timeframe and buyer type)
- the campaign
- a Premarket account id only when the email they type is the email of an account already signed in on that browser

It does not hold the price, the tab id, or the device id.

The agent is emailed about a new registration. That email has the buyer’s contact details and answers. It does not include the price.

### What we do not collect on a price opinion

A price opinion is not tied to a verified Premarket account. There is no buyer login step. Submitting an opinion does not create an account.

## 3. How price-opinion anonymity is protected

The opinion and the registration are separate records. A new registration does not get written onto the opinion, and a new opinion does not get the buyer’s name.

Reports are built on the server so that:

- price opinions are a list of amounts only, with no name, contact detail, or date that would match an amount to a person
- registrations are a list of people and what they said they want, without a price
- a “serious” versus “passive” median is only shown when both groups are large enough that one person’s price is not revealed by the median (at least three prices in each group)
- the price timeline is weekly medians of weeks that meet that same minimum, not a single dated price

The buyer page does not show other buyers’ amounts. It can show how many opinions exist, as a count only.

Analytics events sent from the buyer page are limited to the campaign id, title, address, listing price, and page path. The amount, the tab id, and buyer contact details are not included.

**Limits, stated so they can be reviewed:**

- With very few opinions, the one amount on the report can still be obvious to someone who also knows who registered.
- A price submitted and a registration a short time later can be guessed at by timing. The records are not linked, but the times are close.
- Older records from before this split can still hold a price next to an identity. Reports are built not to pair them. People with direct database access can still read the old records.
- Administrators, and anyone with database or hosting access, can read raw records.
- A small number of older analytics events may exist outside this repository (Google Tag Manager / GA4). That container is not in this repo.

## 4. What agents see, and what vendors see

**The listing agent** sees the campaign report: anonymous price amounts, and, separately, the name, email, phone and answers of buyers who registered interest. The agent does not see a named buyer’s price.

**Other people in the office** (team and leadership views) can see campaign activity with registrations reduced to “Registered buyer 1”, “Registered buyer 2”, and so on — no name or contact details — and the same anonymous amounts.

**Vendors do not have their own Premarket login** in the product reviewed here. A vendor sees what the agent chooses to share: the on-screen report, a PDF, or a conversation. The generated report includes anonymous prices and, in the registration section, the contact details of buyers who registered interest. Those contact details are not attached to a price. There is no separate “vendor copy” that automatically strips names.

**For legal review:** the public features page used to say buyer identities are masked in vendor-facing reports. That was not accurate for the PDF, which includes registrant names and contact details. The public sentence has been corrected. This draft should be checked before anyone promises a vendor a fully de-identified pack.

## 5. Buyer emails, consent, and unsubscribe

Premarket does not send the campaign to the agent’s database. The agent copies the link into their own email, SMS, or CRM. Consent for that message sits with the agent who holds the database. **For legal review:** Premarket should not describe those agent-sent emails as Premarket marketing mail, and the agent’s own Spam Act obligations are outside this draft.

What Premarket itself sends:

- **To the agent,** when a buyer registers interest: the buyer’s details, not the price. This is an operational email about the agent’s own campaign.
- **To the agent,** campaign follow-ups (for example 14- and 30-day check-ins) and, where used, marketing updates. Marketing updates have their own unsubscribe. Unsubscribing from those does not stop emails about the agent’s own campaigns. Agents can also use the unsubscribe link, or email knockknock@premarket.homes.
- **To a legacy buyer account** that still exists and opted in to new-property notifications: a newsletter. Buyer sign-up is retired, so new buyers do not create these accounts by using a campaign link. Anyone with a Premarket user record can unsubscribe at premarket.homes/unsubscribe, which sets that account to unsubscribed. The email wrapper also carries an unsubscribe link.

Registering interest is the buyer asking the agent to have their details for that property. It does not, by itself, opt the buyer into a Premarket mailing list. **For legal review:** confirm the wording on the registration form is explicit enough to be consent for the agent to contact them, and that Premarket’s role (storing the details and emailing them to the agent) is described accurately.

## 6. Retention

The code reviewed for this draft does not delete price opinions, registrations, or visit records after a set number of days. Campaign data stays until someone with the right access changes or removes it.

**For legal review:** set a retention period (or a rule for when a campaign is archived or a buyer asks for deletion) before this draft is published. Do not invent a period here.

A buyer, or an agent, can ask for access, correction, or deletion by emailing knockknock@premarket.homes. How those requests are actioned, and within what time, needs a legal answer. The published policy at `/privacy` already says people can request access, deletion, or correction. This draft does not change that page.

## 7. Contact

Privacy questions about this draft, or about a live campaign:

Premarket Group Pty Ltd  
knockknock@premarket.homes  
https://premarket.homes/contact

---

*End of draft. Not legal advice. Not for publication.*
