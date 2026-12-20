import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeAuth } from './fixtures/authOptions.mjs';
import { execSql, readRows, startServer, stopServer, tempDbPath } from './fixtures/serverHarness.mjs';

const JSON_TYPE = { 'Content-Type': 'application/json' };
const post = (base, path, body, headers = JSON_TYPE) => fetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
const registerBody = (fields = {}) => ({ callsign: 'K1ABC', password: 'correct horse', email: 'op@example.com', ...fields });
const register = (base, fields) => post(base, '/api/auth/register', registerBody(fields));
const signIn = (base, username, password) => post(base, '/api/auth/sign-in', { username, password });
const cookieOf = (res) => res.headers.get('set-cookie').split(';')[0];
const sessionTokenOf = (res) => cookieOf(res).slice('dd_session='.length);
const meWith = (base, cookie) => fetch(`${base}/api/auth/me`, { headers: cookie ? { cookie } : {} }).then((r) => r.json());
const sha256Hex = (text) => createHash('sha256').update(text).digest('hex');

describe('server: password accounts', () => {
  let dbPath, server, base;
  const boot = async (opts) => {
    dbPath = tempDbPath();
    ({ server, base } = await startServer(dbPath, opts));
  };
  afterEach(() => stopServer(server));

  describe('register', () => {
    beforeEach(() => boot());

    it('returns the callsign and a session cookie with the fixed attributes', async () => {
      const res = await register(base);
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ callsign: 'K1ABC' });
      const setCookie = res.headers.get('set-cookie');
      expect(setCookie).toMatch(/^dd_session=[A-Za-z0-9_-]{43}; /);
      for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=34560000']) {
        expect(setCookie).toContain(attribute);
      }
    });

    it('answers 409 callsign_taken for a registered callsign', async () => {
      await register(base);
      const res = await register(base, { email: 'other@example.com' });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'callsign_taken' });
    });

    it('answers 409 email_taken for an email another account has confirmed, compared lowercased', async () => {
      await register(base);
      execSql(dbPath, "UPDATE users SET email = pending_email, pending_email = NULL WHERE username = 'K1ABC'");
      const res = await register(base, { callsign: 'K2XYZ', email: '  OP@Example.com ' });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'email_taken' });
    });

    it('rejects a 7-character password and a 201-character one', async () => {
      for (const password of ['abcdefg', 'a'.repeat(201)]) {
        const res = await register(base, { password });
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: 'bad_password' });
      }
    });

    it('rejects an email without @', async () => {
      const res = await register(base, { email: 'op.example.com' });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad_email' });
    });

    it('rejects a callsign that cleanName would change', async () => {
      const res = await register(base, { callsign: 'k1abc' });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad callsign' });
    });

    it('answers 415 when the body is not application/json', async () => {
      const res = await post(base, '/api/auth/register', registerBody(), { 'Content-Type': 'text/plain' });
      expect(res.status).toBe(415);
    });

    it('stores only the sha-256 hex of the session token', async () => {
      const res = await register(base);
      const token = sessionTokenOf(res);
      const rows = readRows(dbPath, 'SELECT token_hash FROM sessions');
      expect(rows).toHaveLength(1);
      expect(rows[0].token_hash).toBe(sha256Hex(token));
      expect(rows[0].token_hash).not.toBe(token);
    });
  });

  describe('me and sign-out', () => {
    beforeEach(() => boot());

    it('reports the signed-in callsign, method, confirmed email and pending email', async () => {
      const cookie = cookieOf(await register(base));
      expect(await meWith(base, cookie)).toEqual({ callsign: 'K1ABC', method: 'password', email: null, pendingEmail: 'op@example.com' });
    });

    it('reports null fields without a cookie', async () => {
      expect(await meWith(base, null)).toEqual({ callsign: null, method: null, email: null, pendingEmail: null });
    });

    it('sign-out ends the session: me answers null with the old cookie', async () => {
      const cookie = cookieOf(await register(base));
      const res = await fetch(`${base}/api/auth/sign-out`, { method: 'POST', headers: { cookie } });
      expect(res.status).toBe(204);
      expect(res.headers.get('set-cookie')).toMatch(/^dd_session=; Max-Age=0; /);
      expect(await meWith(base, cookie)).toEqual({ callsign: null, method: null, email: null, pendingEmail: null });
    });
  });

  describe('sign-in', () => {
    beforeEach(() => boot());

    it('sets a new cookie for the right password', async () => {
      const registered = await register(base);
      const res = await signIn(base, 'K1ABC', 'correct horse');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ callsign: 'K1ABC' });
      expect(sessionTokenOf(res)).not.toBe(sessionTokenOf(registered));
    });

    it('answers 401 bad_credentials identically for a wrong password, an unknown user and a Google-only user', async () => {
      await register(base);
      execSql(dbPath, "INSERT INTO users (username, google_sub, created_at) VALUES ('G1ABC', 'google-sub-1', 1)");
      const answers = await Promise.all([
        signIn(base, 'K1ABC', 'wrong password'),
        signIn(base, 'NOBODY', 'correct horse'),
        signIn(base, 'G1ABC', 'correct horse'),
      ]);
      for (const res of answers) {
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: 'bad_credentials' });
      }
    });

    it('signs in by email once the email is confirmed, compared trimmed and lowercased', async () => {
      await register(base);
      execSql(dbPath, "UPDATE users SET email = pending_email, pending_email = NULL WHERE username = 'K1ABC'");
      const res = await signIn(base, '  OP@Example.com ', 'correct horse');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ callsign: 'K1ABC' });
    });

    describe('by a pending email', () => {
      const expectBadCredentials = async (res) => {
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: 'bad_credentials' });
      };

      it('signs in a pending-only account by its email entered in another case, leaving the email pending', async () => {
        await register(base);
        const res = await signIn(base, '  OP@Example.com ', 'correct horse');
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ callsign: 'K1ABC' });
        expect(await meWith(base, cookieOf(res))).toMatchObject({ callsign: 'K1ABC', email: null, pendingEmail: 'op@example.com' });
      });

      it('signs each of two accounts pending the same address in by its own password', async () => {
        await register(base, { password: 'first password' });
        await register(base, { callsign: 'K2XYZ', password: 'second password' });
        const first = await signIn(base, 'op@example.com', 'first password');
        const second = await signIn(base, 'op@example.com', 'second password');
        expect(await first.json()).toEqual({ callsign: 'K1ABC' });
        expect(await second.json()).toEqual({ callsign: 'K2XYZ' });
      });

      it('answers 401 bad_credentials when two accounts pending the same address share the password', async () => {
        await register(base);
        await register(base, { callsign: 'K2XYZ' });
        await expectBadCredentials(await signIn(base, 'op@example.com', 'correct horse'));
      });

      it('answers 401 bad_credentials for a pending address with a wrong password', async () => {
        await register(base);
        await expectBadCredentials(await signIn(base, 'op@example.com', 'wrong password'));
      });

      it('lets only the confirmed holder sign in when another account is pending the same address', async () => {
        await register(base, { password: 'holder password' });
        execSql(dbPath, "UPDATE users SET email = pending_email, pending_email = NULL WHERE username = 'K1ABC'");
        await register(base, { callsign: 'K2XYZ', password: 'pending password' });
        await expectBadCredentials(await signIn(base, 'op@example.com', 'pending password'));
        expect(await (await signIn(base, 'op@example.com', 'holder password')).json()).toEqual({ callsign: 'K1ABC' });
      });

      it('never counts a Google-only account as a candidate', async () => {
        execSql(dbPath, "INSERT INTO users (username, google_sub, pending_email, created_at) VALUES ('G1ABC', 'google-sub-1', 'op@example.com', 1)");
        await expectBadCredentials(await signIn(base, 'op@example.com', 'correct horse'));
      });
    });

    it('answers 429 for the 11th attempt in a minute', async () => {
      await stopServer(server);
      await boot({ auth: fakeAuth({ authRateLimitPerMin: 10 }) });
      const statuses = [];
      for (let i = 0; i < 11; i += 1) statuses.push((await signIn(base, 'NOBODY', 'correct horse')).status);
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses[10]).toBe(429);
    });
  });

  describe('google sign-in', () => {
    beforeEach(() => boot());
    const googleSignIn = (intent, credential = 'google:sub-new', callsign) => post(base, '/api/auth/google', { credential, intent, ...(callsign === undefined ? {} : { callsign }) });
    const userCount = () => readRows(dbPath, 'SELECT COUNT(*) AS n FROM users')[0].n;

    it('answers 404 no_account and creates no user for an unknown sub with sign-in intent', async () => {
      const res = await googleSignIn('sign-in');
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'no_account' });
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(userCount()).toBe(0);
    });

    it('register intent creates the account with the sub and signs in', async () => {
      const res = await googleSignIn('register', 'google:sub-new', 'K1ABC');
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ callsign: 'K1ABC' });
      expect(res.headers.get('set-cookie')).toMatch(/^dd_session=[A-Za-z0-9_-]{43}; /);
      const rows = readRows(dbPath, 'SELECT username, google_sub, password_hash, email FROM users');
      expect(rows).toEqual([{ username: 'K1ABC', google_sub: 'sub-new', password_hash: null, email: null }]);
      expect(await meWith(base, cookieOf(res))).toEqual({ callsign: 'K1ABC', method: 'google', email: null, pendingEmail: null });
    });

    it('register intent without a callsign answers 400 and creates no user', async () => {
      const res = await googleSignIn('register', 'google:sub-new');
      expect(res.status).toBe(400);
      expect(userCount()).toBe(0);
    });

    it('register intent for a taken callsign answers 409 and creates no user', async () => {
      await register(base);
      const res = await googleSignIn('register', 'google:sub-new', 'K1ABC');
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'callsign_taken' });
      expect(userCount()).toBe(1);
    });

    it('a known sub signs in under either intent without a callsign', async () => {
      execSql(dbPath, "INSERT INTO users (username, google_sub, created_at) VALUES ('G1ABC', 'known', 1)");
      for (const intent of ['sign-in', 'register']) {
        const res = await googleSignIn(intent, 'google:known');
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ callsign: 'G1ABC' });
        expect(res.headers.get('set-cookie')).toMatch(/^dd_session=/);
      }
      expect(userCount()).toBe(1);
    });

    it('answers 401 bad_google_token when verification fails', async () => {
      const res = await googleSignIn('register', 'not-a-google-token', 'K1ABC');
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'bad_google_token' });
      expect(userCount()).toBe(0);
    });

    describe('verifier failures other than a rejected token', () => {
      let reported, consoleError;
      const bootWithVerifier = async (verifyGoogleIdToken) => {
        await stopServer(server);
        reported = [];
        const sentry = { captureException: (error) => reported.push(error) };
        dbPath = tempDbPath();
        ({ server, base } = await startServer(dbPath, { auth: fakeAuth({ verifyGoogleIdToken }), sentry }));
      };
      beforeEach(() => {
        consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      });
      afterEach(() => consoleError.mockRestore());

      it('answers 503 google_unavailable, reports the error, and creates no user when key fetching fails', async () => {
        const failure = new Error('google keys fetch failed: 500');
        await bootWithVerifier(async () => { throw failure; });
        const res = await googleSignIn('register', 'google:sub-new', 'K1ABC');
        expect(res.status).toBe(503);
        expect(await res.json()).toEqual({ error: 'google_unavailable' });
        expect(reported).toEqual([failure]);
        expect(consoleError).toHaveBeenCalledWith(failure);
        expect(userCount()).toBe(0);
      });

      it('answers 401 bad_google_token, and reports nothing, for a rejected token', async () => {
        await bootWithVerifier(async () => { throw new Error('invalid google token: signature'); });
        const res = await googleSignIn('register', 'google:sub-new', 'K1ABC');
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: 'bad_google_token' });
        expect(reported).toEqual([]);
      });
    });

    it('answers 415 when the body is not application/json', async () => {
      const res = await fetch(`${base}/api/auth/google`,{ method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' });
      expect(res.status).toBe(415);
    });
  });

  describe('callsign status', () => {
    beforeEach(() => boot());

    it('reports registered false before register and true after', async () => {
      const before = await fetch(`${base}/api/auth/callsigns/K1ABC`);
      expect(before.status).toBe(200);
      expect(await before.json()).toEqual({ registered: false });
      await register(base);
      const after = await fetch(`${base}/api/auth/callsigns/K1ABC`);
      expect(await after.json()).toEqual({ registered: true });
    });

    it('answers 400 bad callsign for a lowercase callsign', async () => {
      const res = await fetch(`${base}/api/auth/callsigns/k1abc`);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad callsign' });
    });
  });
});

