// Verifies Google ID tokens (RS256 JWTs) and fetches Google's signing keys.
// Responsibility: deciding whether a Google credential names a Google account for this client, and returning its sub.
// Does not decide what the sub means for accounts; auth.mjs does that.
import { createPublicKey, verify } from 'node:crypto';

export const GOOGLE_SIGNING_KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ACCEPTED_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const SIGNING_ALGORITHM = 'RS256';
const MAX_AGE_PATTERN = /(?:^|,)\s*max-age=(\d+)/i;

/**
 * @typedef {{ keys: JsonWebKey[], maxAgeSeconds: number }} GoogleSigningKeys
 * @typedef {{ kid?: string, alg?: string }} JwtHeader
 */

const fail = (reason) => new Error(`invalid google token: ${reason}`);

/** The decoded JSON object in one base64url segment of a JWT, or throws on malformed input. */
function decodeSegment(segment) {
  let value;
  try {
    value = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    throw fail('malformed');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw fail('malformed');
  return value;
}

/** The three parts of a compact JWT, decoded, with the exact signed text. Throws when the token is not three segments. */
function parseJwt(idToken) {
  const parts = typeof idToken === 'string' ? idToken.split('.') : [];
  if (parts.length !== 3 || parts.some((part) => part === '')) throw fail('malformed');
  const [headerSegment, payloadSegment, signatureSegment] = parts;
  return {
    header: decodeSegment(headerSegment),
    payload: decodeSegment(payloadSegment),
    signingInput: Buffer.from(`${headerSegment}.${payloadSegment}`),
    signature: Buffer.from(signatureSegment, 'base64url'),
  };
}

/**
 * @param {{ clientId: string, fetchKeys: () => Promise<GoogleSigningKeys>, now: () => number }} options
 *   fetchKeys returns Google's current signing keys and how long they may be cached; now returns epoch milliseconds.
 * @returns {(idToken: string) => Promise<{ sub: string }>} resolves with the Google account id, or rejects with
 *   Error('invalid google token: <reason>') for any token that fails verification
 */
export function createGoogleIdTokenVerifier({ clientId, fetchKeys, now }) {
  let cachedKeys = null;
  let cachedUntilMs = 0;

  /** Fetches the key set and records when it must be refreshed. */
  async function refreshKeys() {
    const fetched = await fetchKeys();
    cachedKeys = fetched.keys;
    cachedUntilMs = now() + fetched.maxAgeSeconds * 1000;
  }

  /** The published key with this kid, from the cache, refetched once when the cache is stale or lacks the kid. */
  async function signingKeyFor(kid) {
    const stale = cachedKeys === null || now() >= cachedUntilMs;
    if (stale) await refreshKeys();
    let jwk = cachedKeys.find((key) => key.kid === kid);
    if (jwk === undefined && !stale) {
      await refreshKeys();
      jwk = cachedKeys.find((key) => key.kid === kid);
    }
    if (jwk === undefined) throw fail('unknown key');
    return createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: 'jwk' });
  }

  /** Throws unless the header names RS256 and a key that Google publishes. */
  async function verifiedSignature(parsed) {
    const header = /** @type {JwtHeader} */ (parsed.header);
    if (header.alg !== SIGNING_ALGORITHM) throw fail('algorithm');
    const key = await signingKeyFor(header.kid);
    if (!verify('sha256', parsed.signingInput, key, parsed.signature)) throw fail('signature');
  }

  /** @returns {Promise<{ sub: string }>} */
  return async function verifyGoogleIdToken(idToken) {
    const parsed = parseJwt(idToken);
    await verifiedSignature(parsed);
    const { payload } = parsed;
    if (payload.aud !== clientId) throw fail('audience');
    if (!ACCEPTED_ISSUERS.includes(payload.iss)) throw fail('issuer');
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= now()) throw fail('expired');
    if (typeof payload.sub !== 'string' || payload.sub === '') throw fail('subject');
    return { sub: payload.sub };
  };
}

/**
 * Fetches Google's signing keys. The cache lifetime is the max-age directive of the response's Cache-Control header.
 * @returns {Promise<GoogleSigningKeys>}
 */
export async function fetchGoogleSigningKeys() {
  const response = await fetch(GOOGLE_SIGNING_KEYS_URL);
  if (!response.ok) throw new Error(`google signing keys request failed: HTTP ${response.status}`);
  const match = MAX_AGE_PATTERN.exec(response.headers.get('cache-control') ?? '');
  if (match === null) throw new Error('google signing keys response has no max-age in Cache-Control');
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw new Error('google signing keys response has no keys array');
  return { keys: body.keys, maxAgeSeconds: Number(match[1]) };
}
