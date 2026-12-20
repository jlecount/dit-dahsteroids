// Error reporting to Sentry through a Relay container in proxy mode. No SDK: each server event is one envelope
// with an event item, posted to Relay. Owns the DSN and envelope formats, the Relay target, and the rules for the
// SENTRY_* environment variables. Does not decide which errors are reported; app.mjs calls captureException and
// captureMessage at those points.
import { randomUUID } from 'node:crypto';

const DSN_PATTERN = /^https?:\/\/([^@/\s]+)@([^/\s]+)\/(\d+)$/;

/** @returns {{ dsn: string, publicKey: string, projectId: string }} */
export function parseSentryDsn(dsn) {
  const match = typeof dsn === 'string' ? DSN_PATTERN.exec(dsn) : null;
  if (match === null) throw new Error('invalid SENTRY_DSN');
  return { dsn, publicKey: match[1], projectId: match[3] };
}

/** The `dsn` field of an envelope's first line, or null when the line is not JSON or has no DSN. */
export function envelopeDsn(envelope) {
  const newline = envelope.indexOf('\n');
  const headerLine = newline === -1 ? envelope : envelope.slice(0, newline);
  try {
    const header = JSON.parse(headerLine);
    return typeof header?.dsn === 'string' ? header.dsn : null;
  } catch {
    return null;
  }
}

/** How long the server waits for Relay to answer one posted envelope before it gives up on that post. */
export const RELAY_POST_TIMEOUT_MS = 5000;

/**
 * Builds the reporter the server uses to send events to Relay and to forward browser envelopes.
 * `post(url, init)` resolves to a Response; production passes `fetch`. A post that has not been answered
 * within `relayTimeoutMs` is aborted and rejects.
 * captureException and captureMessage never throw and do not wait for Relay. A failed delivery is logged.
 */
export function createSentryReporter({ dsn, relayUrl, release, post, relayTimeoutMs }) {
  if (!(Number.isFinite(relayTimeoutMs) && relayTimeoutMs > 0)) throw new Error('relayTimeoutMs must be a positive number');
  const { publicKey, projectId } = parseSentryDsn(dsn);
  const envelopeUrl = `${relayUrl.replace(/\/+$/, '')}/api/${projectId}/envelope/`;
  const headers = {
    'Content-Type': 'application/x-sentry-envelope',
    'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${publicKey}, sentry_client=dit-dahsteroids/${release}`,
  };

  /**
   * Posts an envelope to Relay and resolves to Relay's status. Rejects when Relay cannot be reached or does not
   * answer within relayTimeoutMs. The response body is read to the end so the connection is released.
   */
  async function forward(envelope) {
    const response = await post(envelopeUrl, {
      method: 'POST', headers, body: envelope, signal: AbortSignal.timeout(relayTimeoutMs),
    });
    await response.arrayBuffer();
    return response.status;
  }

  const envelopeFor = (event) => [
    JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString(), dsn }),
    JSON.stringify({ type: 'event' }),
    JSON.stringify(event),
  ].join('\n');

  const baseEvent = (level) => ({
    event_id: randomUUID().replace(/-/g, ''),
    timestamp: new Date().toISOString(),
    platform: 'node',
    level,
    release,
  });

  async function report(buildEvent) {
    const status = await forward(envelopeFor(buildEvent()));
    if (status < 200 || status > 299) console.error(`sentry: relay answered ${status}`);
  }

  // The event is built and posted inside an async function, so a failure at either step becomes a logged rejection.
  const deliver = (buildEvent) => {
    report(buildEvent).catch((e) => console.error(`sentry: delivery failed: ${e?.message ?? e}`));
  };

  return {
    dsn,
    release,
    captureException(error, extra = {}) {
      deliver(() => {
        const isError = error instanceof Error;
        const stack = isError && typeof error.stack === 'string' ? { stack: error.stack } : {};
        return {
          ...baseEvent('error'),
          exception: { values: [{ type: isError ? error.name : 'Error', value: exceptionValue(error) }] },
          extra: { ...stack, ...extra },
        };
      });
    },
    captureMessage(message, level) {
      deliver(() => ({ ...baseEvent(level), message, extra: {} }));
    },
    forward,
  };
}

/** The error's message, followed by its cause when it has one (fetch reports "fetch failed" and puts the reason there). */
function exceptionValue(error) {
  if (!(error instanceof Error)) return String(error);
  if (error.cause === undefined) return error.message;
  const { cause } = error;
  const causeText = cause instanceof Error ? [cause.code, cause.message].filter(Boolean).join(' ') : String(cause);
  return `${error.message} (cause: ${causeText})`;
}

const requireEnv = (env, name) => {
  if (!env[name]) throw new Error(`${name} is required when Sentry is on`);
  return env[name];
};

/** Returns the value when it parses as a URL with one of `protocols`; throws otherwise. */
function checkedUrl(value, name, protocols, described) {
  let parsed = null;
  try { parsed = new URL(value); } catch { parsed = null; }
  if (parsed === null || !protocols.includes(parsed.protocol)) throw new Error(`${name} must be ${described}`);
  return value;
}

/**
 * Reads the Sentry settings from the environment. Returns null when SENTRY_DSN is "off".
 * Throws when SENTRY_DSN is missing or empty, and when any setting needed for Sentry to be on is missing or invalid.
 * @returns {{ dsn: string, relayUrl: string, issuesUrl: string } | null}
 */
export function readSentryConfig(env) {
  if (!env.SENTRY_DSN) throw new Error('SENTRY_DSN is required; set a DSN or "off"');
  if (env.SENTRY_DSN === 'off') return null;
  const { dsn } = parseSentryDsn(env.SENTRY_DSN);
  const relayUrl = checkedUrl(requireEnv(env, 'SENTRY_RELAY_URL'), 'SENTRY_RELAY_URL', ['http:', 'https:'], 'an http or https URL');
  const issuesUrl = checkedUrl(requireEnv(env, 'SENTRY_ISSUES_URL'), 'SENTRY_ISSUES_URL', ['https:'], 'an https URL');
  return { dsn, relayUrl, issuesUrl };
}
