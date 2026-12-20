import { describe, expect, it } from 'vitest';
import { createAccountMailer, createStdoutMailer, maskAddress } from '../server/accountMail.mjs';

const RESEND_URL = 'http://outbound-forwarder:8080/resend/emails';
const okResponse = { ok: true, status: 200 };
const failedResponse = (status) => ({ ok: false, status });
const mailerWith = (response) => {
  const calls = [];
  const post = async (url, init) => {
    calls.push({ url, init });
    return response;
  };
  const mailer = createAccountMailer({ apiKey: 're_test_key', from: 'Dit Dah <noreply@example.test>', emailsUrl: RESEND_URL, post });
  return { mailer, calls };
};
const sentBody = (calls) => JSON.parse(calls[0].init.body);

const LINK = 'https://dit.example.test/?reset=abc';

describe('maskAddress', () => {
  it('keeps the first character of the local part and the domain', () => {
    expect(maskAddress('nina@example.com')).toBe('n***@example.com');
  });
});

describe('createAccountMailer sendPasswordReset', () => {
  it('posts the reset mail to the configured emails URL with the bearer key', async () => {
    const { mailer, calls } = mailerWith(okResponse);
    await mailer.sendPasswordReset({ to: 'op@example.com', callsign: 'W1AW', link: LINK, confirmsAddress: false });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(RESEND_URL);
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers).toEqual({ Authorization: 'Bearer re_test_key', 'Content-Type': 'application/json' });
  });

  it('sends the sender, recipient, subject and a body that carries the link, its single use and its one-hour life', async () => {
    const { mailer, calls } = mailerWith(okResponse);
    await mailer.sendPasswordReset({ to: 'op@example.com', callsign: 'W1AW', link: LINK, confirmsAddress: false });
    expect(sentBody(calls)).toMatchObject({
      from: 'Dit Dah <noreply@example.test>',
      to: ['op@example.com'],
      subject: 'Reset your Dit-Dahsteroids password',
    });
    expect(sentBody(calls).text).toContain(LINK);
    expect(sentBody(calls).text).toContain('once');
    expect(sentBody(calls).text).toContain('one hour');
  });

  it('names the callsign in the body', async () => {
    const { mailer, calls } = mailerWith(okResponse);
    await mailer.sendPasswordReset({ to: 'op@example.com', callsign: 'W1AW', link: LINK, confirmsAddress: false });
    expect(sentBody(calls).text).toContain('W1AW');
  });

  it('adds the address-confirmation sentence when confirmsAddress is true', async () => {
    const { mailer, calls } = mailerWith(okResponse);
    await mailer.sendPasswordReset({ to: 'op@example.com', callsign: 'W1AW', link: LINK, confirmsAddress: true });
    expect(sentBody(calls).text).toContain('Setting a password also confirms this email.');
  });

  it('omits the address-confirmation sentence when confirmsAddress is false', async () => {
    const { mailer, calls } = mailerWith(okResponse);
    await mailer.sendPasswordReset({ to: 'op@example.com', callsign: 'W1AW', link: LINK, confirmsAddress: false });
    expect(sentBody(calls).text).not.toContain('Setting a password also confirms this email.');
  });

  it('throws with the status in the message when Resend answers non-2xx', async () => {
    const { mailer } = mailerWith(failedResponse(422));
    await expect(mailer.sendPasswordReset({ to: 'op@example.com', callsign: 'W1AW', link: LINK, confirmsAddress: false }))
      .rejects.toThrow('HTTP 422');
  });
});

describe('createAccountMailer sendConfirmation', () => {
  const CONFIRM_LINK = 'https://dit.example.test/?confirm=abc';

  it('uses the confirmation subject naming the callsign', async () => {
    const { mailer, calls } = mailerWith(okResponse);
    await mailer.sendConfirmation({ to: 'op@example.com', callsign: 'W1AW', link: CONFIRM_LINK });
    expect(sentBody(calls)).toMatchObject({ to: ['op@example.com'], subject: 'Confirm the email for callsign W1AW' });
  });

  it('carries the link, the 24-hour life and the ignore sentence', async () => {
    const { mailer, calls } = mailerWith(okResponse);
    await mailer.sendConfirmation({ to: 'op@example.com', callsign: 'W1AW', link: CONFIRM_LINK });
    const text = sentBody(calls).text;
    expect(text).toContain(CONFIRM_LINK);
    expect(text).toContain('W1AW');
    expect(text).toContain('24 hours');
    expect(text).toContain('If you did not register W1AW, ignore this email.');
  });

  it('throws with the status in the message when Resend answers non-2xx', async () => {
    const { mailer } = mailerWith(failedResponse(500));
    await expect(mailer.sendConfirmation({ to: 'op@example.com', callsign: 'W1AW', link: CONFIRM_LINK })).rejects.toThrow('HTTP 500');
  });
});

describe('createAccountMailer sendEmailChangeNotice', () => {
  it('tells the old address the masked new address, names the callsign, and never shows the unmasked address', async () => {
    const { mailer, calls } = mailerWith(okResponse);
    await mailer.sendEmailChangeNotice({ to: 'nina@example.com', callsign: 'W1AW', newAddress: 'nova@example.org' });
    const body = sentBody(calls);
    expect(body.to).toEqual(['nina@example.com']);
    expect(body.text).toContain('W1AW');
    expect(body.text).toContain('n***@example.org');
    expect(body.text).toContain('If this was not you, change your password.');
    expect(body.text).not.toContain('nova@example.org');
    expect(body.text).not.toContain('nina@example.com');
  });
});

describe('createStdoutMailer', () => {
  it('writes the reset link to the log instead of sending it', async () => {
    const lines = [];
    const mailer = createStdoutMailer((line) => lines.push(line));
    await mailer.sendPasswordReset({ to: 'op@example.com', callsign: 'W1AW', link: LINK, confirmsAddress: false });
    expect(lines.join('\n')).toContain(LINK);
    expect(lines.join('\n')).toContain('op@example.com');
  });

  it('writes the confirmation link to the log', async () => {
    const lines = [];
    const mailer = createStdoutMailer((line) => lines.push(line));
    await mailer.sendConfirmation({ to: 'op@example.com', callsign: 'W1AW', link: 'https://dit.example.test/?confirm=abc' });
    expect(lines.join('\n')).toContain('https://dit.example.test/?confirm=abc');
  });

  it('writes the change notice to the log with the unmasked new address hidden', async () => {
    const lines = [];
    const mailer = createStdoutMailer((line) => lines.push(line));
    await mailer.sendEmailChangeNotice({ to: 'nina@example.com', callsign: 'W1AW', newAddress: 'nova@example.org' });
    const output = lines.join('\n');
    expect(output).toContain('n***@example.org');
    expect(output).not.toContain('nova@example.org');
  });
});
