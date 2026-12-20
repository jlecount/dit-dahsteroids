// Reads the account settings from the environment at startup. Owns the rules for GOOGLE_CLIENT_ID, RESEND_API_KEY,
// RESEND_FROM, SITE_URL, GOOGLE_SIGNING_KEYS_URL and RESEND_EMAILS_URL. Does not verify Google tokens or send mail; index.mjs builds those from this config.

const requireEnv = (env, name, message = `${name} is required`) => {
  if (!env[name]) throw new Error(message);
  return env[name];
};

/**
 * Returns the account settings. RESEND_API_KEY=off is the only opt-out from mailing: reset links are then logged
 * and resendFrom and resendEmailsUrl are returned as ''. The two URLs are where the server reaches Google's signing keys
 * and Resend's emails endpoint; in the compose stack they point at the outbound forwarder.
 * @returns {{ googleClientId: string, resendApiKey: string, resendFrom: string, siteUrl: string,
 *   googleSigningKeysUrl: string, resendEmailsUrl: string }}
 */
export function readAuthConfig(env) {
  const googleClientId = requireEnv(env, 'GOOGLE_CLIENT_ID');
  const resendApiKey = requireEnv(env, 'RESEND_API_KEY', 'RESEND_API_KEY is required; set a key or "off"');
  const resendFrom = resendApiKey === 'off' ? '' : requireEnv(env, 'RESEND_FROM');
  const siteUrl = requireEnv(env, 'SITE_URL');
  if (!isHttpOrigin(siteUrl)) throw new Error('SITE_URL must be an http(s) origin');
  const googleSigningKeysUrl = requireHttpUrl(env, 'GOOGLE_SIGNING_KEYS_URL');
  const resendEmailsUrl = resendApiKey === 'off' ? '' : requireHttpUrl(env, 'RESEND_EMAILS_URL');
  return { googleClientId, resendApiKey, resendFrom, siteUrl, googleSigningKeysUrl, resendEmailsUrl };
}

const requireHttpUrl = (env, name) => {
  const value = requireEnv(env, name);
  let parsed = null;
  try { parsed = new URL(value); } catch { parsed = null; }
  if (parsed === null || !['http:', 'https:'].includes(parsed.protocol)) throw new Error(`${name} must be an http(s) URL, got "${value}"`);
  return value;
};

const isHttpOrigin = (value) => {
  let parsed = null;
  try { parsed = new URL(value); } catch { parsed = null; }
  return parsed !== null && ['http:', 'https:'].includes(parsed.protocol) && parsed.origin === value;
};
