// Sends account mail (confirmation, password reset, email change notice). Responsibility: the wording of each account mail,
// the masking of addresses shown in mail, and the Resend request or stdout line that carries each mail.
// Account rules, token creation and link creation stay in auth.mjs.

/**
 * @typedef {object} AccountMailer
 * @property {(mail: { to: string, callsign: string, link: string }) => Promise<void>} sendConfirmation
 * @property {(mail: { to: string, callsign: string, link: string, confirmsAddress: boolean }) => Promise<void>} sendPasswordReset
 * @property {(mail: { to: string, callsign: string, newAddress: string }) => Promise<void>} sendEmailChangeNotice
 */

/**
 * @param {string} address a valid address with a non-empty local part
 * @returns {string} the first character of the local part, then `***`, then the domain
 */
export function maskAddress(address) {
  const at = address.indexOf('@');
  if (at < 1) throw new Error('maskAddress: address needs a local part before @');
  return `${address[0]}***${address.slice(at)}`;
}

/**
 * @param {{ apiKey: string, from: string, emailsUrl: string, post: typeof fetch }} options emailsUrl is Resend's emails
 *   endpoint or a forwarder for it; post is fetch-shaped
 * @returns {AccountMailer} each send rejects when Resend does not answer 2xx
 */
export function createAccountMailer({ apiKey, from, emailsUrl, post }) {
  /** @param {string} subject @param {string} to @param {string} text */
  async function postMail(subject, to, text) {
    const res = await post(emailsUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!res.ok) throw new Error(`resend email failed: HTTP ${res.status}`);
  }

  return {
    sendConfirmation: ({ to, callsign, link }) => postMail(
      `Confirm the email for callsign ${callsign}`,
      to,
      `Confirm this email for callsign ${callsign}: ${link}\n\nThe link works for 24 hours. `
        + `If you did not register ${callsign}, ignore this email.`,
    ),
    sendPasswordReset: ({ to, callsign, link, confirmsAddress }) => postMail(
      'Reset your Dit-Dahsteroids password',
      to,
      `Use this link to choose a new password for callsign ${callsign}: ${link}\n\nThe link works once and expires one hour after it was sent. `
        + 'If you did not ask for a reset, ignore this email.'
        + (confirmsAddress ? ' Setting a password also confirms this email.' : ''),
    ),
    sendEmailChangeNotice: ({ to, callsign, newAddress }) => postMail(
      `Email change requested for callsign ${callsign}`,
      to,
      `Someone asked to change the email for ${callsign} to ${maskAddress(newAddress)}. `
        + 'Until that address is confirmed, reset links still come here. If this was not you, change your password.',
    ),
  };
}

/**
 * Local development stand-in for createAccountMailer: each mail's link, or the change notice, is written to `log` instead of sent.
 * @param {(line: string) => void} log
 * @returns {AccountMailer}
 */
export function createStdoutMailer(log) {
  return {
    sendConfirmation: async ({ to, callsign, link }) => {
      log(`confirmation link for ${callsign} (${to}): ${link}`);
    },
    sendPasswordReset: async ({ to, callsign, link }) => {
      log(`password reset link for ${callsign} (${to}): ${link}`);
    },
    sendEmailChangeNotice: async ({ to, callsign, newAddress }) => {
      log(`email change notice for ${callsign} to ${to}: new address ${maskAddress(newAddress)}`);
    },
  };
}
