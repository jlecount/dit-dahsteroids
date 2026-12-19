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
    sendPasswordResetMail: async (to, link) => {
      sentMail.push({ to, link });
    },
    siteUrl: 'http://localhost:8080',
    authRateLimitPerMin: 1000,
    passwordResetRateLimitPerMin: 1000,
    ...overrides,
  };
}
