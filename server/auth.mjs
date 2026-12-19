// Owns accounts and sessions: the users, sessions and password_resets tables and the /api/auth/* routes.
// Responsibility: who is signed in and how the account was made. app.mjs only dispatches to handle().
import { createHash, randomBytes } from 'node:crypto';
import { cleanName } from './callsign.mjs';
import { hashPassword, passwordMatches } from './passwords.mjs';

export const SESSION_COOKIE_NAME = 'dd_session';
// 400 days, the longest lifetime browsers accept for a cookie.
const SESSION_COOKIE_MAX_AGE_SECONDS = 34560000;
const COOKIE_ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=Lax';
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 200;
const EMAIL_MAX_LENGTH = 254;
const EMAIL_SHAPE = /^[^@]+@[^@]+$/;
const DEFAULT_AUTH_RATE_LIMIT_PER_MIN = 10;
const DEFAULT_PASSWORD_RESET_RATE_LIMIT_PER_MIN = 5;
// A reset link works for one hour after it is issued.
const PASSWORD_RESET_LIFETIME_MS = 3_600_000;
const AUTH_PATH_PREFIX = '/api/auth/';
const CALLSIGN_STATUS_PATH = /^\/api\/auth\/callsigns\/([^/]*)$/;
const GOOGLE_INTENTS = ['register', 'sign-in'];
// Message prefix of the errors that googleIdToken.mjs throws for a token it rejects.
const REJECTED_GOOGLE_TOKEN_PREFIX = 'invalid google token:';

/** True when the verifier rejected the credential itself, as opposed to failing to check it. */
const isRejectedGoogleToken = (error) => error instanceof Error && error.message.startsWith(REJECTED_GOOGLE_TOKEN_PREFIX);

const sha256Hex = (text) => createHash('sha256').update(text).digest('hex');
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isCleanCallsign = (callsign) => callsign !== '' && cleanName(callsign) === callsign;
const isValidPassword = (password) => typeof password === 'string' && password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH;

/** The email trimmed and lowercased, or null when it is not a usable address by the design's rule. */
function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= EMAIL_MAX_LENGTH && EMAIL_SHAPE.test(email) ? email : null;
}

/** The value of the named cookie in a Cookie header, or null when absent. */
function cookieValue(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator !== -1 && part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return null;
}

const sessionCookie = (token) => `${SESSION_COOKIE_NAME}=${token}; ${COOKIE_ATTRIBUTES}; Max-Age=${SESSION_COOKIE_MAX_AGE_SECONDS}`;
const clearedSessionCookie = `${SESSION_COOKIE_NAME}=; Max-Age=0; ${COOKIE_ATTRIBUTES}`;

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ verifyGoogleIdToken: (idToken: string) => Promise<{ sub: string }>, sendPasswordResetMail: (to: string, link: string) => Promise<void>,
 *   siteUrl: string, authRateLimitPerMin?: number, passwordResetRateLimitPerMin?: number, now?: () => number }} auth
 *   the `auth` option of createApp; `now` returns epoch milliseconds and defaults to Date.now
 * @param {{ json: Function, send: Function, readBody: Function, clientIp: Function, rateLimiter: Function }} http
 *   helpers owned by createApp
 * @param {import('./sentry.mjs').SentryReporter | null} sentry receives failures of the Google verifier that are not rejected tokens
 * @returns {{ handle: (req: any, res: any, url: URL) => Promise<void> | null,
 *   sessionUser: (req: any) => { id: number, username: string } | null,
 *   registeredAt: (callsign: string) => number | null }}
 */