describe('server: password reset and email change', () => {
  const SITE_URL = 'https://dit.example.test';
  const HOUR_MS = 3_600_000;
  let dbPath, server, base, clock, consoleError;
  const boot = async (authOverrides = {}) => {
    clock = Date.parse('2026-12-19T12:00:00Z');
    dbPath = tempDbPath();
    ({ server, base } = await startServer(dbPath, {
      auth: fakeAuth({ now: () => clock, siteUrl: SITE_URL, ...authOverrides }),
    }));
  };
  const requestReset = (usernameOrEmail) => post(base, '/api/auth/password-reset-requests', { usernameOrEmail });
  const resetWith = (token, password) => post(base, '/api/auth/password-resets', { token, password });
  const sentMail = () => fakeAuth.sentMail;
  const tokenFromLastMail = () => sentMail().at(-1).link.slice(`${SITE_URL}/?reset=`.length);
  const userCount = () => readRows(dbPath, 'SELECT COUNT(*) AS n FROM users')[0].n;
  const putEmail = (cookie, email, password = 'correct horse') => fetch(`${base}/api/auth/email`, {
    method: 'PUT', headers: { ...JSON_TYPE, ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ email, password }),
  });
  const confirmTokenFromLastMail = () => sentMail().at(-1).link.slice(`${SITE_URL}/?confirm=`.length);
  const confirmWith = (token) => post(base, '/api/auth/email-confirmations', { token });
  // Registers, then confirms the address by SQL, since only a confirmed email receives reset links and blocks other accounts.
  const registerConfirmed = async (fields = {}) => {
    const res = await register(base, fields);
    execSql(dbPath, `UPDATE users SET email = pending_email, pending_email = NULL WHERE username = '${fields.callsign ?? 'K1ABC'}'`);
    // The confirmation mail that registration sent is not under test here.
    fakeAuth.sentMail.splice(0);
    return res;
  };

  afterEach(() => {
    consoleError?.mockRestore();
    consoleError = undefined;
    return stopServer(server);
  });

  describe('password reset request', () => {
    beforeEach(() => boot());

    it('answers 202 and sends nothing for a name that matches no account', async () => {
      const res = await requestReset('NOBODY');
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ ok: true });
      expect(sentMail()).toEqual([]);
    });

    it('for a username sends one mail to the account email with a link under SITE_URL', async () => {
      await registerConfirmed();
      const res = await requestReset('K1ABC');
      expect(res.status).toBe(202);
      expect(sentMail()).toHaveLength(1);
      expect(sentMail()[0].kind).toBe('reset');
      expect(sentMail()[0].to).toBe('op@example.com');
      expect(sentMail()[0].link).toMatch(new RegExp(`^${SITE_URL}/\\?reset=[A-Za-z0-9_-]{43}$`));
    });

    it('by email works too, compared trimmed and lowercased', async () => {
      await registerConfirmed();
      const res = await requestReset('  OP@Example.com ');
      expect(res.status).toBe(202);
      expect(sentMail()).toHaveLength(1);
      expect(sentMail()[0].kind).toBe('reset');
      expect(sentMail()[0].to).toBe('op@example.com');
    });

    it('stores only the sha-256 hex of the token, with expiry one hour out', async () => {
      await registerConfirmed();
      await requestReset('K1ABC');
      const token = tokenFromLastMail();
      const rows = readRows(dbPath, 'SELECT token_hash, expires_at, used_at FROM password_resets');
      expect(rows).toEqual([{ token_hash: sha256Hex(token), expires_at: clock + HOUR_MS, used_at: null }]);
    });

    it('past five resets to one address in 24 hours every answer is 202 and only five mails are sent', async () => {
      await registerConfirmed();
      const statuses = [];
      for (let i = 0; i < 6; i += 1) statuses.push((await requestReset('K1ABC')).status);
      expect(statuses).toEqual([202, 202, 202, 202, 202, 202]);
      expect(sentMail()).toHaveLength(5);
    });

    it('a Google-only account gets no mail', async () => {
      execSql(dbPath, "INSERT INTO users (username, google_sub, created_at) VALUES ('G1ABC', 'google-sub-1', 1)");
      const res = await requestReset('G1ABC');
      expect(res.status).toBe(202);
      expect(sentMail()).toEqual([]);
    });

    it('answers 429 for the sixth request from one address in a minute', async () => {
      await stopServer(server);
      await boot({ passwordResetRateLimitPerMin: 5 });
      const statuses = [];
      for (let i = 0; i < 6; i += 1) statuses.push((await requestReset('NOBODY')).status);
      expect(statuses.slice(0, 5)).toEqual([202, 202, 202, 202, 202]);
      expect(statuses[5]).toBe(429);
    });

    it('answers 415 when the body is not application/json', async () => {
      const res = await post(base, '/api/auth/password-reset-requests', { usernameOrEmail: 'K1ABC' }, { 'Content-Type': 'text/plain' });
      expect(res.status).toBe(415);
    });
  });

  describe('password reset with a token', () => {
    beforeEach(() => boot());

    it('sets the new password, and the old password stops working', async () => {
      await registerConfirmed();
      await requestReset('K1ABC');
      const res = await resetWith(tokenFromLastMail(), 'new horse battery');
      expect(res.status).toBe(204);
      expect((await signIn(base, 'K1ABC', 'correct horse')).status).toBe(401);
      expect((await signIn(base, 'K1ABC', 'new horse battery')).status).toBe(200);
    });

    it('answers invalid_token when the same token is used twice', async () => {
      await registerConfirmed();
      await requestReset('K1ABC');
      const token = tokenFromLastMail();
      expect((await resetWith(token, 'new horse battery')).status).toBe(204);
      const again = await resetWith(token, 'another horse');
      expect(again.status).toBe(400);
      expect(await again.json()).toEqual({ error: 'invalid_token' });
    });

    it('answers invalid_token for a token past one hour', async () => {
      await registerConfirmed();
      await requestReset('K1ABC');
      clock += HOUR_MS + 1;
      const res = await resetWith(tokenFromLastMail(), 'new horse battery');
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_token' });
    });

    it('answers invalid_token for a token that was never issued', async () => {
      const res = await resetWith('not-issued-token', 'new horse battery');
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_token' });
    });

    it('answers 429 for the sixth completion attempt from one address in a minute', async () => {
      await stopServer(server);
      await boot({ passwordResetRateLimitPerMin: 5 });
      const statuses = [];
      for (let i = 0; i < 6; i += 1) statuses.push((await resetWith('not-issued-token', 'new horse battery')).status);
      expect(statuses.slice(0, 5)).toEqual([400, 400, 400, 400, 400]);
      expect(statuses[5]).toBe(429);
    });

    it('retires every other outstanding token of the account when one completes a reset', async () => {
      await registerConfirmed();
      await requestReset('K1ABC');
      const first = tokenFromLastMail();
      await requestReset('K1ABC');
      const second = tokenFromLastMail();
      expect((await resetWith(second, 'new horse battery')).status).toBe(204);
      const res = await resetWith(first, 'another horse');
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_token' });
    });

    it('answers bad_password for a password outside 8 to 200 characters', async () => {
      await registerConfirmed();
      await requestReset('K1ABC');
      const res = await resetWith(tokenFromLastMail(), 'short');
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad_password' });
    });

    it('ends every existing session of the account', async () => {
      const first = cookieOf(await registerConfirmed());
      const second = cookieOf(await signIn(base, 'K1ABC', 'correct horse'));
      await requestReset('K1ABC');
      expect((await resetWith(tokenFromLastMail(), 'new horse battery')).status).toBe(204);
      expect(await meWith(base, first)).toEqual({ callsign: null, method: null, email: null, pendingEmail: null });
      expect(await meWith(base, second)).toEqual({ callsign: null, method: null, email: null, pendingEmail: null });
    });

    describe('when sending the mail fails', () => {
      it('logs and reports the failure, and still answers 202', async () => {
        await stopServer(server);
        const failure = new Error('resend email failed: HTTP 500');
        const reported = [];
        consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        dbPath = tempDbPath();
        ({ server, base } = await startServer(dbPath, {
          auth: fakeAuth({ now: () => clock, siteUrl: SITE_URL, mailer: { sendConfirmation: async () => {}, sendPasswordReset: async () => { throw failure; } } }),
          sentry: { captureException: (error) => reported.push(error) },
        }));
        await registerConfirmed();
        const res = await requestReset('K1ABC');
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(res.status).toBe(202);
        expect(reported).toEqual([failure]);
        expect(consoleError).toHaveBeenCalledWith(failure);
      });
    });
  });

  describe('reset to a pending address', () => {
    beforeEach(() => boot());
    // Registration mails a confirmation link; these tests only look at reset mail, so the sent list is cleared.
    const registerPending = async (fields = {}) => {
      const res = await register(base, fields);
      fakeAuth.sentMail.splice(0);
      return res;
    };
    const signedInAccountState = async (password) => meWith(base, cookieOf(await signIn(base, 'K1ABC', password)));

    it('mails a pending-only account to its pending address with confirmsAddress true', async () => {
      await registerPending();
      const res = await requestReset('K1ABC');
      expect(res.status).toBe(202);
      expect(sentMail()).toHaveLength(1);
      expect(sentMail()[0]).toMatchObject({ kind: 'reset', to: 'op@example.com', confirmsAddress: true });
    });

    it('mails a pending-only email, and completing the reset confirms the address', async () => {
      await registerPending();
      const res = await requestReset('op@example.com');
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ ok: true });
      expect(sentMail()).toHaveLength(1);
      expect(sentMail()[0]).toMatchObject({ kind: 'reset', to: 'op@example.com', callsign: 'K1ABC', confirmsAddress: true });
      expect((await resetWith(tokenFromLastMail(), 'new horse battery')).status).toBe(204);
      expect(await signedInAccountState('new horse battery')).toEqual({ callsign: 'K1ABC', method: 'password', email: 'op@example.com', pendingEmail: null });
    });

    it('mails one reset per account when two accounts are pending the same address, and completing one clears the other copy', async () => {
      await registerPending();
      await registerPending({ callsign: 'K2XYZ' });
      await requestReset('op@example.com');
      expect(sentMail().map((mail) => mail.callsign).sort()).toEqual(['K1ABC', 'K2XYZ']);
      const mailForK1 = sentMail().find((mail) => mail.callsign === 'K1ABC');
      const token = mailForK1.link.slice(`${SITE_URL}/?reset=`.length);
      expect((await resetWith(token, 'new horse battery')).status).toBe(204);
      expect(readRows(dbPath, 'SELECT username, email, pending_email FROM users ORDER BY username')).toEqual([
        { username: 'K1ABC', email: 'op@example.com', pending_email: null },
        { username: 'K2XYZ', email: null, pending_email: null },
      ]);
    });

    it('mails only the confirmed holder when another account is pending the same address', async () => {
      await registerConfirmed();
      await registerPending({ callsign: 'K2XYZ' });
      await requestReset('op@example.com');
      expect(sentMail()).toHaveLength(1);
      expect(sentMail()[0]).toMatchObject({ kind: 'reset', to: 'op@example.com', callsign: 'K1ABC', confirmsAddress: false });
    });

    it('applies the per-address reset cap across accounts pending the same address and still answers 202', async () => {
      await registerPending();
      await registerPending({ callsign: 'K2XYZ' });
      const statuses = [];
      for (let i = 0; i < 4; i += 1) statuses.push((await requestReset('op@example.com')).status);
      expect(statuses).toEqual([202, 202, 202, 202]);
      expect(sentMail()).toHaveLength(5);
    });

    it('mails a confirmed account to its confirmed address with confirmsAddress false when another address is pending', async () => {
      await registerConfirmed();
      execSql(dbPath, "UPDATE users SET pending_email = 'b@example.com' WHERE username = 'K1ABC'");
      await requestReset('K1ABC');
      expect(sentMail()).toHaveLength(1);
      expect(sentMail()[0]).toMatchObject({ kind: 'reset', to: 'op@example.com', confirmsAddress: false });
    });

    it('completing a reset for a pending-only account sets the password and confirms the address', async () => {
      await registerPending();
      await requestReset('K1ABC');
      const res = await resetWith(tokenFromLastMail(), 'new horse battery');
      expect(res.status).toBe(204);
      expect(await signedInAccountState('new horse battery')).toEqual({ callsign: 'K1ABC', method: 'password', email: 'op@example.com', pendingEmail: null });
    });

    it('completing a reset for a confirmed account leaves its other pending address pending', async () => {
      await registerConfirmed();
      execSql(dbPath, "UPDATE users SET pending_email = 'b@example.com' WHERE username = 'K1ABC'");
      await requestReset('K1ABC');
      expect((await resetWith(tokenFromLastMail(), 'new horse battery')).status).toBe(204);
      expect(await signedInAccountState('new horse battery')).toEqual({ callsign: 'K1ABC', method: 'password', email: 'op@example.com', pendingEmail: 'b@example.com' });
    });

    it('completing a reset whose address is no longer pending sets the password and confirms nothing', async () => {
      await registerPending();
      await requestReset('K1ABC');
      const token = tokenFromLastMail();
      execSql(dbPath, "UPDATE users SET pending_email = 'new@example.com' WHERE username = 'K1ABC'");
      expect((await resetWith(token, 'new horse battery')).status).toBe(204);
      expect(await signedInAccountState('new horse battery')).toEqual({ callsign: 'K1ABC', method: 'password', email: null, pendingEmail: 'new@example.com' });
    });

    it('completing a reset for a pending address clears another account\'s pending copy of it', async () => {
      await registerPending({ callsign: 'K2XYZ' });
      await registerPending();
      await requestReset('K1ABC');
      expect((await resetWith(tokenFromLastMail(), 'new horse battery')).status).toBe(204);
      expect(readRows(dbPath, "SELECT username, email, pending_email FROM users WHERE username = 'K2XYZ'")).toEqual([
        { username: 'K2XYZ', email: null, pending_email: null },
      ]);
    });

    it('completing a reset for a pending address another account has confirmed sets the password and confirms nothing', async () => {
      await registerPending();
      await requestReset('K1ABC');
      const token = tokenFromLastMail();
      await registerConfirmed({ callsign: 'K2XYZ', email: 'op@example.com' });
      const res = await resetWith(token, 'new horse battery');
      expect(res.status).toBe(204);
      expect(readRows(dbPath, 'SELECT username, email, pending_email FROM users ORDER BY username')).toEqual([
        { username: 'K1ABC', email: null, pending_email: 'op@example.com' },
        { username: 'K2XYZ', email: 'op@example.com', pending_email: null },
      ]);
      expect((await signIn(base, 'K1ABC', 'new horse battery')).status).toBe(200);
    });
  });

  describe('email change', () => {
    beforeEach(() => boot());

    it('answers 401 not_signed_in without a session', async () => {
      await registerConfirmed();
      const res = await putEmail(null, 'new@example.com');
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'not_signed_in' });
    });

    it('answers 400 bad request for a body that is not JSON', async () => {
      const cookie = cookieOf(await registerConfirmed());
      const res = await fetch(`${base}/api/auth/email`, { method: 'PUT', headers: { ...JSON_TYPE, cookie }, body: 'not json' });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad request' });
    });

    it('answers 401 bad_credentials for a wrong password and changes nothing', async () => {
      const cookie = cookieOf(await registerConfirmed());
      const res = await putEmail(cookie, 'new@example.com', 'wrong password');
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'bad_credentials' });
      expect(await meWith(base, cookie)).toEqual({ callsign: 'K1ABC', method: 'password', email: 'op@example.com', pendingEmail: null });
      expect(sentMail()).toEqual([]);
    });

    describe('when 5 other accounts hold the address pending', () => {
      const seedHolders = async (count) => {
        for (let i = 1; i <= count; i += 1) await register(base, { callsign: `H${i}ABC`, email: 'busy@example.com' });
        fakeAuth.sentMail.splice(0);
      };

      it('refuses a sixth holder at registration with 409 email_pending_limit, inserting nothing and mailing nothing', async () => {
        await seedHolders(5);
        const res = await register(base, { callsign: 'K1ABC', email: 'Busy@Example.com' });
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({ error: 'email_pending_limit' });
        expect(userCount()).toBe(5);
        expect(sentMail()).toEqual([]);
      });

      it('accepts a fifth holder at registration', async () => {
        await seedHolders(4);
        expect((await register(base, { callsign: 'K1ABC', email: 'busy@example.com' })).status).toBe(201);
      });

      it('refuses Change email to the address, leaving the pending address and sending no mail', async () => {
        await seedHolders(5);
        const cookie = cookieOf(await registerConfirmed());
        const res = await putEmail(cookie, 'busy@example.com');
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({ error: 'email_pending_limit' });
        expect(await meWith(base, cookie)).toMatchObject({ pendingEmail: null });
        expect(sentMail()).toEqual([]);
      });

      it('lets one of the five request its own pending address again', async () => {
        // The other four are inserted directly: five registrations would use up the five confirmation mails allowed per address.
        for (let i = 1; i <= 4; i += 1) execSql(dbPath, `INSERT INTO users (username, google_sub, pending_email, created_at) VALUES ('H${i}ABC', 'sub-${i}', 'busy@example.com', 1)`);
        const cookie = cookieOf(await register(base, { callsign: 'K1ABC', email: 'busy@example.com' }));
        fakeAuth.sentMail.splice(0);
        expect((await putEmail(cookie, 'busy@example.com')).status).toBe(204);
        expect(sentMail()).toHaveLength(1);
      });

      it('does not refuse Change email to the account\'s own confirmed address', async () => {
        await seedHolders(5);
        const cookie = cookieOf(await registerConfirmed());
        execSql(dbPath, "UPDATE users SET pending_email = 'b@example.com' WHERE username = 'K1ABC'");
        execSql(dbPath, "UPDATE users SET pending_email = 'op@example.com' WHERE username != 'K1ABC'");
        expect((await putEmail(cookie, 'op@example.com')).status).toBe(204);
      });
    });

    it('keeps the confirmed address, stores the new one as pending, and mails the old address a notice and the new one a link', async () => {
      const cookie = cookieOf(await registerConfirmed());
      const res = await putEmail(cookie, 'New@Example.com ');
      expect(res.status).toBe(204);
      expect(await meWith(base, cookie)).toEqual({ callsign: 'K1ABC', method: 'password', email: 'op@example.com', pendingEmail: 'new@example.com' });
      expect(sentMail()).toHaveLength(2);
      expect(sentMail()).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: 'confirmation', to: 'new@example.com' }),
        { kind: 'email_change_notice', to: 'op@example.com', callsign: 'K1ABC', newAddress: 'new@example.com' },
      ]));
    });

    it('keeps reset links to the confirmed address working after the change', async () => {
      const cookie = cookieOf(await registerConfirmed());
      await requestReset('K1ABC');
      const token = tokenFromLastMail();
      expect((await putEmail(cookie, 'new@example.com')).status).toBe(204);
      const res = await resetWith(token, 'new horse battery');
      expect(res.status).toBe(204);
    });

    it('retires the old confirmation link and the reset link mailed to a pending-only address, and sends no notice', async () => {
      const cookie = cookieOf(await register(base, { email: 'a@x.example' }));
      const oldConfirmation = confirmTokenFromLastMail();
      await requestReset('K1ABC');
      const resetToken = tokenFromLastMail();
      sentMail().splice(0);
      expect((await putEmail(cookie, 'b@x.example')).status).toBe(204);
      expect(sentMail()).toEqual([expect.objectContaining({ kind: 'confirmation', to: 'b@x.example' })]);
      expect(await meWith(base, cookie)).toEqual({ callsign: 'K1ABC', method: 'password', email: null, pendingEmail: 'b@x.example' });
      const confirmRes = await confirmWith(oldConfirmation);
      expect(confirmRes.status).toBe(400);
      expect(await confirmRes.json()).toEqual({ error: 'invalid_token' });
      const resetRes = await resetWith(resetToken, 'new horse battery');
      expect(resetRes.status).toBe(400);
      expect(await resetRes.json()).toEqual({ error: 'invalid_token' });
    });

    it('clears the pending address and sends no mail when the new address is the confirmed one', async () => {
      const cookie = cookieOf(await registerConfirmed());
      expect((await putEmail(cookie, 'new@example.com')).status).toBe(204);
      sentMail().splice(0);
      expect((await putEmail(cookie, 'op@example.com')).status).toBe(204);
      expect(await meWith(base, cookie)).toEqual({ callsign: 'K1ABC', method: 'password', email: 'op@example.com', pendingEmail: null });
      expect(sentMail()).toEqual([]);
    });

    it('re-sends one confirmation and sends no notice when the pending address is given again', async () => {
      const cookie = cookieOf(await registerConfirmed());
      expect((await putEmail(cookie, 'new@example.com')).status).toBe(204);
      const firstConfirmation = sentMail().find((mail) => mail.kind === 'confirmation').link.slice(`${SITE_URL}/?confirm=`.length);
      sentMail().splice(0);
      expect((await putEmail(cookie, 'new@example.com')).status).toBe(204);
      expect(sentMail()).toEqual([expect.objectContaining({ kind: 'confirmation', to: 'new@example.com' })]);
      const confirmRes = await confirmWith(firstConfirmation);
      expect(confirmRes.status).toBe(400);
      expect(await confirmRes.json()).toEqual({ error: 'invalid_token' });
    });

    it('answers 409 email_taken for an email another account uses', async () => {
      await registerConfirmed({ callsign: 'K2XYZ', email: 'taken@example.com' });
      const cookie = cookieOf(await registerConfirmed());
      const res = await putEmail(cookie, 'TAKEN@example.com');
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'email_taken' });
    });

    it('answers 400 bad_email for a malformed address', async () => {
      const cookie = cookieOf(await registerConfirmed());
      const res = await putEmail(cookie, 'no-at-sign');
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad_email' });
    });

    it('answers 409 google_account for a Google user', async () => {
      const signedIn = await fetch(`${base}/api/auth/google`, {
        method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ credential: 'google:sub-new', intent: 'register', callsign: 'G1ABC' }),
      });
      const res = await putEmail(cookieOf(signedIn), 'new@example.com');
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'google_account' });
    });

    it('answers 415 when the body is not application/json', async () => {
      const cookie = cookieOf(await registerConfirmed());
      const res = await fetch(`${base}/api/auth/email`, { method: 'PUT', headers: { 'Content-Type': 'text/plain', cookie }, body: '{}' });
      expect(res.status).toBe(415);
    });

    it('answers 429 once a client address is over the attempt limit', async () => {
      await stopServer(server);
      await boot({ authRateLimitPerMin: 3 });
      const cookie = cookieOf(await registerConfirmed());
      const statuses = [];
      for (let i = 0; i < 4; i += 1) statuses.push((await putEmail(cookie, 'new@example.com', 'wrong password')).status);
      expect(statuses[0]).toBe(401);
      expect(statuses.at(-1)).toBe(429);
    });
  });
});
