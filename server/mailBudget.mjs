// Owns the outbound account mail caps: the sent_mail table and the decision whether one more mail may go out.
// Responsibility: counting mails per address and per client address over the last 24 hours, and recording the mails allowed.
// Does not send mail, build links or log; auth.mjs decides what a refusal means for the request.

const DAY_MS = 86_400_000;

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ perAddress: Record<string, number>, perClient: number }} caps the limit for each mail kind to one address, and
 *   the limit for all kinds from one client address; both count mails from the last 24 hours
 * @param {() => number} clock returns epoch milliseconds
 * @returns {{ tryRecord: (kind: string, address: string, clientIp: string) => boolean }} tryRecord returns true and records
 *   the mail when both caps allow it, and returns false and records nothing otherwise
 */
export function createMailBudget(db, caps, clock) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sent_mail (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL,
      address TEXT NOT NULL,
      client_ip TEXT,
      sent_at INTEGER NOT NULL
    );
  `);
  const countForAddress = db.prepare('SELECT COUNT(*) AS n FROM sent_mail WHERE kind = ? AND address = ? AND sent_at >= ?');
  const countForClient = db.prepare('SELECT COUNT(*) AS n FROM sent_mail WHERE client_ip = ? AND sent_at >= ?');
  const deleteBefore = db.prepare('DELETE FROM sent_mail WHERE sent_at < ?');
  const insertMail = db.prepare('INSERT INTO sent_mail (kind, address, client_ip, sent_at) VALUES (?, ?, ?, ?)');

  return {
    tryRecord(kind, address, clientIp) {
      const addressLimit = caps.perAddress[kind];
      if (addressLimit === undefined) throw new Error(`unknown mail kind: ${kind}`);
      const now = clock();
      const windowStart = now - DAY_MS;
      if (countForAddress.get(kind, address, windowStart).n >= addressLimit) return false;
      if (countForClient.get(clientIp, windowStart).n >= caps.perClient) return false;
      deleteBefore.run(windowStart);
      insertMail.run(kind, address, clientIp, now);
      return true;
    },
  };
}
