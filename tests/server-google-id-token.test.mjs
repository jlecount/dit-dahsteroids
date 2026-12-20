import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { createGoogleIdTokenVerifier, fetchGoogleSigningKeys } from '../server/googleIdToken.mjs';

const CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
const KEY_ID = 'test-key-1';
const MAX_AGE_SECONDS = 300;
const NOW_MS = 1_800_000_000_000;

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid: KEY_ID, alg: 'RS256', use: 'sig' };

const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function signJwt(header, payload, key) {
  const signingInput = `${base64url(header)}.${base64url(payload)}`;
  const signature = sign('sha256', Buffer.from(signingInput), key).toString('base64url');
  return `${signingInput}.${signature}`;
}

const validPayload = (overrides = {}) => ({
  iss: 'https://accounts.google.com',
  aud: CLIENT_ID,
  sub: 'google-sub-1',
  exp: NOW_MS / 1000 + 3600,
  ...overrides,
});

const tokenWith = (payload, { header = {}, key = privateKey } = {}) =>
  signJwt({ alg: 'RS256', kid: KEY_ID, typ: 'JWT', ...header }, payload, key);

/** A key fetcher that counts its calls and serves the given keys with the given max age. */
function countingKeyFetcher(keys = [publicJwk], maxAgeSeconds = MAX_AGE_SECONDS) {
  const fetcher = async () => {
    fetcher.calls += 1;
    return { keys, maxAgeSeconds };
  };
  fetcher.calls = 0;
  return fetcher;
}

const verifierWith = ({ fetchKeys = countingKeyFetcher(), now = () => NOW_MS } = {}) =>
  createGoogleIdTokenVerifier({ clientId: CLIENT_ID, fetchKeys, now });

describe('google id token verifier', () => {
  it('returns the sub of a correctly signed, unexpired token for this client', async () => {
    const verify = verifierWith();
    expect(await verify(tokenWith(validPayload()))).toEqual({ sub: 'google-sub-1' });
  });

  it('accepts the bare accounts.google.com issuer', async () => {
    const verify = verifierWith();
    expect(await verify(tokenWith(validPayload({ iss: 'accounts.google.com' })))).toEqual({ sub: 'google-sub-1' });
  });

  it('rejects a token issued for another client', async () => {
    const verify = verifierWith();
    await expect(verify(tokenWith(validPayload({ aud: 'someone-else.apps.googleusercontent.com' }))))
      .rejects.toThrow('invalid google token: audience');
  });

  it('rejects a token from another issuer', async () => {
    const verify = verifierWith();
    await expect(verify(tokenWith(validPayload({ iss: 'https://evil.example.com' }))))
      .rejects.toThrow('invalid google token: issuer');
  });

  it('rejects an expired token', async () => {
    const verify = verifierWith();
    await expect(verify(tokenWith(validPayload({ exp: NOW_MS / 1000 - 1 }))))
      .rejects.toThrow('invalid google token: expired');
  });

  it('rejects a token whose payload was changed after signing', async () => {
    const verify = verifierWith();
    const [header, , signature] = tokenWith(validPayload()).split('.');
    const tampered = `${header}.${base64url(validPayload({ sub: 'google-sub-2' }))}.${signature}`;
    await expect(verify(tampered)).rejects.toThrow('invalid google token: signature');
  });

  it('rejects a token signed by a key other than the published one for its kid', async () => {
    const verify = verifierWith();
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    await expect(verify(tokenWith(validPayload(), { key: other.privateKey })))
      .rejects.toThrow('invalid google token: signature');
  });

  it('rejects a token whose kid is not among the published keys', async () => {
    const verify = verifierWith();
    await expect(verify(tokenWith(validPayload(), { header: { kid: 'unknown-key' } })))
      .rejects.toThrow('invalid google token: unknown key');
  });

  it('rejects a token that is not a three-part JWT', async () => {
    const verify = verifierWith();
    await expect(verify('not-a-jwt')).rejects.toThrow('invalid google token: malformed');
  });

  it('fetches keys once for verifications within maxAgeSeconds and again after it', async () => {
    let nowMs = NOW_MS;
    const fetchKeys = countingKeyFetcher();
    const verify = verifierWith({ fetchKeys, now: () => nowMs });

    await verify(tokenWith(validPayload()));
    nowMs += 1000;
    await verify(tokenWith(validPayload()));
    expect(fetchKeys.calls).toBe(1);

    nowMs += MAX_AGE_SECONDS * 1000;
    await verify(tokenWith(validPayload()));
    expect(fetchKeys.calls).toBe(2);
  });

  it('refetches keys once when a token names an unknown kid, then rejects it', async () => {
    const fetchKeys = countingKeyFetcher();
    const verify = verifierWith({ fetchKeys });
    await verify(tokenWith(validPayload()));
    await expect(verify(tokenWith(validPayload(), { header: { kid: 'unknown-key' } })))
      .rejects.toThrow('invalid google token: unknown key');
    expect(fetchKeys.calls).toBe(2);
  });

  it('accepts a token once the key set has rotated and a new kid is published', async () => {
    const rotated = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const rotatedJwk = { ...rotated.publicKey.export({ format: 'jwk' }), kid: 'rotated-key', alg: 'RS256', use: 'sig' };
    let keys = [publicJwk];
    const fetchKeys = async () => ({ keys, maxAgeSeconds: MAX_AGE_SECONDS });
    const verify = verifierWith({ fetchKeys });
    await verify(tokenWith(validPayload()));
    keys = [rotatedJwk];
    const token = tokenWith(validPayload(), { header: { kid: 'rotated-key' }, key: rotated.privateKey });
    expect(await verify(token)).toEqual({ sub: 'google-sub-1' });
  });
});

describe('fetchGoogleSigningKeys', () => {
  /** Serves `body` with `cacheControl` at /keys on a local port, and records each requested path. */
  async function withKeysServer({ body, cacheControl }, run) {
    const paths = [];
    const server = createServer((req, res) => {
      paths.push(req.url);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': cacheControl });
      res.end(JSON.stringify(body));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      await run(`http://127.0.0.1:${server.address().port}/keys`, paths);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  it('reads the keys and their max-age from the given URL', async () => {
    await withKeysServer({ body: { keys: [publicJwk] }, cacheControl: 'public, max-age=19567, must-revalidate' }, async (url, paths) => {
      expect(await fetchGoogleSigningKeys(url)).toEqual({ keys: [publicJwk], maxAgeSeconds: 19567 });
      expect(paths).toEqual(['/keys']);
    });
  });

  it('throws when the response has no max-age', async () => {
    await withKeysServer({ body: { keys: [publicJwk] }, cacheControl: 'no-cache' }, async (url) => {
      await expect(fetchGoogleSigningKeys(url)).rejects.toThrow('google signing keys response has no max-age in Cache-Control');
    });
  });
});
