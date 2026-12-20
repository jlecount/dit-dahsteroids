import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.mjs';
import { fakeAuth } from './fixtures/authOptions.mjs';
import { createSentryReporter, envelopeDsn, parseSentryDsn, readSentryConfig } from '../server/sentry.mjs';
import { chunksFor, postChunkAt, stopServer, tempDbPath, withServer } from './fixtures/serverHarness.mjs';
import { sampleGameRecord } from './fixtures/gameRecord.ts';

const DSN = 'https://abc@o1.ingest.sentry.io/42';
const RELAY = 'http://relay:3000';
const RELEASE = '0.3.0';

// The post is the side effect under test, so it is replaced by a recorder that answers with a fixed status.
const recordingPost = (status = 200) => {
  const calls = [];
  const post = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status });
  };
  return { calls, post };
};
const reporterWith = (post) => createSentryReporter({ dsn: DSN, relayUrl: RELAY, release: RELEASE, post, relayTimeoutMs: 5000 });
// A stub Relay that accepts connections and never answers. Close it with `close`, which also drops the held sockets.
const neverAnsweringRelay = async () => {
  const relay = createServer(() => {});
  await new Promise((r) => relay.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${relay.address().port}`,
    close: () => new Promise((r) => { relay.closeAllConnections(); relay.close(r); }),
  };
};
// The third line of an envelope holds the event payload.
const eventOf = (call) => JSON.parse(call.init.body.split('\n')[2]);
const envelopeFor = (dsn) => `${JSON.stringify({ dsn })}\n${JSON.stringify({ type: 'event' })}\n{}`;
const postEnvelope = (base, envelope, ip = '7.7.7.7') => fetch(`${base}/api/sentry`, {
  method: 'POST', body: envelope, headers: { 'cf-connecting-ip': ip },
});

afterEach(() => vi.restoreAllMocks());

describe('parseSentryDsn', () => {
  it('accepts a DSN and rejects other strings', () => {
    expect(parseSentryDsn(DSN)).toEqual({ dsn: DSN, publicKey: 'abc', projectId: '42' });
    expect(() => parseSentryDsn('off')).toThrow('invalid SENTRY_DSN');
    expect(() => parseSentryDsn('https://o1.ingest.sentry.io/42')).toThrow('invalid SENTRY_DSN');
  });
});

describe('envelopeDsn', () => {
  it('reads the DSN from the first line and returns null when there is none', () => {
    expect(envelopeDsn(envelopeFor(DSN))).toBe(DSN);
    expect(envelopeDsn('{"event_id":"1"}\n{}')).toBeNull();
    expect(envelopeDsn('not json\n{}')).toBeNull();
  });
});

describe('readSentryConfig', () => {
  const relay = 'http://relay:3000';
  const issues = 'https://sentry.io/organizations/acme/issues/';

  it('requires SENTRY_DSN', () => {
    expect(() => readSentryConfig({})).toThrow('SENTRY_DSN is required; set a DSN or "off"');
    expect(() => readSentryConfig({ SENTRY_DSN: '' })).toThrow('SENTRY_DSN is required; set a DSN or "off"');
  });

  it('returns null when Sentry is off', () => {
    expect(readSentryConfig({ SENTRY_DSN: 'off' })).toBeNull();
  });

  it('returns the DSN, relay URL and issues URL when Sentry is on', () => {
    expect(readSentryConfig({ SENTRY_DSN: DSN, SENTRY_RELAY_URL: relay, SENTRY_ISSUES_URL: issues }))
      .toEqual({ dsn: DSN, relayUrl: relay, issuesUrl: issues });
  });

  it('rejects an invalid DSN', () => {
    expect(() => readSentryConfig({ SENTRY_DSN: 'nope', SENTRY_RELAY_URL: relay, SENTRY_ISSUES_URL: issues }))
      .toThrow('invalid SENTRY_DSN');
  });

  it('requires SENTRY_RELAY_URL to be an http or https URL', () => {
    const env = { SENTRY_DSN: DSN, SENTRY_ISSUES_URL: issues };
    expect(() => readSentryConfig(env)).toThrow('SENTRY_RELAY_URL is required when Sentry is on');
    expect(() => readSentryConfig({ ...env, SENTRY_RELAY_URL: 'relay:3000' })).toThrow('SENTRY_RELAY_URL must be an http or https URL');
  });

  it('requires SENTRY_ISSUES_URL to be an https URL', () => {
    const env = { SENTRY_DSN: DSN, SENTRY_RELAY_URL: relay };
    expect(() => readSentryConfig(env)).toThrow('SENTRY_ISSUES_URL is required when Sentry is on');
    expect(() => readSentryConfig({ ...env, SENTRY_ISSUES_URL: 'http://sentry.io/issues/' })).toThrow('SENTRY_ISSUES_URL must be an https URL');
    expect(() => readSentryConfig({ ...env, SENTRY_ISSUES_URL: 'not a url' })).toThrow('SENTRY_ISSUES_URL must be an https URL');
  });
});

describe('createSentryReporter', () => {
  it('captureException posts one envelope to Relay', () => {
    const { calls, post } = recordingPost();
    reporterWith(post).captureException(new Error('boom'));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://relay:3000/api/42/envelope/');
    expect(calls[0].init.headers['X-Sentry-Auth']).toContain('sentry_key=abc');
    expect(calls[0].init.headers['Content-Type']).toBe('application/x-sentry-envelope');
    expect(eventOf(calls[0])).toMatchObject({
      level: 'error', release: RELEASE, exception: { values: [{ value: 'boom' }] },
    });
  });

  it('captureException appends the error cause to the exception value', () => {
    const { calls, post } = recordingPost();
    const cause = Object.assign(new Error('getaddrinfo ENOTFOUND www.googleapis.com'), { code: 'ENOTFOUND' });
    reporterWith(post).captureException(new TypeError('fetch failed', { cause }));
    expect(eventOf(calls[0]).exception.values[0]).toMatchObject({
      type: 'TypeError',
      value: 'fetch failed (cause: ENOTFOUND getaddrinfo ENOTFOUND www.googleapis.com)',
    });
  });

  it('captureException appends a non-Error cause as text', () => {
    const { calls, post } = recordingPost();
    reporterWith(post).captureException(new Error('outer', { cause: 'inner reason' }));
    expect(eventOf(calls[0]).exception.values[0].value).toBe('outer (cause: inner reason)');
  });

  it('throws when relayTimeoutMs is not a positive number', () => {
    const { post } = recordingPost();
    expect(() => createSentryReporter({ dsn: DSN, relayUrl: RELAY, release: RELEASE, post })).toThrow('relayTimeoutMs must be a positive number');
  });

  it('captureMessage posts a message event with the given level', () => {
    const { calls, post } = recordingPost();
    reporterWith(post).captureMessage('score mismatch for game g1', 'warning');
    expect(eventOf(calls[0])).toMatchObject({ level: 'warning', message: 'score mismatch for game g1', release: RELEASE });
  });

  it('captureException does not throw when post rejects', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sentry = reporterWith(async () => { throw new Error('relay down'); });
    expect(() => sentry.captureException(new Error('x'))).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    expect(errors).toHaveBeenCalledWith(expect.stringMatching(/^sentry: /));
  });
});

describe('server: Sentry routes', () => {
  it('GET /api/client-config returns the DSN and release', async () => {
    const { post } = recordingPost();
    await withServer({ sentry: reporterWith(post) }, async ({ base }) => {
      expect(await (await fetch(`${base}/api/client-config`)).json()).toEqual({ sentryDsn: DSN, release: RELEASE, googleClientId: 'test-client-id.apps.googleusercontent.com' });
    });
  });

  it('GET /api/client-config returns the Google client ID from the auth options', async () => {
    await withServer({ sentry: null, auth: fakeAuth({ googleClientId: 'other-id.apps.googleusercontent.com' }) }, async ({ base }) => {
      expect((await (await fetch(`${base}/api/client-config`)).json()).googleClientId).toBe('other-id.apps.googleusercontent.com');
    });
  });

  it('GET /api/client-config returns nulls when Sentry is off', async () => {
    await withServer({ sentry: null }, async ({ base }) => {
      expect(await (await fetch(`${base}/api/client-config`)).json()).toEqual({ sentryDsn: null, release: null, googleClientId: 'test-client-id.apps.googleusercontent.com' });
    });
  });

  it('POST /api/sentry forwards an envelope for the configured DSN', async () => {
    const { calls, post } = recordingPost();
    const envelope = envelopeFor(DSN);
    await withServer({ sentry: reporterWith(post) }, async ({ base }) => {
      const res = await postEnvelope(base, envelope);
      expect(res.status).toBe(200);
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].init.body).toBe(envelope);
  });

  it('POST /api/sentry rejects an envelope for another DSN', async () => {
    const { calls, post } = recordingPost();
    await withServer({ sentry: reporterWith(post) }, async ({ base }) => {
      const res = await postEnvelope(base, envelopeFor('https://abc@o1.ingest.sentry.io/99'));
      expect(res.status).toBe(400);
    });
    expect(calls).toHaveLength(0);
  });

  it('POST /api/sentry returns 503 when Sentry is off', async () => {
    await withServer({ sentry: null }, async ({ base }) => {
      expect((await postEnvelope(base, envelopeFor(DSN))).status).toBe(503);
    });
  });

  it('POST /api/sentry returns 502 when Relay cannot be reached', async () => {
    const sentry = reporterWith(async () => { throw new Error('ECONNREFUSED'); });
    await withServer({ sentry }, async ({ base }) => {
      expect((await postEnvelope(base, envelopeFor(DSN))).status).toBe(502);
    });
  });

  it('POST /api/sentry returns 502 when Relay does not answer within the timeout', async () => {
    const relay = await neverAnsweringRelay();
    try {
      const sentry = createSentryReporter({ dsn: DSN, relayUrl: relay.url, release: RELEASE, post: fetch, relayTimeoutMs: 100 });
      await withServer({ sentry }, async ({ base }) => {
        const started = Date.now();
        expect((await postEnvelope(base, envelopeFor(DSN))).status).toBe(502);
        expect(Date.now() - started).toBeLessThan(5000);
      });
    } finally {
      await relay.close();
    }
  });

  it('POST /api/sentry has its own rate limit bucket', async () => {
    const { calls, post } = recordingPost();
    const ip = '5.5.5.5';
    await withServer({ sentry: reporterWith(post), rateLimitPerMin: 2 }, async ({ base }) => {
      const statuses = [];
      for (let i = 0; i < 3; i++) statuses.push((await postEnvelope(base, envelopeFor(DSN), ip)).status);
      expect(statuses).toEqual([200, 200, 429]);
      expect((await postChunkAt(base, ip, chunksFor(sampleGameRecord())[0])).status).toBe(201);
    });
    expect(calls).toHaveLength(2);
  });

  it('a request handler error is reported to Sentry', async () => {
    const { calls, post } = recordingPost();
    const emptyDist = mkdtempSync(join(tmpdir(), 'dd-sentry-dist-'));
    const server = createApp({
      dbPath: tempDbPath(), distDir: emptyDist, trustProxy: true, sentry: reporterWith(post), sentryIssuesUrl: null, auth: fakeAuth(),
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/admin`);
      expect(res.status).toBe(500);
    } finally {
      await stopServer(server);
    }
    expect(calls).toHaveLength(1);
    expect(eventOf(calls[0]).exception.values[0].value).toMatch(/admin\.html/);
  });

  it('admin stats link to the configured issues URL', async () => {
    const issues = 'https://sentry.io/organizations/acme/issues/';
    await withServer({ sentryIssuesUrl: issues }, async ({ base }) => {
      const stats = await (await fetch(`${base}/admin/api/stats?tz=UTC`)).json();
      expect(stats.sentryIssuesUrl).toBe(issues);
    });
  });
});

describe('createApp Sentry options', () => {
  it('throws when sentry is not given', () => {
    expect(() => createApp({ dbPath: tempDbPath(), distDir: '/nonexistent', sentryIssuesUrl: null, auth: fakeAuth() }))
      .toThrow('createApp: sentry must be a reporter or null');
  });

  it('throws when sentryIssuesUrl is not given', () => {
    expect(() => createApp({ dbPath: tempDbPath(), distDir: '/nonexistent', sentry: null, auth: fakeAuth() }))
      .toThrow('createApp: sentryIssuesUrl must be a string or null');
  });
});
