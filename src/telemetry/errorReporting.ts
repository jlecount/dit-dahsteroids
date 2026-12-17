// Browser error reporting to Sentry through the server's /api/sentry tunnel. Owns the decision to turn Sentry on
// from /api/client-config and the options passed to Sentry.init. Reports errors and unhandled rejections only.
import { init as initSentry } from '@sentry/browser';

/** The Sentry.init options this module sets. Any other option keeps the SDK default. */
export type BrowserOptionsSubset = {
  dsn: string;
  release: string;
  tunnel: './api/sentry';
  sendDefaultPii: false;
  tracesSampleRate: 0;
  integrations: <Integration extends { name: string }>(defaults: Integration[]) => Integration[];
};

export type ErrorReportingDeps = {
  fetchConfig: () => Promise<{ ok: boolean; json(): Promise<unknown> }>;
  init: (options: BrowserOptionsSubset) => void;
  warn: (message: string) => void;
};

/** Removes the per-page-load session that @sentry/browser adds by default, so only errors and rejections are sent. */
function withoutBrowserSessions<Integration extends { name: string }>(defaults: Integration[]): Integration[] {
  return defaults.filter((integration) => integration.name !== 'BrowserSession');
}

type ClientConfig = { sentryDsn: string | null; release: string | null };

const CONFIG_WARNING = 'Error reporting is off: /api/client-config could not be read.';
const SHAPE_WARNING = 'Error reporting is off: /api/client-config has an unexpected shape.';

/** Returns the config when the body has the shape the server sends, or null when it does not. */
function parseClientConfig(body: unknown): ClientConfig | null {
  if (typeof body !== 'object' || body === null) return null;
  const { sentryDsn, release } = body as Record<string, unknown>;
  if (sentryDsn === null) return { sentryDsn: null, release: null };
  if (typeof sentryDsn !== 'string' || sentryDsn === '') return null;
  if (typeof release !== 'string') return null;
  return { sentryDsn, release };
}

/**
 * Reads /api/client-config and initialises Sentry when the server gives a DSN. Resolves 'off' without
 * initialising when the server says Sentry is off or when the config cannot be used, and warns once in the
 * failure cases. Resolves 'on' after Sentry.init has run.
 */
export async function startErrorReporting(deps: ErrorReportingDeps): Promise<'on' | 'off'> {
  let config: ClientConfig | null;
  try {
    const response = await deps.fetchConfig();
    if (!response.ok) {
      deps.warn(CONFIG_WARNING);
      return 'off';
    }
    config = parseClientConfig(await response.json());
  } catch {
    deps.warn(CONFIG_WARNING);
    return 'off';
  }
  if (config === null) {
    deps.warn(SHAPE_WARNING);
    return 'off';
  }
  if (config.sentryDsn === null || config.release === null) return 'off';
  deps.init({
    dsn: config.sentryDsn,
    release: config.release,
    tunnel: './api/sentry',
    sendDefaultPii: false,
    tracesSampleRate: 0,
    integrations: withoutBrowserSessions,
  });
  return 'on';
}

/**
 * Starts browser error reporting with the real fetch, Sentry.init and console.warn. Never rejects, so the
 * caller does not await it and game start does not depend on it.
 */
export function startErrorReportingInBrowser(): void {
  startErrorReporting({
    fetchConfig: () => fetch('./api/client-config'),
    init: (options) => initSentry(options),
    warn: (message) => console.warn(message),
  }).catch((error: unknown) => {
    console.warn(`Error reporting is off: ${error instanceof Error ? error.message : String(error)}`);
  });
}
