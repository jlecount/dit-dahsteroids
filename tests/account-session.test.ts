import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryPlayerOutboxStore, PlayerOutbox } from '../src/training/playerOutbox';
import type { TrainingSessionUpload } from '../src/training/playerApi';
import {
  AccountSessionState,
  callsignAfterWhoAmI,
  completePasswordSignIn,
  confirmTokenFromSearch,
  needsConfirmationAfterSignIn,
  registrationStepRequired,
  resetTokenFromSearch,
  showNudge,
  signOutEndingGame,
} from '../src/training/accountSession';
import type { WhoAmIResult } from '../src/training/accountApi';

const signedIn = (callsign: string): WhoAmIResult => ({ kind: 'signed-in', callsign, method: 'password', email: null, pendingEmail: null });

describe('callsignAfterWhoAmI', () => {
  it('adopts the account callsign when signed in with a different local callsign', () => {
    expect(callsignAfterWhoAmI('OLDCALL', signedIn('KA7JAS'))).toEqual({ callsign: 'KA7JAS', adopt: true });
  });

  it('adopts the account callsign when no local callsign is stored', () => {
    expect(callsignAfterWhoAmI('', signedIn('KA7JAS'))).toEqual({ callsign: 'KA7JAS', adopt: true });
  });

  it('keeps the local callsign when it matches the account callsign', () => {
    expect(callsignAfterWhoAmI('KA7JAS', signedIn('KA7JAS'))).toEqual({ callsign: 'KA7JAS', adopt: false });
  });

  it('keeps the local callsign when signed out', () => {
    expect(callsignAfterWhoAmI('OLDCALL', { kind: 'signed-out' })).toEqual({ callsign: 'OLDCALL', adopt: false });
  });

  it('keeps the local callsign when the session cannot be read', () => {
    expect(callsignAfterWhoAmI('OLDCALL', { kind: 'offline' })).toEqual({ callsign: 'OLDCALL', adopt: false });
  });
});

describe('showNudge', () => {
  it('shows for a callsign known to be unregistered', () => {
    expect(showNudge('KA7JAS', false)).toBe(true);
  });

  it('hides for a registered callsign', () => {
    expect(showNudge('KA7JAS', true)).toBe(false);
  });

  it('hides when the registration status is unknown', () => {
    expect(showNudge('KA7JAS', 'offline')).toBe(false);
  });

  it('hides when there is no callsign', () => {
    expect(showNudge('', false)).toBe(false);
  });
});

describe('resetTokenFromSearch', () => {
  it('returns the token of the reset parameter', () => {
    expect(resetTokenFromSearch('?reset=abc123')).toBe('abc123');
  });

  it('returns null when the parameter is absent', () => {
    expect(resetTokenFromSearch('?levelSoon=1')).toBeNull();
  });

  it('returns null when the parameter is empty', () => {
    expect(resetTokenFromSearch('?reset=')).toBeNull();
  });
});

describe('registrationStepRequired', () => {
  it('requires the step for a callsign with no account', () => {
    expect(registrationStepRequired('KA7JAS', '', false)).toBe(true);
  });

  it('requires the step when the registration status is unknown', () => {
    expect(registrationStepRequired('KA7JAS', 'KA7JAS', 'offline')).toBe(true);
  });

  it('requires the step for a registered callsign that this session does not own', () => {
    expect(registrationStepRequired('KA7JAS', '', true)).toBe(true);
  });

  it('skips the step for the registered callsign of the signed-in session', () => {
    expect(registrationStepRequired('KA7JAS', 'KA7JAS', true)).toBe(false);
  });
});

describe('AccountSessionState', () => {
  const memoryStore = (initial: string) => {
    let value = initial;
    return { load: () => value, save: (callsign: string) => void (value = callsign) };
  };

  it('keeps the account callsign when the session ends, and shows the signed-out notice', () => {
    const state = new AccountSessionState(memoryStore('K1ABC'));
    state.sessionEnded();
    expect(state.accountCallsign()).toBe('K1ABC');
    expect(state.signedOutNoticeShown()).toBe(true);
  });

  it('changes the account callsign and clears the notice on sign-in', () => {
    const state = new AccountSessionState(memoryStore('K1ABC'));
    state.sessionEnded();
    state.signedIn('W2XYZ');
    expect(state.accountCallsign()).toBe('W2XYZ');
    expect(state.signedOutNoticeShown()).toBe(false);
  });

  it('is not signed in at start, even with a stored account callsign', () => {
    const state = new AccountSessionState(memoryStore('K1ABC'));
    expect(state.signedInCallsign()).toBe('');
  });

  it('reports the signed-in callsign after sign-in and clears it on sign-out and on a ended session', () => {
    const state = new AccountSessionState(memoryStore(''));
    state.signedIn('K1ABC');
    expect(state.signedInCallsign()).toBe('K1ABC');
    state.signedOut();
    expect(state.signedInCallsign()).toBe('');
    expect(state.accountCallsign()).toBe('K1ABC');
    state.signedIn('K1ABC');
    state.sessionEnded();
    expect(state.signedInCallsign()).toBe('');
    expect(state.accountCallsign()).toBe('K1ABC');
  });

  it('keeps refused writes queued across repeated refusals after sign-out', async () => {
    const state = new AccountSessionState(memoryStore('K1ABC'));
    const store = new MemoryPlayerOutboxStore();
    const refusal = async () => ({ status: 403, text: async () => '{"error":"not_signed_in"}' });
    const api = { putSettings: refusal, postTrainingSession: refusal };
    const outbox = new PlayerOutbox(store, api, () => state.accountCallsign(), () => state.sessionEnded());
    const sessionUpload = (id: string): TrainingSessionUpload => ({
      meta: { id, startedAt: 1, mode: 'receive', playback: 'once', wpm: 20, sidetone: 600, pool: ['K'], targeting: 'keyboard' },
      attempts: [],
    });
    await outbox.queueSession('K1ABC', sessionUpload('s1'));
    await outbox.flush();
    await outbox.queueSession('K1ABC', sessionUpload('s2'));
    await outbox.flush();
    expect((await store.oldest(10)).length).toBe(2);
  });
});

