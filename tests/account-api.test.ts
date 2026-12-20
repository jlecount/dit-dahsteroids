import { describe, expect, it } from 'vitest';
import { AccountApi } from '../src/training/accountApi';
import type { Fetch } from '../src/training/playerApi';

interface Call {
  url: string;
  init: RequestInit | undefined;
}

/** A fetch stub that replies with the given response, or rejects when given an Error, and records each call. */
function fakeFetch(reply: Response | Error) {
  const calls: Call[] = [];
  const fetchFn: Fetch = async (url, init) => {
    calls.push({ url, init });
    if (reply instanceof Error) throw reply;
    return reply.clone();
  };
  return { fetchFn, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const empty = (status: number) => new Response(null, { status });

const sentBody = (call: Call) => JSON.parse(String(call.init?.body));

describe('AccountApi.whoAmI', () => {
  it('requests the session state with GET', async () => {
    const { fetchFn, calls } = fakeFetch(json({ callsign: null, method: null, email: null }));

    await new AccountApi(fetchFn).whoAmI();

    expect(calls[0]!.url).toBe('./api/auth/me');
    expect(calls[0]!.init?.method ?? 'GET').toBe('GET');
  });

  it('answers signed-out when the callsign is null', async () => {
    const { fetchFn } = fakeFetch(json({ callsign: null, method: null, email: null }));

    expect(await new AccountApi(fetchFn).whoAmI()).toEqual({ kind: 'signed-out' });
  });

  it('answers signed-in with the method and email', async () => {
    const { fetchFn } = fakeFetch(json({ callsign: 'K1ABC', method: 'password', email: 'op@example.com', pendingEmail: null }));

    expect(await new AccountApi(fetchFn).whoAmI()).toEqual({
      kind: 'signed-in',
      callsign: 'K1ABC',
      method: 'password',
      email: 'op@example.com',
      pendingEmail: null,
    });
  });

  it('answers signed-in with a null email for a Google account without one', async () => {
    const { fetchFn } = fakeFetch(json({ callsign: 'K1ABC', method: 'google', email: null, pendingEmail: null }));

    expect(await new AccountApi(fetchFn).whoAmI()).toEqual({
      kind: 'signed-in',
      callsign: 'K1ABC',
      method: 'google',
      email: null,
      pendingEmail: null,
    });
  });

  it('answers the pending email when one awaits confirmation', async () => {
    const { fetchFn } = fakeFetch(json({ callsign: 'K1ABC', method: 'password', email: 'old@example.com', pendingEmail: 'new@example.com' }));

    expect(await new AccountApi(fetchFn).whoAmI()).toEqual({
      kind: 'signed-in',
      callsign: 'K1ABC',
      method: 'password',
      email: 'old@example.com',
      pendingEmail: 'new@example.com',
    });
  });

  it('throws when pendingEmail is absent', async () => {
    const { fetchFn } = fakeFetch(json({ callsign: 'K1ABC', method: 'password', email: 'op@example.com' }));

    await expect(new AccountApi(fetchFn).whoAmI()).rejects.toThrow('pendingEmail');
  });

  it('throws when pendingEmail is neither a string nor null', async () => {
    const { fetchFn } = fakeFetch(json({ callsign: 'K1ABC', method: 'password', email: 'op@example.com', pendingEmail: 7 }));

    await expect(new AccountApi(fetchFn).whoAmI()).rejects.toThrow('pendingEmail');
  });

  it('answers offline when the request fails', async () => {
    const { fetchFn } = fakeFetch(new TypeError('Failed to fetch'));

    expect(await new AccountApi(fetchFn).whoAmI()).toEqual({ kind: 'offline' });
  });

  it('answers offline on 503', async () => {
    const { fetchFn } = fakeFetch(empty(503));

    expect(await new AccountApi(fetchFn).whoAmI()).toEqual({ kind: 'offline' });
  });

  it('throws on any other status', async () => {
    const { fetchFn } = fakeFetch(empty(500));

    await expect(new AccountApi(fetchFn).whoAmI()).rejects.toThrow('HTTP 500');
  });
});

describe('AccountApi.isRegistered', () => {
  it('requests the callsign with its slash encoded', async () => {
    const { fetchFn, calls } = fakeFetch(json({ registered: true }));

    await new AccountApi(fetchFn).isRegistered('K1ABC/P');

    expect(calls[0]!.url).toBe('./api/auth/callsigns/K1ABC%2FP');
  });

  it('answers the registered flag from the body', async () => {
    const { fetchFn } = fakeFetch(json({ registered: false }));

    expect(await new AccountApi(fetchFn).isRegistered('K1ABC')).toBe(false);
  });

  it('answers offline when the request fails or the status is 503', async () => {
    expect(await new AccountApi(fakeFetch(new TypeError('Failed to fetch')).fetchFn).isRegistered('K1ABC')).toBe('offline');
    expect(await new AccountApi(fakeFetch(empty(503)).fetchFn).isRegistered('K1ABC')).toBe('offline');
  });
});

describe('AccountApi.register', () => {
  it('posts the callsign, password and email as JSON', async () => {
    const { fetchFn, calls } = fakeFetch(json({ callsign: 'K1ABC' }, 201));

    await new AccountApi(fetchFn).register('K1ABC', 'hunter2hunter2', 'op@example.com');

    expect(calls[0]!.url).toBe('./api/auth/register');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(new Headers(calls[0]!.init?.headers).get('Content-Type')).toBe('application/json');
    expect(sentBody(calls[0]!)).toEqual({ callsign: 'K1ABC', password: 'hunter2hunter2', email: 'op@example.com' });
  });

  it('answers ok with the callsign on 201', async () => {
    const { fetchFn } = fakeFetch(json({ callsign: 'K1ABC' }, 201));

    expect(await new AccountApi(fetchFn).register('K1ABC', 'hunter2hunter2', 'op@example.com')).toEqual({
      kind: 'ok',
      callsign: 'K1ABC',
    });
  });

  it('answers refused with the error on 409', async () => {
    const { fetchFn } = fakeFetch(json({ error: 'callsign_taken' }, 409));

    expect(await new AccountApi(fetchFn).register('K1ABC', 'hunter2hunter2', 'op@example.com')).toEqual({
      kind: 'refused',
      error: 'callsign_taken',
    });
  });

  it('answers offline on 503 and when the request fails', async () => {
    expect(await new AccountApi(fakeFetch(empty(503)).fetchFn).register('K1ABC', 'x', 'a@b')).toEqual({ kind: 'offline' });
    expect(await new AccountApi(fakeFetch(new TypeError('Failed to fetch')).fetchFn).register('K1ABC', 'x', 'a@b')).toEqual({
      kind: 'offline',
    });
  });

  it('throws on a 500', async () => {
    const { fetchFn } = fakeFetch(empty(500));

    await expect(new AccountApi(fetchFn).register('K1ABC', 'x', 'a@b')).rejects.toThrow('HTTP 500');
  });
});

describe('AccountApi.signIn', () => {
  it('posts the username and password as JSON', async () => {
    const { fetchFn, calls } = fakeFetch(json({ callsign: 'K1ABC' }));

    await new AccountApi(fetchFn).signIn('K1ABC', 'hunter2hunter2');

    expect(calls[0]!.url).toBe('./api/auth/sign-in');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(new Headers(calls[0]!.init?.headers).get('Content-Type')).toBe('application/json');
    expect(sentBody(calls[0]!)).toEqual({ username: 'K1ABC', password: 'hunter2hunter2' });
  });

  it('answers ok with the callsign on 200', async () => {
    const { fetchFn } = fakeFetch(json({ callsign: 'K1ABC' }));

    expect(await new AccountApi(fetchFn).signIn('K1ABC', 'hunter2hunter2')).toEqual({ kind: 'ok', callsign: 'K1ABC' });
  });

  it('answers refused with bad_credentials on 401', async () => {
    const { fetchFn } = fakeFetch(json({ error: 'bad_credentials' }, 401));

    expect(await new AccountApi(fetchFn).signIn('K1ABC', 'wrong')).toEqual({ kind: 'refused', error: 'bad_credentials' });
  });
});

describe('AccountApi.google', () => {
  it('posts the credential, intent and callsign as JSON', async () => {
    const { fetchFn, calls } = fakeFetch(json({ callsign: 'K1ABC' }, 201));

    await new AccountApi(fetchFn).google('id-token', 'register', 'K1ABC');

    expect(calls[0]!.url).toBe('./api/auth/google');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(new Headers(calls[0]!.init?.headers).get('Content-Type')).toBe('application/json');
    expect(sentBody(calls[0]!)).toEqual({ credential: 'id-token', intent: 'register', callsign: 'K1ABC' });
  });

  it('answers ok with the callsign on 200 and 201', async () => {
    expect(await new AccountApi(fakeFetch(json({ callsign: 'K1ABC' })).fetchFn).google('t', 'sign-in')).toEqual({
      kind: 'ok',
      callsign: 'K1ABC',
    });
    expect(await new AccountApi(fakeFetch(json({ callsign: 'K1ABC' }, 201)).fetchFn).google('t', 'register', 'K1ABC')).toEqual({
      kind: 'ok',
      callsign: 'K1ABC',
    });
  });

  it('answers refused with the error on 404, 409 and 401', async () => {
    expect(await new AccountApi(fakeFetch(json({ error: 'no_account' }, 404)).fetchFn).google('t', 'sign-in')).toEqual({
      kind: 'refused',
      error: 'no_account',
    });
    expect(await new AccountApi(fakeFetch(json({ error: 'callsign_taken' }, 409)).fetchFn).google('t', 'register', 'K1ABC')).toEqual({
      kind: 'refused',
      error: 'callsign_taken',
    });
    expect(await new AccountApi(fakeFetch(json({ error: 'bad_google_token' }, 401)).fetchFn).google('t', 'sign-in')).toEqual({
      kind: 'refused',
      error: 'bad_google_token',
    });
  });

  it('answers offline on 503', async () => {
    expect(await new AccountApi(fakeFetch(json({ error: 'google_unavailable' }, 503)).fetchFn).google('t', 'sign-in')).toEqual({
      kind: 'offline',
    });
  });
});

describe('AccountApi.signOut', () => {
  it('posts to sign-out and resolves on 204', async () => {
    const { fetchFn, calls } = fakeFetch(empty(204));

    await new AccountApi(fetchFn).signOut();

    expect(calls[0]!.url).toBe('./api/auth/sign-out');
    expect(calls[0]!.init?.method).toBe('POST');
  });

  it('throws unless the server answers 204', async () => {
    await expect(new AccountApi(fakeFetch(empty(500)).fetchFn).signOut()).rejects.toThrow('HTTP 500');
  });
});

describe('AccountApi.requestPasswordReset', () => {
  it('posts the username or email as JSON and resolves on 202', async () => {
    const { fetchFn, calls } = fakeFetch(json({ ok: true }, 202));

    await new AccountApi(fetchFn).requestPasswordReset('op@example.com');

    expect(calls[0]!.url).toBe('./api/auth/password-reset-requests');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(new Headers(calls[0]!.init?.headers).get('Content-Type')).toBe('application/json');
    expect(sentBody(calls[0]!)).toEqual({ usernameOrEmail: 'op@example.com' });
  });

  it('throws unless the server answers 202', async () => {
    await expect(new AccountApi(fakeFetch(empty(500)).fetchFn).requestPasswordReset('K1ABC')).rejects.toThrow('HTTP 500');
  });
});

describe('AccountApi.resetPassword', () => {
  it('posts the token and password as JSON and answers ok with no callsign on 204', async () => {
    const { fetchFn, calls } = fakeFetch(empty(204));

    const result = await new AccountApi(fetchFn).resetPassword('reset-token', 'newpassword1');

    expect(calls[0]!.url).toBe('./api/auth/password-resets');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(sentBody(calls[0]!)).toEqual({ token: 'reset-token', password: 'newpassword1' });
    expect(result).toEqual({ kind: 'ok', callsign: null });
  });

  it('answers refused with invalid_token on 400', async () => {
    const { fetchFn } = fakeFetch(json({ error: 'invalid_token' }, 400));

    expect(await new AccountApi(fetchFn).resetPassword('stale', 'newpassword1')).toEqual({
      kind: 'refused',
      error: 'invalid_token',
    });
  });
});

describe('AccountApi.changeEmail', () => {
  it('puts the email and password as JSON and answers ok with no callsign on 204', async () => {
    const { fetchFn, calls } = fakeFetch(empty(204));

    const result = await new AccountApi(fetchFn).changeEmail('new@example.com', 'hunter2hunter2');

    expect(calls[0]!.url).toBe('./api/auth/email');
    expect(calls[0]!.init?.method).toBe('PUT');
    expect(new Headers(calls[0]!.init?.headers).get('Content-Type')).toBe('application/json');
    expect(sentBody(calls[0]!)).toEqual({ email: 'new@example.com', password: 'hunter2hunter2' });
    expect(result).toEqual({ kind: 'ok', callsign: null });
  });

  it('answers refused with bad_credentials on 401', async () => {
    const { fetchFn } = fakeFetch(json({ error: 'bad_credentials' }, 401));

    expect(await new AccountApi(fetchFn).changeEmail('new@example.com', 'wrong')).toEqual({ kind: 'refused', error: 'bad_credentials' });
  });

  it('answers refused with email_taken on 409', async () => {
    const { fetchFn } = fakeFetch(json({ error: 'email_taken' }, 409));

    expect(await new AccountApi(fetchFn).changeEmail('taken@example.com', 'hunter2hunter2')).toEqual({
      kind: 'refused',
      error: 'email_taken',
    });
  });

  it('answers offline when the request fails', async () => {
    expect(await new AccountApi(fakeFetch(new TypeError('Failed to fetch')).fetchFn).changeEmail('a@b', 'x')).toEqual({ kind: 'offline' });
  });
});

describe('AccountApi.confirmEmail', () => {
  it('posts the token as JSON', async () => {
    const { fetchFn, calls } = fakeFetch(json({ callsign: 'K1ABC', email: 'op@example.com' }));

    await new AccountApi(fetchFn).confirmEmail('confirm-token');

    expect(calls[0]!.url).toBe('./api/auth/email-confirmations');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(new Headers(calls[0]!.init?.headers).get('Content-Type')).toBe('application/json');
    expect(sentBody(calls[0]!)).toEqual({ token: 'confirm-token' });
  });

  it('answers confirmed with the callsign and email on 200', async () => {
    const { fetchFn } = fakeFetch(json({ callsign: 'K1ABC', email: 'op@example.com' }));

    expect(await new AccountApi(fetchFn).confirmEmail('confirm-token')).toEqual({
      kind: 'confirmed',
      callsign: 'K1ABC',
      email: 'op@example.com',
    });
  });

  it('answers refused with invalid_token on 400', async () => {
    const { fetchFn } = fakeFetch(json({ error: 'invalid_token' }, 400));

    expect(await new AccountApi(fetchFn).confirmEmail('stale')).toEqual({ kind: 'refused', error: 'invalid_token' });
  });

  it('answers refused with link_expired on 410', async () => {
    const { fetchFn } = fakeFetch(json({ error: 'link_expired' }, 410));

    expect(await new AccountApi(fetchFn).confirmEmail('old')).toEqual({ kind: 'refused', error: 'link_expired' });
  });

  it('answers refused with email_taken on 409', async () => {
    const { fetchFn } = fakeFetch(json({ error: 'email_taken' }, 409));

    expect(await new AccountApi(fetchFn).confirmEmail('taken')).toEqual({ kind: 'refused', error: 'email_taken' });
  });

  it('answers offline on 503 and when the request fails', async () => {
    expect(await new AccountApi(fakeFetch(empty(503)).fetchFn).confirmEmail('t')).toEqual({ kind: 'offline' });
    expect(await new AccountApi(fakeFetch(new TypeError('Failed to fetch')).fetchFn).confirmEmail('t')).toEqual({ kind: 'offline' });
  });

  it('throws on a 200 body without a callsign and email', async () => {
    await expect(new AccountApi(fakeFetch(json({ callsign: 'K1ABC' })).fetchFn).confirmEmail('t')).rejects.toThrow('email');
  });
});

describe('AccountApi.resendConfirmationByToken', () => {
  it('posts the token as JSON to the resend route and resolves on 202', async () => {
    const { fetchFn, calls } = fakeFetch(empty(202));

    await new AccountApi(fetchFn).resendConfirmationByToken('confirm-token');

    expect(calls[0]!.url).toBe('./api/auth/email-confirmations/resend');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(sentBody(calls[0]!)).toEqual({ token: 'confirm-token' });
  });

  it('throws unless the server answers 202', async () => {
    await expect(new AccountApi(fakeFetch(empty(500)).fetchFn).resendConfirmationByToken('t')).rejects.toThrow('HTTP 500');
  });

  it('throws when the request fails', async () => {
    await expect(new AccountApi(fakeFetch(new TypeError('Failed to fetch')).fetchFn).resendConfirmationByToken('t')).rejects.toThrow('offline');
  });
});

describe('AccountApi.resendMyConfirmation', () => {
  it('posts to the mine route without a body and answers ok with no callsign on 202', async () => {
    const { fetchFn, calls } = fakeFetch(empty(202));

    const result = await new AccountApi(fetchFn).resendMyConfirmation();

    expect(calls[0]!.url).toBe('./api/auth/email-confirmations/mine');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(calls[0]!.init?.body).toBeUndefined();
    expect(result).toEqual({ kind: 'ok', callsign: null });
  });

  it('answers refused with not_signed_in on 401', async () => {
    const { fetchFn } = fakeFetch(json({ error: 'not_signed_in' }, 401));

    expect(await new AccountApi(fetchFn).resendMyConfirmation()).toEqual({ kind: 'refused', error: 'not_signed_in' });
  });

  it('answers refused with no_pending_email on 409', async () => {
    const { fetchFn } = fakeFetch(json({ error: 'no_pending_email' }, 409));

    expect(await new AccountApi(fetchFn).resendMyConfirmation()).toEqual({ kind: 'refused', error: 'no_pending_email' });
  });

  it('answers offline when the request fails', async () => {
    expect(await new AccountApi(fakeFetch(new TypeError('Failed to fetch')).fetchFn).resendMyConfirmation()).toEqual({ kind: 'offline' });
  });
});
