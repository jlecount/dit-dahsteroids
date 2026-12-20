import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';
import { readAuthConfig } from './authConfig.mjs';
import { createGoogleIdTokenVerifier, fetchGoogleSigningKeys } from './googleIdToken.mjs';
import { createPasswordResetMailer } from './resendMail.mjs';
import { createSentryReporter, readSentryConfig, RELAY_POST_TIMEOUT_MS } from './sentry.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = resolve(process.env.DB_PATH ?? './data/scores.db');
mkdirSync(dirname(dbPath), { recursive: true });

const packageVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
if (typeof packageVersion !== 'string' || packageVersion === '') throw new Error('package.json needs a version');

const sentryConfig = readSentryConfig(process.env);
const sentry = sentryConfig === null ? null : createSentryReporter({
  dsn: sentryConfig.dsn,
  relayUrl: sentryConfig.relayUrl,
  release: packageVersion,
  post: fetch,
  relayTimeoutMs: RELAY_POST_TIMEOUT_MS,
});

const authConfig = readAuthConfig(process.env);
// RESEND_API_KEY=off logs reset links to stdout instead of mailing them (local development).
const sendPasswordResetMail = authConfig.resendApiKey === 'off'
  ? async (to, link) => console.log(`password reset link for ${to}: ${link}`)
  : createPasswordResetMailer({
    apiKey: authConfig.resendApiKey,
    from: authConfig.resendFrom,
    emailsUrl: authConfig.resendEmailsUrl,
    post: fetch,
  });
const auth = {
  googleClientId: authConfig.googleClientId,
  verifyGoogleIdToken: createGoogleIdTokenVerifier({
    clientId: authConfig.googleClientId,
    fetchKeys: () => fetchGoogleSigningKeys(authConfig.googleSigningKeysUrl),
    now: Date.now,
  }),
  sendPasswordResetMail,
  siteUrl: authConfig.siteUrl,
};

const server = createApp({
  auth,
  dbPath,
  distDir: resolve(process.env.DIST_DIR ?? `${root}/dist`),
  trustProxy: process.env.TRUST_PROXY === '1',
  sentry,
  sentryIssuesUrl: sentryConfig === null ? null : sentryConfig.issuesUrl,
});
const port = Number(process.env.PORT ?? 8080);
server.listen(port, process.env.HOST ?? '0.0.0.0', () => console.log(`dit-dahsteroids listening on :${port}, db ${dbPath}`));

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)));

// A process-level failure is reported, then the process exits. The 2 s wait lets the report leave before exit.
const exitAfterFailure = (error, origin) => {
  console.error(error);
  sentry?.captureException(error, { origin });
  setTimeout(() => process.exit(1), 2000);
};
process.on('uncaughtException', (error) => exitAfterFailure(error, 'uncaughtException'));
process.on('unhandledRejection', (reason) => exitAfterFailure(reason, 'unhandledRejection'));
