// Sends password-reset mail through Resend's HTTP API. Responsibility: the wording and the Resend request for reset mail.
// Account rules and link creation stay in auth.mjs.
const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const RESET_SUBJECT = 'Reset your Dit-Dahsteroids password';

/**
 * @param {{ apiKey: string, from: string, post: typeof fetch }} options post is fetch-shaped
 * @returns {(to: string, link: string) => Promise<void>} rejects when Resend does not answer 2xx
 */
export function createPasswordResetMailer({ apiKey, from, post }) {
  return async (to, link) => {
    const res = await post(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: RESET_SUBJECT,
        text: `Use this link to choose a new password: ${link}\n\nThe link works once and expires one hour after it was sent. `
          + 'If you did not ask for a reset, ignore this email.',
      }),
    });
    if (!res.ok) throw new Error(`resend email failed: HTTP ${res.status}`);
  };
}
