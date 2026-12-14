import { describe, it, expect, vi, beforeEach } from 'vitest';

const sent = [];
vi.mock('resend', () => ({
  Resend: class {
    get emails() { return { send: vi.fn(async (payload, opts) => { sent.push([payload, opts]); return { data: { id: 'msg-1' }, error: null }; }) }; }
  },
}));

describe('sendEmail: optional reply-to and headers', () => {
  beforeEach(() => { sent.length = 0; vi.resetModules(); });

  it('sends existing emails exactly as before (no replyTo or headers keys)', async () => {
    const { sendEmail } = await import('../../src/app/api/services/resendService');
    await sendEmail({ to: 'agent@example.com', subject: 'S', html: '<p>hi</p>' });
    expect(Object.keys(sent[0][0]).sort()).toEqual(['attachments', 'from', 'html', 'subject', 'text', 'to']);
  });

  it('adds replyTo and headers only when given', async () => {
    const { sendEmail } = await import('../../src/app/api/services/resendService');
    await sendEmail({ to: 'agent@example.com', subject: 'S', html: '<p>hi</p>', replyTo: 'team@example.com', headers: { 'List-Unsubscribe': '<mailto:team@example.com>' }, idempotencyKey: 'k1' });
    expect(sent[0][0]).toMatchObject({ replyTo: 'team@example.com', headers: { 'List-Unsubscribe': '<mailto:team@example.com>' } });
    expect(sent[0][1]).toEqual({ idempotencyKey: 'k1' });
  });
});