export function createAuth(db, auth, http, sentry) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      password_salt TEXT,
      email TEXT UNIQUE,
      google_sub TEXT UNIQUE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS password_resets (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );
  `);
  const clock = auth.now ?? Date.now;
  // Register and sign-in share one budget per client address.
  const attemptsLimited = http.rateLimiter(auth.authRateLimitPerMin ?? DEFAULT_AUTH_RATE_LIMIT_PER_MIN);
  const resetRequestsLimited = http.rateLimiter(auth.passwordResetRateLimitPerMin ?? DEFAULT_PASSWORD_RESET_RATE_LIMIT_PER_MIN);
  const resetCompletionsLimited = http.rateLimiter(auth.passwordResetRateLimitPerMin ?? DEFAULT_PASSWORD_RESET_RATE_LIMIT_PER_MIN);
  const sendPasswordResetMail = auth.sendPasswordResetMail;

  const findUserByUsername = db.prepare('SELECT id, username, password_hash, password_salt, email, created_at FROM users WHERE username = ?');
  const findUserByEmail = db.prepare('SELECT id, username, password_hash, password_salt, email, created_at FROM users WHERE email = ?');
  const insertPasswordReset = db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)');
  const findActivePasswordReset = db.prepare('SELECT user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?');
  const retireUserPasswordResets = db.prepare('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL');
  const setPasswordHash = db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?');
  const deleteUserSessions = db.prepare('DELETE FROM sessions WHERE user_id = ?');
  const setEmail = db.prepare('UPDATE users SET email = ? WHERE id = ?');
  const findUserByGoogleSub = db.prepare('SELECT id, username FROM users WHERE google_sub = ?');
  const insertGoogleUser = db.prepare('INSERT INTO users (username, google_sub, created_at) VALUES (?, ?, ?)');
  const insertPasswordUser = db.prepare('INSERT INTO users (username, password_hash, password_salt, email, created_at) VALUES (?, ?, ?, ?, ?)');
  const insertSession = db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)');
  const findSessionAccount = db.prepare(`SELECT users.id, users.username, users.password_hash, users.email
    FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ?`);
  const touchSession = db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?');
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');

  /** Creates a session for the user and returns its token. Only the token's hash is stored. */
  function createSession(userId, now) {
    const token = randomBytes(32).toString('base64url');
    insertSession.run(sha256Hex(token), userId, now, now);
    return token;
  }

  /** The account behind the request's session cookie, or null. Records the session as seen now. */
  function sessionAccount(req) {
    const token = cookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
    if (token === null || token === '') return null;
    const tokenHash = sha256Hex(token);
    const account = findSessionAccount.get(tokenHash);
    if (account === undefined) return null;
    touchSession.run(clock(), tokenHash);
    return account;
  }

  const sendJson = (res, status, body, headers = {}) => http.send(res, status, JSON.stringify(body),
    { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });

  /** Answers 415 and returns true unless the request body is declared as application/json. */
  function rejectNonJson(req, res) {
    const mediaType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (mediaType === 'application/json') return false;
    http.json(res, 415, { error: 'unsupported media type' });
    return true;
  }

  /** Answers 429 and returns true when this client address is over the budget of the limiter. */
  function rejectWhenLimited(limited, req, res) {
    if (!limited(http.clientIp(req), clock())) return false;
    http.json(res, 429, { error: 'rate limited' });
    return true;
  }

  /** The parsed JSON object in the request body, or null after answering 400. */
  async function readJsonObject(req, res) {
    let body;
    try {
      body = JSON.parse(await http.readBody(req));
    } catch (e) {
      http.json(res, e.status ?? 400, { error: 'bad request' });
      return null;
    }
    if (!isObject(body)) {
      http.json(res, 400, { error: 'bad request' });
      return null;
    }
    return body;
  }

  async function registerRoute(req, res) {
    if (rejectNonJson(req, res) || rejectWhenLimited(attemptsLimited, req, res)) return;
    const body = await readJsonObject(req, res);
    if (body === null) return;
    const callsign = typeof body.callsign === 'string' ? body.callsign : '';
    if (!isCleanCallsign(callsign)) return http.json(res, 400, { error: 'bad callsign' });
    if (!isValidPassword(body.password)) return http.json(res, 400, { error: 'bad_password' });
    const email = normalizeEmail(body.email);
    if (email === null) return http.json(res, 400, { error: 'bad_email' });

    const { hash, salt } = await hashPassword(body.password);
    // The uniqueness checks and the insert run in one synchronous step after the await, so no other request can claim the same callsign or email between them.
    if (findUserByUsername.get(callsign) !== undefined) return http.json(res, 409, { error: 'callsign_taken' });
    if (findUserByEmail.get(email) !== undefined) return http.json(res, 409, { error: 'email_taken' });
    const now = clock();
    const userId = Number(insertPasswordUser.run(callsign, hash, salt, email, now).lastInsertRowid);
    const token = createSession(userId, now);
    return sendJson(res, 201, { callsign }, { 'Set-Cookie': sessionCookie(token) });
  }

  async function signInRoute(req, res) {
    if (rejectNonJson(req, res) || rejectWhenLimited(attemptsLimited, req, res)) return;
    const body = await readJsonObject(req, res);
    if (body === null) return;
    // Unknown user, Google-only user and wrong password all take this branch and get the same answer.
    const user = typeof body.username === 'string' ? accountNamedBy(body.username) : undefined;
    const passwordOk = user !== undefined && user.password_hash !== null && typeof body.password === 'string'
      && await passwordMatches(body.password, user.password_hash, user.password_salt);
    if (!passwordOk) return http.json(res, 401, { error: 'bad_credentials' });
    const token = createSession(user.id, clock());
    return sendJson(res, 200, { callsign: user.username }, { 'Set-Cookie': sessionCookie(token) });
  }

  /** Creates a session for the user and answers with the callsign and the session cookie. */
  function answerSignedIn(res, status, userId, callsign) {
    const token = createSession(userId, clock());
    return sendJson(res, status, { callsign }, { 'Set-Cookie': sessionCookie(token) });
  }

  /**
   * Signs in the account whose Google sub matches the verified credential. With register intent and no such
   * account, creates one under the requested callsign. Sign-in intent with no such account answers 404.
   */
  async function googleRoute(req, res) {
    if (rejectNonJson(req, res) || rejectWhenLimited(attemptsLimited, req, res)) return;
    const body = await readJsonObject(req, res);
    if (body === null) return;
    if (typeof body.credential !== 'string' || !GOOGLE_INTENTS.includes(body.intent)) return http.json(res, 400, { error: 'bad request' });
    let sub;
    try {
      ({ sub } = await auth.verifyGoogleIdToken(body.credential));
    } catch (error) {
      if (isRejectedGoogleToken(error)) return http.json(res, 401, { error: 'bad_google_token' });
      // Any other failure is on the server side (for example Google's keys could not be fetched), so it is reported.
      console.error(error);
      sentry?.captureException(error);
      return http.json(res, 503, { error: 'google_unavailable' });
    }
    const existing = findUserByGoogleSub.get(sub);
    if (existing !== undefined) return answerSignedIn(res, 200, existing.id, existing.username);
    if (body.intent === 'sign-in') return http.json(res, 404, { error: 'no_account' });
    const callsign = typeof body.callsign === 'string' ? body.callsign : '';
    if (!isCleanCallsign(callsign)) return http.json(res, 400, { error: 'bad callsign' });
    // The check and the insert run in one synchronous step, so no other request can claim the callsign between them.
    if (findUserByUsername.get(callsign) !== undefined) return http.json(res, 409, { error: 'callsign_taken' });
    const userId = Number(insertGoogleUser.run(callsign, sub, clock()).lastInsertRowid);
    return answerSignedIn(res, 201, userId, callsign);
  }

  function signOutRoute(req, res) {
    const token = cookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
    if (token !== null && token !== '') deleteSession.run(sha256Hex(token));
    return http.send(res, 204, undefined, { 'Set-Cookie': clearedSessionCookie });
  }

  function meRoute(req, res) {
    const account = sessionAccount(req);
    if (account === null) return sendJson(res, 200, { callsign: null, method: null, email: null });
    return sendJson(res, 200, {
      callsign: account.username,
      method: account.password_hash !== null ? 'password' : 'google',
      email: account.email,
    });
  }

  /** The account a reset request names by callsign, or else by email, or undefined when neither matches. */
  function accountNamedBy(usernameOrEmail) {
    const byCallsign = findUserByUsername.get(cleanName(usernameOrEmail));
    if (byCallsign !== undefined) return byCallsign;
    const email = normalizeEmail(usernameOrEmail);
    return email === null ? undefined : findUserByEmail.get(email);
  }

  /** Mail failures are logged and reported. The caller never waits on the send, so a matched account does not answer slower. */
  async function deliverPasswordResetMail(email, link) {
    try {
      await sendPasswordResetMail(email, link);
    } catch (error) {
      console.error(error);
      sentry?.captureException(error);
    }
  }

  /** Stores a single-use token for the account, hashed, and sends its link. */
  function issuePasswordReset(account) {
    const token = randomBytes(32).toString('base64url');
    insertPasswordReset.run(sha256Hex(token), account.id, clock() + PASSWORD_RESET_LIFETIME_MS);
    deliverPasswordResetMail(account.email, `${auth.siteUrl}/?reset=${token}`);
  }

  async function passwordResetRequestRoute(req, res) {
    if (rejectNonJson(req, res) || rejectWhenLimited(resetRequestsLimited, req, res)) return;
    const body = await readJsonObject(req, res);
    if (body === null) return;
    if (typeof body.usernameOrEmail !== 'string') return http.json(res, 400, { error: 'bad request' });
    // The same answer whether or not an account matched. Google-only accounts have no password, so they get no link.
    const account = accountNamedBy(body.usernameOrEmail);
    if (account !== undefined && account.password_hash !== null) issuePasswordReset(account);
    return http.json(res, 202, { ok: true });
  }

  async function passwordResetRoute(req, res) {
    if (rejectNonJson(req, res) || rejectWhenLimited(resetCompletionsLimited, req, res)) return;
    const body = await readJsonObject(req, res);
    if (body === null) return;
    if (!isValidPassword(body.password)) return http.json(res, 400, { error: 'bad_password' });
    // An unknown or expired token is refused before the password is hashed, so a garbage request costs no scrypt.
    const tokenHash = typeof body.token === 'string' ? sha256Hex(body.token) : null;
    if (tokenHash === null || findActivePasswordReset.get(tokenHash, clock()) === undefined) return http.json(res, 400, { error: 'invalid_token' });
    const { hash, salt } = await hashPassword(body.password);
    // The token is checked again and the writes run in one synchronous step after the await, so a token cannot be used twice.
    const reset = findActivePasswordReset.get(tokenHash, clock());
    if (reset === undefined) return http.json(res, 400, { error: 'invalid_token' });
    setPasswordHash.run(hash, salt, reset.user_id);
    retireUserPasswordResets.run(clock(), reset.user_id);
    deleteUserSessions.run(reset.user_id);
    return http.send(res, 204, undefined);
  }

  async function emailChangeRoute(req, res) {
    const account = sessionAccount(req);
    if (account === null) return http.json(res, 401, { error: 'not_signed_in' });
    if (rejectNonJson(req, res)) return;
    const body = await readJsonObject(req, res);
    if (body === null) return;
    if (account.password_hash === null) return http.json(res, 409, { error: 'google_account' });
    const email = normalizeEmail(body.email);
    if (email === null) return http.json(res, 400, { error: 'bad_email' });
    const holder = findUserByEmail.get(email);
    if (holder !== undefined && holder.id !== account.id) return http.json(res, 409, { error: 'email_taken' });
    setEmail.run(email, account.id);
    // Links already mailed to the previous address stop working.
    retireUserPasswordResets.run(clock(), account.id);
    return http.send(res, 204, undefined);
  }

  function callsignStatusRoute(res, rawCallsign) {
    let callsign;
    try {
      callsign = decodeURIComponent(rawCallsign);
    } catch {
      return http.json(res, 400, { error: 'bad callsign' });
    }
    if (!isCleanCallsign(callsign)) return http.json(res, 400, { error: 'bad callsign' });
    return sendJson(res, 200, { registered: findUserByUsername.get(callsign) !== undefined });
  }

  const routes = new Map([
    ['/api/auth/me', { GET: meRoute }],
    ['/api/auth/register', { POST: registerRoute }],
    ['/api/auth/sign-in', { POST: signInRoute }],
    ['/api/auth/google', { POST: googleRoute }],
    ['/api/auth/sign-out', { POST: signOutRoute }],
    ['/api/auth/password-reset-requests', { POST: passwordResetRequestRoute }],
    ['/api/auth/password-resets', { POST: passwordResetRoute }],
    ['/api/auth/email', { PUT: emailChangeRoute }],
  ]);

  async function route(req, res, url) {
    const statusMatch = CALLSIGN_STATUS_PATH.exec(url.pathname);
    if (statusMatch !== null) {
      if (req.method !== 'GET') return http.json(res, 405, { error: 'method not allowed' });
      return callsignStatusRoute(res, statusMatch[1]);
    }
    const methods = routes.get(url.pathname);
    if (methods === undefined) return http.json(res, 404, { error: 'not found' });
    if (!Object.hasOwn(methods, req.method)) return http.json(res, 405, { error: 'method not allowed' });
    return methods[req.method](req, res);
  }

  /** Answers /api/auth/* requests. Returns null for any other path so the caller can route it. */
  function handle(req, res, url) {
    if (!url.pathname.startsWith(AUTH_PATH_PREFIX)) return null;
    return route(req, res, url);
  }

  /** The signed-in user for the request's session cookie, or null. */
  function sessionUser(req) {
    const account = sessionAccount(req);
    return account === null ? null : { id: account.id, username: account.username };
  }

  /** The created_at time (ms) of the account with this callsign, or null when none has it. */
  function registeredAt(callsign) {
    const user = findUserByUsername.get(callsign);
    return user === undefined ? null : user.created_at;
  }

  return { handle, sessionUser, registeredAt };
}
