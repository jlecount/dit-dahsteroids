import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app.mjs';
import { readAuthConfig } from '../server/authConfig.mjs';
import { tempDbPath } from './fixtures/serverHarness.mjs';

const fullEnv = {
  GOOGLE_CLIENT_ID: 'client-id.apps.googleusercontent.com',
  RESEND_API_KEY: 're_test_key',
  RESEND_FROM: 'Dit Dah <noreply@example.test>',
  SITE_URL: 'https://dit-dahsteroids.example.test',
  GOOGLE_SIGNING_KEYS_URL: 'http://outbound-forwarder:8080/google/oauth2/v3/certs',
  RESEND_EMAILS_URL: 'http://outbound-forwarder:8080/resend/emails',
};

describe('readAuthConfig', () => {
  it('returns the six settings when all are present', () => {
    expect(readAuthConfig(fullEnv)).toEqual({
      googleClientId: 'client-id.apps.googleusercontent.com',
      resendApiKey: 're_test_key',
      resendFrom: 'Dit Dah <noreply@example.test>',
      siteUrl: 'https://dit-dahsteroids.example.test',
      googleSigningKeysUrl: 'http://outbound-forwarder:8080/google/oauth2/v3/certs',
      resendEmailsUrl: 'http://outbound-forwarder:8080/resend/emails',
    });
  });

  it('throws when GOOGLE_SIGNING_KEYS_URL is missing', () => {
    expect(() => readAuthConfig({ ...fullEnv, GOOGLE_SIGNING_KEYS_URL: undefined })).toThrow('GOOGLE_SIGNING_KEYS_URL is required');
  });

  it('throws when GOOGLE_SIGNING_KEYS_URL is not an http(s) URL, naming the value', () => {
    expect(() => readAuthConfig({ ...fullEnv, GOOGLE_SIGNING_KEYS_URL: 'certs' }))
      .toThrow('GOOGLE_SIGNING_KEYS_URL must be an http(s) URL, got "certs"');
  });

  it('throws when RESEND_EMAILS_URL is missing and the key is not "off"', () => {
    expect(() => readAuthConfig({ ...fullEnv, RESEND_EMAILS_URL: undefined })).toThrow('RESEND_EMAILS_URL is required');
  });

  it('throws when RESEND_EMAILS_URL is not an http(s) URL, naming the value', () => {
    expect(() => readAuthConfig({ ...fullEnv, RESEND_EMAILS_URL: 'ftp://x.y/emails' }))
      .toThrow('RESEND_EMAILS_URL must be an http(s) URL, got "ftp://x.y/emails"');
  });

  it('accepts RESEND_API_KEY=off without RESEND_EMAILS_URL and returns an empty resendEmailsUrl', () => {
    const config = readAuthConfig({ ...fullEnv, RESEND_API_KEY: 'off', RESEND_FROM: undefined, RESEND_EMAILS_URL: undefined });
    expect(config.resendEmailsUrl).toBe('');
  });

  it('throws when GOOGLE_CLIENT_ID is missing', () => {
    expect(() => readAuthConfig({ ...fullEnv, GOOGLE_CLIENT_ID: undefined })).toThrow('GOOGLE_CLIENT_ID is required');
  });

  it('throws when RESEND_API_KEY is missing', () => {
    expect(() => readAuthConfig({ ...fullEnv, RESEND_API_KEY: undefined }))
      .toThrow('RESEND_API_KEY is required; set a key or "off"');
  });

  it('throws when RESEND_FROM is missing and the key is not "off"', () => {
    expect(() => readAuthConfig({ ...fullEnv, RESEND_FROM: undefined })).toThrow('RESEND_FROM is required');
  });

  it('accepts RESEND_API_KEY=off without RESEND_FROM and returns an empty resendFrom', () => {
    const config = readAuthConfig({ ...fullEnv, RESEND_API_KEY: 'off', RESEND_FROM: undefined });
    expect(config.resendApiKey).toBe('off');
    expect(config.resendFrom).toBe('');
  });

  it('throws when SITE_URL is missing', () => {
    expect(() => readAuthConfig({ ...fullEnv, SITE_URL: undefined })).toThrow('SITE_URL is required');
  });

  it('throws when SITE_URL has a path', () => {
    expect(() => readAuthConfig({ ...fullEnv, SITE_URL: 'https://x.y/path' }))
      .toThrow('SITE_URL must be an http(s) origin');
  });

  it('throws when SITE_URL is not an http or https origin', () => {
    expect(() => readAuthConfig({ ...fullEnv, SITE_URL: 'ftp://x.y' }))
      .toThrow('SITE_URL must be an http(s) origin');
  });
});

describe('createApp auth option', () => {
  it('throws when auth is not given', () => {
    expect(() => createApp({ dbPath: tempDbPath(), distDir: '/nonexistent', sentry: null, sentryIssuesUrl: null }))
      .toThrow('createApp: auth is required');
  });
});
