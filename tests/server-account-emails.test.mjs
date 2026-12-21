import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeAuth } from './fixtures/authOptions.mjs';
import { execSql, readRows, startServer, stopServer, tempDbPath } from './fixtures/serverHarness.mjs';

const JSON_TYPE = { 'Content-Type': 'application/json' };
const register = (base, fields = {}) => fetch(`${base}/api/auth/register`, {
  method: 'POST',
  headers: JSON_TYPE,
  body: JSON.stringify({ callsign: 'K1ABC', password: 'correct horse', email: 'op@example.com', ...fields }),
});
const sentMail = () => fakeAuth.sentMail;
const userRows = (dbPath) => readRows(dbPath, 'SELECT username, email, pending_email, google_sub FROM users ORDER BY id');

// The users table as 1.7.x created it, before pending_email existed.
const LEGACY_USERS_SCHEMA = `CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  password_salt TEXT,
  email TEXT UNIQUE,
  google_sub TEXT UNIQUE,
  created_at INTEGER NOT NULL
);`;

describe('server: pending email migration', () => {
  let dbPath, server, base;
  afterEach(() => stopServer(server));

  it('turns 1.7.x emails into pending addresses and leaves Google rows without one', async () => {
    dbPath = tempDbPath();
    execSql(dbPath, `${LEGACY_USERS_SCHEMA}
      INSERT INTO users (username, password_hash, password_salt, email, created_at) VALUES ('K1ABC', 'hash', 'salt', 'op@example.com', 1);
      INSERT INTO users (username, google_sub, created_at) VALUES ('G1ABC', 'google-sub-1', 2);`);
    ({ server, base } = await startServer(dbPath));
    expect(userRows(dbPath)).toEqual([
      { username: 'K1ABC', email: null, pending_email: 'op@example.com', google_sub: null },
      { username: 'G1ABC', email: null, pending_email: null, google_sub: 'google-sub-1' },
    ]);
  });

  it('changes nothing when the server starts again', async () => {
    dbPath = tempDbPath();
    execSql(dbPath, `${LEGACY_USERS_SCHEMA}
      INSERT INTO users (username, password_hash, password_salt, email, created_at) VALUES ('K1ABC', 'hash', 'salt', 'op@example.com', 1);`);
    ({ server, base } = await startServer(dbPath));
    const afterFirstStart = userRows(dbPath);
    await stopServer(server);
    ({ server, base } = await startServer(dbPath));
    expect(userRows(dbPath)).toEqual(afterFirstStart);
  });
});

describe('server: registration with a pending email', () => {
  let dbPath, server, base;
  beforeEach(async () => {
    dbPath = tempDbPath();
    ({ server, base } = await startServer(dbPath, { auth: fakeAuth() }));
  });
  afterEach(() => stopServer(server));

  it('stores the address as pending with no confirmed email', async () => {
    expect((await register(base)).status).toBe(201);
    expect(userRows(dbPath)).toEqual([{ username: 'K1ABC', email: null, pending_email: 'op@example.com', google_sub: null }]);
  });

  it('mails one confirmation link to the pending address', async () => {
    await register(base);
    expect(sentMail()).toHaveLength(1);
    expect(sentMail()[0].kind).toBe('confirmation');
    expect(sentMail()[0].to).toBe('op@example.com');
    expect(sentMail()[0].link).toMatch(/^http:\/\/localhost:8080\/\?confirm=[A-Za-z0-9_-]{43}$/);
  });

  it('lets two accounts register the same address, compared trimmed and lowercased', async () => {
    expect((await register(base)).status).toBe(201);
    expect((await register(base, { callsign: 'K2XYZ', email: '  OP@Example.com ' })).status).toBe(201);
    expect(userRows(dbPath).map((row) => row.pending_email)).toEqual(['op@example.com', 'op@example.com']);
  });

  it('answers 409 email_taken for an address another account has confirmed, and mails nothing', async () => {
    execSql(dbPath, "INSERT INTO users (username, google_sub, email, created_at) VALUES ('G1ABC', 'google-sub-1', 'op@example.com', 1)");
    const res = await register(base);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'email_taken' });
    expect(sentMail()).toEqual([]);
  });
});

