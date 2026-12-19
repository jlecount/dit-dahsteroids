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

    it('answers 409 email_taken for an email already registered, compared lowercased', async () => {
      await register(base);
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

    it('reports the signed-in callsign, method and email', async () => {
      const cookie = cookieOf(await register(base));
      expect(await meWith(base, cookie)).toEqual({ callsign: 'K1ABC', method: 'password', email: 'op@example.com' });
    });

    it('reports null fields without a cookie', async () => {
      expect(await meWith(base, null)).toEqual({ callsign: null, method: null, email: null });
    });

    it('sign-out ends the session: me answers null with the old cookie', async () => {
      const cookie = cookieOf(await register(base));
      const res = await fetch(`${base}/api/auth/sign-out`, { method: 'POST', headers: { cookie } });
      expect(res.status).toBe(204);
      expect(res.headers.get('set-cookie')).toMatch(/^dd_session=; Max-Age=0; /);
      expect(await meWith(base, cookie)).toEqual({ callsign: null, method: null, email: null });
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

    it('signs in by email too, compared trimmed and lowercased', async () => {
      await register(base);
      const res = await signIn(base, '  OP@Example.com ', 'correct horse');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ callsign: 'K1ABC' });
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
      expect(await meWith(base, cookieOf(res))).toEqual({ callsign: 'K1ABC', method: 'google', email: null });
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
  const putEmail = (cookie, email) => fetch(`${base}/api/auth/email`, {
    method: 'PUT', headers: { ...JSON_TYPE, ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ email }),
  });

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
      await register(base);
      const res = await requestReset('K1ABC');
      expect(res.status).toBe(202);
      expect(sentMail()).toHaveLength(1);
      expect(sentMail()[0].to).toBe('op@example.com');
      expect(sentMail()[0].link).toMatch(new RegExp(`^${SITE_URL}/\\?reset=[A-Za-z0-9_-]{43}$`));
    });

    it('by email works too, compared trimmed and lowercased', async () => {
      await register(base);
      const res = await requestReset('  OP@Example.com ');
      expect(res.status).toBe(202);
      expect(sentMail()).toHaveLength(1);
      expect(sentMail()[0].to).toBe('op@example.com');
    });

    it('stores only the sha-256 hex of the token, with expiry one hour out', async () => {
      await register(base);
      await requestReset('K1ABC');
      const token = tokenFromLastMail();
      const rows = readRows(dbPath, 'SELECT token_hash, expires_at, used_at FROM password_resets');
      expect(rows).toEqual([{ token_hash: sha256Hex(token), expires_at: clock + HOUR_MS, used_at: null }]);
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
      await register(base);
      await requestReset('K1ABC');
      const res = await resetWith(tokenFromLastMail(), 'new horse battery');
      expect(res.status).toBe(204);
      expect((await signIn(base, 'K1ABC', 'correct horse')).status).toBe(401);
      expect((await signIn(base, 'K1ABC', 'new horse battery')).status).toBe(200);
    });

    it('answers invalid_token when the same token is used twice', async () => {
      await register(base);
      await requestReset('K1ABC');
      const token = tokenFromLastMail();
      expect((await resetWith(token, 'new horse battery')).status).toBe(204);
      const again = await resetWith(token, 'another horse');
      expect(again.status).toBe(400);
      expect(await again.json()).toEqual({ error: 'invalid_token' });
    });

    it('answers invalid_token for a token past one hour', async () => {
      await register(base);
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
      await register(base);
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
      await register(base);
      await requestReset('K1ABC');
      const res = await resetWith(tokenFromLastMail(), 'short');
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad_password' });
    });

    it('ends every existing session of the account', async () => {
      const first = cookieOf(await register(base));
      const second = cookieOf(await signIn(base, 'K1ABC', 'correct horse'));
      await requestReset('K1ABC');
      expect((await resetWith(tokenFromLastMail(), 'new horse battery')).status).toBe(204);
      expect(await meWith(base, first)).toEqual({ callsign: null, method: null, email: null });
      expect(await meWith(base, second)).toEqual({ callsign: null, method: null, email: null });
    });

    describe('when sending the mail fails', () => {
      it('logs and reports the failure, and still answers 202', async () => {
        await stopServer(server);
        const failure = new Error('resend email failed: HTTP 500');
        const reported = [];
        consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        dbPath = tempDbPath();
        ({ server, base } = await startServer(dbPath, {
          auth: fakeAuth({ now: () => clock, siteUrl: SITE_URL, sendPasswordResetMail: async () => { throw failure; } }),
          sentry: { captureException: (error) => reported.push(error) },
        }));
        await register(base);
        const res = await requestReset('K1ABC');
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(res.status).toBe(202);
        expect(reported).toEqual([failure]);
        expect(consoleError).toHaveBeenCalledWith(failure);
      });
    });
  });

  describe('email change', () => {
    beforeEach(() => boot());

    it('answers 401 not_signed_in without a session', async () => {
      await register(base);
      const res = await putEmail(null, 'new@example.com');
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'not_signed_in' });
    });

    it('changes the email of the signed-in password user', async () => {
      const cookie = cookieOf(await register(base));
      const res = await putEmail(cookie, 'New@Example.com ');
      expect(res.status).toBe(204);
      expect(await meWith(base, cookie)).toEqual({ callsign: 'K1ABC', method: 'password', email: 'new@example.com' });
    });

    it('retires reset tokens issued before the change', async () => {
      const cookie = cookieOf(await register(base));
      await requestReset('K1ABC');
      const token = tokenFromLastMail();
      expect((await putEmail(cookie, 'new@example.com')).status).toBe(204);
      const res = await resetWith(token, 'new horse battery');
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_token' });
    });

    it('answers 409 email_taken for an email another account uses', async () => {
      await register(base, { callsign: 'K2XYZ', email: 'taken@example.com' });
      const cookie = cookieOf(await register(base));
      const res = await putEmail(cookie, 'TAKEN@example.com');
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'email_taken' });
    });

    it('answers 400 bad_email for a malformed address', async () => {
      const cookie = cookieOf(await register(base));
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
      const cookie = cookieOf(await register(base));
      const res = await fetch(`${base}/api/auth/email`, { method: 'PUT', headers: { 'Content-Type': 'text/plain', cookie }, body: '{}' });
      expect(res.status).toBe(415);
    });
  });
});
