// Test stand-in for the `auth` option of createApp. Google tokens of the form "google:<sub>" verify to that sub;
// any other token is rejected. Each call resets fakeAuth.sentMail to a new array that the mailer appends to.

/** @returns {object} an auth option; overrides replace any field. */
export function fakeAuth(overrides = {}) {
  const sentMail = [];
  fakeAuth.sentMail = sentMail;
  return {
    googleClientId: 'test-client-id.apps.googleusercontent.com',
    verifyGoogleIdToken: async (idToken) => {
      if (!idToken.startsWith('google:')) throw new Error('invalid google token: fixture accepts only google:<sub>');
      return { sub: idToken.slice('google:'.length) };
    },
    mailer: {
      sendConfirmation: async ({ to, callsign, link }) => {
        sentMail.push({ kind: 'confirmation', to, callsign, link });
      },
      sendPasswordReset: async ({ to, callsign, link, confirmsAddress }) => {
        sentMail.push({ kind: 'reset', to, callsign, link, confirmsAddress });
      },
      sendEmailChangeNotice: async ({ to, callsign, newAddress }) => {
        sentMail.push({ kind: 'email_change_notice', to, callsign, newAddress });
      },
    },
    siteUrl: 'http://localhost:8080',
    authRateLimitPerMin: 1000,
    passwordResetRateLimitPerMin: 1000,
    mailCapsPerAddress: { confirmation: 5, reset: 5, email_change_notice: 3 },
    mailCapPerClient: 20,
    ...overrides,
  };
}
