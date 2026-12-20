import { describe, expect, it } from 'vitest';
import { createPasswordResetMailer } from '../server/resendMail.mjs';

const RESEND_URL = 'http://outbound-forwarder:8080/resend/emails';
const okResponse = { ok: true, status: 200 };
const failedResponse = (status) => ({ ok: false, status });
const mailerWith = (response) => {
  const calls = [];
  const post = async (url, init) => {
    calls.push({ url, init });
    return response;
  };
  const sendPasswordResetMail = createPasswordResetMailer({ apiKey: 're_test_key', from: 'Dit Dah <noreply@example.test>', emailsUrl: RESEND_URL, post });
  return { sendPasswordResetMail, calls };
};

describe('createPasswordResetMailer', () => {
  it('posts the reset mail to the configured emails URL with the bearer key', async () => {
    const { sendPasswordResetMail, calls } = mailerWith(okResponse);
    await sendPasswordResetMail('op@example.com', 'https://dit.example.test/?reset=abc');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(RESEND_URL);
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers).toEqual({ Authorization: 'Bearer re_test_key', 'Content-Type': 'application/json' });
  });

  it('sends the sender, recipient, subject and a body that carries the link, its single use and its one-hour life', async () => {
    const { sendPasswordResetMail, calls } = mailerWith(okResponse);
    const link = 'https://dit.example.test/?reset=abc';
    await sendPasswordResetMail('op@example.com', link);
    const body = JSON.parse(calls[0].init.body);
    expect(body).toMatchObject({
      from: 'Dit Dah <noreply@example.test>',
      to: ['op@example.com'],
      subject: 'Reset your Dit-Dahsteroids password',
    });
    expect(body.text).toContain(link);
    expect(body.text).toContain('once');
    expect(body.text).toContain('one hour');
  });

  it('throws with the status in the message when Resend answers non-2xx', async () => {
    const { sendPasswordResetMail } = mailerWith(failedResponse(422));
    await expect(sendPasswordResetMail('op@example.com', 'https://dit.example.test/?reset=abc')).rejects.toThrow('HTTP 422');
  });
});
