import { describe, expect, it, vi } from 'vitest';
import { startErrorReporting, type ErrorReportingDeps } from '../src/telemetry/errorReporting';

const SENTRY_CONFIG = { sentryDsn: 'https://abc@o1.ingest.sentry.io/42', release: '0.3.0' };

/** Builds deps whose config request answers with the given response, with recording stubs for init and warn. */
function depsWith(fetchConfig: ErrorReportingDeps['fetchConfig']) {
  const init = vi.fn<ErrorReportingDeps['init']>();
  const warn = vi.fn<ErrorReportingDeps['warn']>();
  return { deps: { fetchConfig, init, warn }, init, warn };
}

const okResponse = (body: unknown) => ({ ok: true, json: async () => body });

describe('startErrorReporting', () => {
  it('initialises Sentry with the tunnel when the server gives a DSN', async () => {
    const { deps, init, warn } = depsWith(async () => okResponse(SENTRY_CONFIG));

    const result = await startErrorReporting(deps);

    expect(result).toBe('on');
    expect(init).toHaveBeenCalledTimes(1);
    expect(init).toHaveBeenCalledWith({
      dsn: 'https://abc@o1.ingest.sentry.io/42',
      release: '0.3.0',
      tunnel: './api/sentry',
      sendDefaultPii: false,
      tracesSampleRate: 0,
      integrations: expect.any(Function),
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('drops the BrowserSession integration so only errors and rejections are sent', async () => {
    const { deps, init } = depsWith(async () => okResponse(SENTRY_CONFIG));

    await startErrorReporting(deps);

    const { integrations } = init.mock.calls[0][0];
    const defaults = [{ name: 'BrowserSession' }, { name: 'GlobalHandlers' }, { name: 'Dedupe' }];
    expect(integrations(defaults).map((integration) => integration.name)).toEqual(['GlobalHandlers', 'Dedupe']);
  });

  it('accepts the config with a googleClientId alongside the Sentry fields', async () => {
    const { deps, init, warn } = depsWith(async () => okResponse({ ...SENTRY_CONFIG, googleClientId: 'client-id.apps.googleusercontent.com' }));

    expect(await startErrorReporting(deps)).toBe('on');
    expect(init).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('stays off without a warning when the server says Sentry is off', async () => {
    const { deps, init, warn } = depsWith(async () => okResponse({ sentryDsn: null, release: null }));

    expect(await startErrorReporting(deps)).toBe('off');
    expect(init).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('stays off and warns once when the config request is not OK', async () => {
    const { deps, init, warn } = depsWith(async () => ({ ok: false, json: async () => ({ error: 'maintenance' }) }));

    expect(await startErrorReporting(deps)).toBe('off');
    expect(init).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('stays off and warns once when the config request rejects', async () => {
    const { deps, init, warn } = depsWith(async () => {
      throw new TypeError('Failed to fetch');
    });

    expect(await startErrorReporting(deps)).toBe('off');
    expect(init).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('stays off and warns once when sentryDsn is not a string or null', async () => {
    const { deps, init, warn } = depsWith(async () => okResponse({ sentryDsn: 42, release: '0.3.0' }));

    expect(await startErrorReporting(deps)).toBe('off');
    expect(init).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('stays off and warns once when a DSN is given without a string release', async () => {
    const { deps, init, warn } = depsWith(async () => okResponse({ sentryDsn: SENTRY_CONFIG.sentryDsn, release: null }));

    expect(await startErrorReporting(deps)).toBe('off');
    expect(init).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