describe('server: confirmation routes', () => {
  const SITE_URL = 'http://localhost:8080';
  const DAY_MS = 86_400_000;
  let dbPath, server, base, clock, logLines;
  const boot = async (authOverrides = {}) => {
    logLines = [];
    clock = Date.parse('2026-12-19T12:00:00Z');
    dbPath = tempDbPath();
    ({ server, base } = await startServer(dbPath, { auth: fakeAuth({ now: () => clock, siteUrl: SITE_URL, log: (line) => logLines.push(line), ...authOverrides }) }));
  };
  const post = (path, body, headers = JSON_TYPE) => fetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const confirm = (token) => post('/api/auth/email-confirmations', { token });
  const resend = (token) => post('/api/auth/email-confirmations/resend', { token });
  const mine = (cookie) => fetch(`${base}/api/auth/email-confirmations/mine`, { method: 'POST', headers: cookie ? { cookie } : {} });
  const me = (cookie) => fetch(`${base}/api/auth/me`, { headers: { cookie } }).then((res) => res.json());
  const cookieOf = (res) => res.headers.get('set-cookie').split(';')[0];
  const tokenFromLastMail = () => sentMail().at(-1).link.slice(`${SITE_URL}/?confirm=`.length);
  const pendingOf = (callsign) => readRows(dbPath, `SELECT pending_email FROM users WHERE username = '${callsign}'`)[0].pending_email;

  afterEach(() => stopServer(server));

  describe('confirming an address', () => {
    beforeEach(boot);

    it('answers 200 with the callsign and address, and the session shows the address as confirmed', async () => {
      const cookie = cookieOf(await register(base));
      const res = await confirm(tokenFromLastMail());
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ callsign: 'K1ABC', email: 'op@example.com' });
      expect(await me(cookie)).toMatchObject({ callsign: 'K1ABC', email: 'op@example.com', pendingEmail: null });
    });

    it('stores the SHA-256 hex of the mailed token, expiring 24 hours after it was mailed', async () => {
      await register(base);
      const token = tokenFromLastMail();
      expect(readRows(dbPath, 'SELECT token_hash, user_id, address, expires_at, used_at FROM email_confirmations')).toEqual([{
        token_hash: createHash('sha256').update(token).digest('hex'),
        user_id: 1,
        address: 'op@example.com',
        expires_at: clock + DAY_MS,
        used_at: null,
      }]);
    });

    it('answers 400 invalid_token when the same token is used again', async () => {
      await register(base);
      const token = tokenFromLastMail();
      expect((await confirm(token)).status).toBe(200);
      const again = await confirm(token);
      expect(again.status).toBe(400);
      expect(await again.json()).toEqual({ error: 'invalid_token' });
    });

    it('answers 400 invalid_token for an unknown token and for a token that is not a string', async () => {
      await register(base);
      expect(await (await confirm('not-a-real-token')).json()).toEqual({ error: 'invalid_token' });
      expect((await confirm(42)).status).toBe(400);
    });

    it('answers 410 link_expired for a token 24 hours and 1 ms old, and leaves the address pending', async () => {
      await register(base);
      const token = tokenFromLastMail();
      clock += DAY_MS + 1;
      const res = await confirm(token);
      expect(res.status).toBe(410);
      expect(await res.json()).toEqual({ error: 'link_expired' });
      expect(pendingOf('K1ABC')).toBe('op@example.com');
    });

    it('answers 400 invalid_token when the token address is no longer the pending one', async () => {
      await register(base);
      execSql(dbPath, "UPDATE users SET pending_email = 'new@example.com' WHERE username = 'K1ABC'");
      const res = await confirm(tokenFromLastMail());
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_token' });
    });

    it('answers 409 email_taken when another account has confirmed the address, and leaves the address pending', async () => {
      await register(base);
      const k1Token = tokenFromLastMail();
      await register(base, { callsign: 'K2XYZ' });
      execSql(dbPath, "UPDATE users SET email = 'op@example.com', pending_email = NULL WHERE username = 'K2XYZ'");
      const res = await confirm(k1Token);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'email_taken' });
      expect(pendingOf('K1ABC')).toBe('op@example.com');
    });

    it('clears the pending copy on another account holding the address, and that account token stops working', async () => {
      await register(base);
      const k1Token = tokenFromLastMail();
      await register(base, { callsign: 'K2XYZ' });
      const k2Token = tokenFromLastMail();
      const res = await confirm(k2Token);
      expect(await res.json()).toEqual({ callsign: 'K2XYZ', email: 'op@example.com' });
      expect(pendingOf('K1ABC')).toBeNull();
      expect(await (await confirm(k1Token)).json()).toEqual({ error: 'invalid_token' });
    });

    it('retires the unused reset links mailed to a different address and keeps those mailed to this one', async () => {
      await register(base);
      execSql(dbPath, `INSERT INTO password_resets (token_hash, user_id, expires_at, address) VALUES
        ('reset-to-old-address', 1, ${clock + 3_600_000}, 'old@example.com'),
        ('reset-to-this-address', 1, ${clock + 3_600_000}, 'op@example.com')`);
      await confirm(tokenFromLastMail());
      expect(readRows(dbPath, 'SELECT token_hash, used_at FROM password_resets ORDER BY token_hash')).toEqual([
        { token_hash: 'reset-to-old-address', used_at: clock },
        { token_hash: 'reset-to-this-address', used_at: null },
      ]);
    });

    it('answers 415 to a confirmation POST that is not JSON', async () => {
      await register(base);
      const res = await post('/api/auth/email-confirmations', { token: tokenFromLastMail() }, { 'Content-Type': 'text/plain' });
      expect(res.status).toBe(415);
    });
  });

  describe('server log lines', () => {
    beforeEach(boot);

    it('names the callsign and address of a confirmed address, and never the token', async () => {
      await register(base);
      const token = tokenFromLastMail();
      await confirm(token);
      expect(logLines).toEqual(['email confirmation: confirmed K1ABC <op@example.com>']);
      expect(logLines.join('\n')).not.toContain(token);
    });

    it('names the callsign and address of an expired link', async () => {
      await register(base);
      const token = tokenFromLastMail();
      clock += DAY_MS + 1;
      await confirm(token);
      expect(logLines).toEqual(['email confirmation refused: link_expired for K1ABC <op@example.com>']);
    });

    it('logs an unknown or already used link without a callsign', async () => {
      await register(base);
      const token = tokenFromLastMail();
      await confirm(token);
      await confirm(token);
      expect(logLines.at(-1)).toBe('email confirmation refused: invalid_token (unknown or already used link)');
    });

    it('logs a resend from an old link and one from a signed-in account', async () => {
      const cookie = cookieOf(await register(base));
      await resend(tokenFromLastMail());
      await mine(cookie);
      expect(logLines).toEqual([
        'email confirmation resend: K1ABC <op@example.com> asked for a new link from an old one',
        'email confirmation resend: K1ABC <op@example.com> asked for a new link while signed in',
      ]);
    });
  });

  describe('resending a confirmation link from an old token', () => {
    beforeEach(boot);

    it('mails a fresh link to the pending address when the token has expired', async () => {
      await register(base);
      const expiredToken = tokenFromLastMail();
      clock += DAY_MS + 1;
      const res = await resend(expiredToken);
      expect(res.status).toBe(202);
      expect(sentMail()).toHaveLength(2);
      expect(sentMail()[1]).toMatchObject({ kind: 'confirmation', to: 'op@example.com' });
      expect(tokenFromLastMail()).not.toBe(expiredToken);
    });

    it('answers 202 and mails nothing for a token that does not exist', async () => {
      await register(base);
      const res = await resend('not-a-real-token');
      expect(res.status).toBe(202);
      expect(sentMail()).toHaveLength(1);
    });

    it('answers 202 and mails nothing when the token address is no longer pending', async () => {
      await register(base);
      const token = tokenFromLastMail();
      execSql(dbPath, "UPDATE users SET pending_email = 'new@example.com' WHERE username = 'K1ABC'");
      const res = await resend(token);
      expect(res.status).toBe(202);
      expect(sentMail()).toHaveLength(1);
    });
  });

  describe('requesting a confirmation mail for the signed-in account', () => {
    beforeEach(boot);

    it('answers 401 not_signed_in without a session, and mails nothing', async () => {
      await register(base);
      const res = await mine(undefined);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'not_signed_in' });
      expect(sentMail()).toHaveLength(1);
    });

    it('answers 202 and mails a link to the pending address', async () => {
      const cookie = cookieOf(await register(base));
      const res = await mine(cookie);
      expect(res.status).toBe(202);
      expect(sentMail()).toHaveLength(2);
      expect(sentMail()[1]).toMatchObject({ kind: 'confirmation', to: 'op@example.com' });
    });

    it('answers 409 no_pending_email once the address is confirmed', async () => {
      const cookie = cookieOf(await register(base));
      await confirm(tokenFromLastMail());
      const res = await mine(cookie);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'no_pending_email' });
    });

    it('answers 429 once a client address is over the per-minute limit', async () => {
      await stopServer(server);
      await boot({ passwordResetRateLimitPerMin: 2 });
      const cookie = cookieOf(await register(base));
      const statuses = [];
      for (let i = 0; i < 3; i += 1) statuses.push((await mine(cookie)).status);
      expect(statuses).toEqual([202, 202, 429]);
    });
  });
});

describe('server: per-client mail cap', () => {
  let server, base;
  afterEach(() => stopServer(server));

  it('skips the mail past the cap and answers the same', async () => {
    ({ server, base } = await startServer(tempDbPath(), { auth: fakeAuth({ mailCapPerClient: 1 }) }));
    const first = await register(base);
    const second = await register(base, { callsign: 'K2XYZ', email: 'other@example.com' });
    expect(second.status).toBe(first.status);
    expect(sentMail()).toHaveLength(1);
  });
});