describe('signOutEndingGame', () => {
  function steps(gameRunning: boolean, confirmed: boolean) {
    const log: string[] = [];
    return {
      log,
      steps: {
        gameRunning: () => gameRunning,
        confirmEndGame: () => { log.push('confirm'); return confirmed; },
        endGame: async () => { await Promise.resolve(); log.push('game ended'); },
        signOut: async () => { log.push('signed out'); },
      },
    };
  }

  it('signs out without asking when no game is running', async () => {
    const { log, steps: s } = steps(false, true);
    expect(await signOutEndingGame(s)).toBe('signed-out');
    expect(log).toEqual(['signed out']);
  });

  it('ends the running game before signing out, after the player confirms', async () => {
    const { log, steps: s } = steps(true, true);
    expect(await signOutEndingGame(s)).toBe('signed-out');
    expect(log).toEqual(['confirm', 'game ended', 'signed out']);
  });

  it('leaves the game running and stays signed in when the player cancels', async () => {
    const { log, steps: s } = steps(true, false);
    expect(await signOutEndingGame(s)).toBe('cancelled');
    expect(log).toEqual(['confirm']);
  });
});

describe('confirmTokenFromSearch', () => {
  it('returns the token of the confirm parameter', () => {
    expect(confirmTokenFromSearch('?confirm=abc')).toBe('abc');
  });

  it('returns null when the parameter is empty', () => {
    expect(confirmTokenFromSearch('?confirm=')).toBeNull();
  });

  it('returns null when the parameter is absent', () => {
    expect(confirmTokenFromSearch('?reset=abc')).toBeNull();
  });
});

describe('needsConfirmationAfterSignIn', () => {
  it('is true when the account has a pending email and no confirmed one', () => {
    expect(needsConfirmationAfterSignIn({ kind: 'signed-in', callsign: 'KA7JAS', method: 'password', email: null, pendingEmail: 'op@x.test' })).toBe(true);
  });

  it('is false when the account has a confirmed email', () => {
    expect(needsConfirmationAfterSignIn({ kind: 'signed-in', callsign: 'KA7JAS', method: 'password', email: 'op@x.test', pendingEmail: null })).toBe(false);
  });

  it('is false when the account has a confirmed email and a different pending one', () => {
    expect(needsConfirmationAfterSignIn({ kind: 'signed-in', callsign: 'KA7JAS', method: 'password', email: 'op@x.test', pendingEmail: 'new@x.test' })).toBe(false);
  });

  it('is false when the session cannot be read', () => {
    expect(needsConfirmationAfterSignIn({ kind: 'offline' })).toBe(false);
  });
});

describe('completePasswordSignIn', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  const pendingOnly: WhoAmIResult = { kind: 'signed-in', callsign: 'KA7JAS', method: 'password', email: null, pendingEmail: 'op@x.test' };

  it('establishes the account before it reads the session, then asks for the confirmation step', async () => {
    const events: string[] = [];
    const outcome = await completePasswordSignIn('KA7JAS', (callsign) => events.push(`established ${callsign}`), async () => {
      events.push('read session');
      return pendingOnly;
    });
    expect(outcome).toBe('confirm-email');
    expect(events).toEqual(['established KA7JAS', 'read session']);
  });

  it('finishes without a prompt when the account has a confirmed email', async () => {
    const outcome = await completePasswordSignIn('KA7JAS', () => {}, async () => ({ ...pendingOnly, email: 'op@x.test', pendingEmail: null }));
    expect(outcome).toBe('finished');
  });

  it('stays signed in with no prompt when the session read throws', async () => {
    const established: string[] = [];
    const outcome = await completePasswordSignIn('KA7JAS', (callsign) => established.push(callsign), async () => { throw new Error('network down'); });
    expect(outcome).toBe('finished');
    expect(established).toEqual(['KA7JAS']);
  });
});
