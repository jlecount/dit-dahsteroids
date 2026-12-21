// Owns the email addresses of accounts: the pending_email and email_confirmations schema, the confirmation mail and link,
// the confirmation side effects on other accounts and on outstanding tokens, and the /api/auth/email-confirmations routes.
// Responsibility: which address an account has confirmed and which one it is waiting to confirm. Mail wording and
// transport stay in accountMail.mjs; the mail caps stay in sendAccountMail (auth.mjs); session and body helpers stay in auth.mjs.
import { randomBytes } from 'node:crypto';
import { sha256Hex } from './tokenHash.mjs';

// A confirmation link works for 24 hours after it is mailed.
const CONFIRMATION_LIFETIME_MS = 86_400_000;

/** Adds the column when the table does not have it yet. Returns true when the column was added. */
function addColumnIfMissing(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (columns.includes(column)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  return true;
}

/**
 * Applies the email schema changes. Runs in one transaction, so a failure leaves the schema as it was.
 * When users.pending_email is added, every address held before it becomes pending, since no address was confirmed by mail.
 */
function migrateEmailSchema(db) {
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS email_confirmations (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      address TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    )`);
    if (addColumnIfMissing(db, 'users', 'pending_email', 'TEXT')) {
      db.exec('UPDATE users SET pending_email = email, email = NULL WHERE email IS NOT NULL');
    }
    // Rows from before this column have NULL and keep their behavior.
    addColumnIfMissing(db, 'password_resets', 'address', 'TEXT');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const CONFIRMATION_PATH = '/api/auth/email-confirmations';

/**
 * @param {import('node:sqlite').DatabaseSync} db the users and password_resets tables must already exist
 * @param {{ clock: () => number, siteUrl: string, sendAccountMail: (kind: string, address: string, clientIp: string,
 *   sendMail: () => Promise<void> | void) => void, mailer: import('./accountMail.mjs').AccountMailer,
 *   http: { json: Function, clientIp: Function }, sessionAccount: (req: any) => ({ id: number, username: string,
 *   pending_email: string | null } | null), rejectNonJson: (req: any, res: any) => boolean,
 *   readJsonObject: (req: any, res: any) => Promise<object | null>, rejectWhenLimited: (limited: Function, req: any, res: any) => boolean,
 *   passwordResetCompletionsLimited: Function, passwordResetRequestsLimited: Function, log?: (line: string) => void }} deps
 *   log receives one server-side line per confirmation attempt or resend (it reaches `docker logs`), naming the callsign and
 *   address but never the token. It defaults to console.log.
 *   sendAccountMail is the cap-checked sender from auth.mjs; it runs sendMail only when the caps allow the mail.
 *   The request helpers and limiters are the ones auth.mjs uses for the reset routes.
 * @returns {{ issueConfirmation: (account: { id: number, username: string, pending_email: string }, clientIp: string) => void,
 *   confirmAddress: (userId: number, address: string) => void, retireConfirmations: (userId: number) => void,
 *   routes: Map<string, Record<string, Function>> }}
 */
export function createAccountEmails(db, {
  clock, siteUrl, sendAccountMail, mailer, http, sessionAccount, rejectNonJson, readJsonObject, rejectWhenLimited,
  passwordResetCompletionsLimited, passwordResetRequestsLimited, log = console.log,
}) {
  migrateEmailSchema(db);
  const insertConfirmation = db.prepare('INSERT INTO email_confirmations (token_hash, user_id, address, expires_at) VALUES (?, ?, ?, ?)');
  const setConfirmedAddress = db.prepare('UPDATE users SET email = ?, pending_email = NULL WHERE id = ?');
  const clearPendingAddressElsewhere = db.prepare('UPDATE users SET pending_email = NULL WHERE pending_email = ? AND id != ?');
  const retireUnusedConfirmations = db.prepare('UPDATE email_confirmations SET used_at = ? WHERE user_id = ? AND used_at IS NULL');
  const retireResetsToOtherAddresses = db.prepare('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL AND address != ?');
  const findConfirmationByTokenHash = db.prepare(`SELECT email_confirmations.user_id, email_confirmations.address, email_confirmations.expires_at,
    email_confirmations.used_at, users.username, users.pending_email
    FROM email_confirmations JOIN users ON users.id = email_confirmations.user_id WHERE email_confirmations.token_hash = ?`);
  const findOtherAccountWithConfirmedEmail = db.prepare('SELECT 1 FROM users WHERE email = ? AND id != ?');

  /** Mails a confirmation link for the account's pending address. The token is stored only when the mail caps allow the mail. */
  function issueConfirmation(account, clientIp) {
    const address = account.pending_email;
    sendAccountMail('confirmation', address, clientIp, () => {
      const token = randomBytes(32).toString('base64url');
      insertConfirmation.run(sha256Hex(token), account.id, address, clock() + CONFIRMATION_LIFETIME_MS);
      return mailer.sendConfirmation({ to: address, callsign: account.username, link: `${siteUrl}/?confirm=${token}` });
    });
  }

  /** Marks every unused confirmation link of the account as used. */
  function retireConfirmations(userId) {
    retireUnusedConfirmations.run(clock(), userId);
  }

  /**
   * Makes the address the account's confirmed email and clears the pending copy on other accounts. Also retires the
   * account's unused confirmation links and its unused reset links that were mailed to a different address.
   */
  function confirmAddress(userId, address) {
    db.exec('BEGIN');
    try {
      setConfirmedAddress.run(address, userId);
      clearPendingAddressElsewhere.run(address, userId);
      retireConfirmations(userId);
      retireResetsToOtherAddresses.run(clock(), userId, address);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  /** The unused confirmation link for the token, expired or not, or undefined when the token is not a string or matches none. */
  function unusedConfirmationFor(token) {
    if (typeof token !== 'string') return undefined;
    const link = findConfirmationByTokenHash.get(sha256Hex(token));
    return link === undefined || link.used_at !== null ? undefined : link;
  }

  // The checks and confirmAddress run in one synchronous step after the body is read, so no other request can change
  // the address or claim it between them.
  async function confirmRoute(req, res) {
    if (rejectNonJson(req, res) || rejectWhenLimited(passwordResetCompletionsLimited, req, res)) return;
    const body = await readJsonObject(req, res);
    if (body === null) return;
    const link = unusedConfirmationFor(body.token);
    if (link === undefined) {
      log('email confirmation refused: invalid_token (unknown or already used link)');
      return http.json(res, 400, { error: 'invalid_token' });
    }
    const who = `${link.username} <${link.address}>`;
    if (link.pending_email !== link.address) {
      log(`email confirmation refused: invalid_token for ${who} (address is no longer pending)`);
      return http.json(res, 400, { error: 'invalid_token' });
    }
    if (link.expires_at <= clock()) {
      log(`email confirmation refused: link_expired for ${who}`);
      return http.json(res, 410, { error: 'link_expired' });
    }
    if (findOtherAccountWithConfirmedEmail.get(link.address, link.user_id) !== undefined) {
      log(`email confirmation refused: email_taken for ${who}`);
      return http.json(res, 409, { error: 'email_taken' });
    }
    confirmAddress(link.user_id, link.address);
    log(`email confirmation: confirmed ${who}`);
    return http.json(res, 200, { callsign: link.username, email: link.address });
  }

  // Answers 202 whatever the token's state, so the answer does not reveal whether the token exists or is expired.
  async function resendRoute(req, res) {
    if (rejectNonJson(req, res) || rejectWhenLimited(passwordResetRequestsLimited, req, res)) return;
    const body = await readJsonObject(req, res);
    if (body === null) return;
    const link = unusedConfirmationFor(body.token);
    if (link === undefined || link.pending_email !== link.address) {
      log('email confirmation resend ignored: unknown, used or stale link');
    } else {
      log(`email confirmation resend: ${link.username} <${link.address}> asked for a new link from an old one`);
      issueConfirmation({ id: link.user_id, username: link.username, pending_email: link.address }, http.clientIp(req));
    }
    return http.json(res, 202, { ok: true });
  }

  function mineRoute(req, res) {
    if (rejectWhenLimited(passwordResetRequestsLimited, req, res)) return;
    const account = sessionAccount(req);
    if (account === null) return http.json(res, 401, { error: 'not_signed_in' });
    if (account.pending_email === null) return http.json(res, 409, { error: 'no_pending_email' });
    log(`email confirmation resend: ${account.username} <${account.pending_email}> asked for a new link while signed in`);
    issueConfirmation(account, http.clientIp(req));
    return http.json(res, 202, { ok: true });
  }

  const routes = new Map([
    [CONFIRMATION_PATH, { POST: confirmRoute }],
    [`${CONFIRMATION_PATH}/resend`, { POST: resendRoute }],
    [`${CONFIRMATION_PATH}/mine`, { POST: mineRoute }],
  ]);

  return { issueConfirmation, confirmAddress, retireConfirmations, routes };
}
