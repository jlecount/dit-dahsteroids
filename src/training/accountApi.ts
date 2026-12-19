import type { Fetch } from './playerApi';

/**
 * Client for the account endpoints under `/api/auth/`. Owns the request shapes and the status-to-result mapping;
 * it holds no local state. A 503 or a failed request is `offline`; a 4xx with a JSON `error` is `refused`.
 */

/** Outcome of a request that changes the account. `callsign` is null where the server sends no callsign. */
export type AccountResult =
  | { kind: 'ok'; callsign: string | null }
  | { kind: 'refused'; error: string }
  | { kind: 'offline' };

export type WhoAmIResult =
  | { kind: 'signed-in'; callsign: string; method: 'password' | 'google'; email: string | null }
  | { kind: 'signed-out' }
  | { kind: 'offline' };

type ResponseOrOffline = Response | 'offline';

const accountPath = (route: string) => `./api/auth/${route}`;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export class AccountApi {
  private readonly fetchFn: Fetch;

  constructor(fetchFn: Fetch = (url, init) => fetch(url, init)) {
    this.fetchFn = fetchFn;
  }

  /** Reads the session state. A network failure or 503 is `offline`. */
  async whoAmI(): Promise<WhoAmIResult> {
    const response = await this.send('me', { method: 'GET' });
    if (response === 'offline') return { kind: 'offline' };
    const body = await this.readOk(response, 'whoAmI');
    if (body.callsign === null) return { kind: 'signed-out' };
    if (typeof body.callsign !== 'string') throw new Error('whoAmI: callsign is neither a string nor null');
    if (body.method !== 'password' && body.method !== 'google') throw new Error('whoAmI: method is not password or google');
    if (body.email !== null && typeof body.email !== 'string') throw new Error('whoAmI: email is neither a string nor null');
    return { kind: 'signed-in', callsign: body.callsign, method: body.method, email: body.email };
  }

  /** Reads whether a callsign has an account. A network failure or 503 is `offline`. */
  async isRegistered(callsign: string): Promise<boolean | 'offline'> {
    const response = await this.send(`callsigns/${encodeURIComponent(callsign)}`, { method: 'GET' });
    if (response === 'offline') return 'offline';
    const body = await this.readOk(response, 'isRegistered');
    if (typeof body.registered !== 'boolean') throw new Error('isRegistered: registered is not a boolean');
    return body.registered;
  }

  /** Creates an account and signs it in. */
  async register(callsign: string, password: string, email: string): Promise<AccountResult> {
    return this.postResult('register', { callsign, password, email });
  }

  /** Signs in with a callsign or email and password. */
  async signIn(username: string, password: string): Promise<AccountResult> {
    return this.postResult('sign-in', { username, password });
  }

  /** Signs in or registers with a Google credential. `intent` and `callsign` follow the server's rules for Google sign-in. */
  async google(credential: string, intent: 'sign-in' | 'register', callsign?: string): Promise<AccountResult> {
    return this.postResult('google', { credential, intent, callsign });
  }

  /** Ends the signed-in session. Throws unless the server answers 204. */
  async signOut(): Promise<void> {
    const response = await this.send('sign-out', { method: 'POST' });
    if (response === 'offline') throw new Error('signOut: offline');
    if (response.status !== 204) throw new Error(`signOut: HTTP ${response.status}`);
  }

  /** Asks the server to mail a reset link. Throws unless the server answers 202. */
  async requestPasswordReset(usernameOrEmail: string): Promise<void> {
    const response = await this.send('password-reset-requests', { method: 'POST', body: { usernameOrEmail } });
    if (response === 'offline') throw new Error('requestPasswordReset: offline');
    if (response.status !== 202) throw new Error(`requestPasswordReset: HTTP ${response.status}`);
  }

  /** Sets a new password with a reset token. */
  async resetPassword(token: string, password: string): Promise<AccountResult> {
    return this.postResult('password-resets', { token, password });
  }

  /** Changes the email of the signed-in account. */
  async changeEmail(email: string): Promise<AccountResult> {
    const response = await this.send('email', { method: 'PUT', body: { email } });
    return toAccountResult(response);
  }

  private async postResult(route: string, body: Record<string, unknown>): Promise<AccountResult> {
    return toAccountResult(await this.send(route, { method: 'POST', body }));
  }

  /** Sends a request. A network failure or 503 resolves `offline`; every other response is returned as it arrived. */
  private async send(route: string, options: { method: 'GET' | 'POST' | 'PUT'; body?: Record<string, unknown> }): Promise<ResponseOrOffline> {
    const init: RequestInit = { method: options.method, credentials: 'same-origin' };
    if (options.body !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(options.body);
    }
    let response: Response;
    try {
      response = await this.fetchFn(accountPath(route), init);
    } catch {
      return 'offline';
    }
    return response.status === 503 ? 'offline' : response;
  }

  /** Reads the body of a 200 response. Throws on any other status. */
  private async readOk(response: Response, operation: string): Promise<Record<string, unknown>> {
    if (response.status !== 200) throw new Error(`${operation}: HTTP ${response.status}`);
    const body: unknown = await response.json();
    if (!isObject(body)) throw new Error(`${operation}: body is not an object`);
    return body;
  }
}

/**
 * Maps a write response to an AccountResult. 204 is ok with no callsign; 200 and 201 are ok with the body's callsign;
 * a 4xx with a JSON `error` is refused. Any other status throws.
 */
async function toAccountResult(response: ResponseOrOffline): Promise<AccountResult> {
  if (response === 'offline') return { kind: 'offline' };
  if (response.status === 204) return { kind: 'ok', callsign: null };
  if (response.status === 200 || response.status === 201) {
    const body: unknown = await response.json();
    if (!isObject(body) || typeof body.callsign !== 'string') throw new Error(`account write: HTTP ${response.status} body has no callsign`);
    return { kind: 'ok', callsign: body.callsign };
  }
  if (response.status >= 400 && response.status < 500) {
    const body: unknown = await response.json();
    if (!isObject(body) || typeof body.error !== 'string') throw new Error(`account write: HTTP ${response.status} body has no error`);
    return { kind: 'refused', error: body.error };
  }
  throw new Error(`account write: HTTP ${response.status}`);
}
