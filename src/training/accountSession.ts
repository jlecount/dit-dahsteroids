/**
 * Rules for how the browser's account session shapes the local callsign and the title and game-over screens.
 * Pure: no fetch, no storage. The requests belong to accountApi.ts; the storage belongs to ui/storage.ts.
 */
import type { WhoAmIResult } from './accountApi';

/**
 * The callsign to use after reading the session on load. A signed-in session with a different callsign replaces the
 * local one (`adopt` is true); every other session keeps the local callsign.
 */
export function callsignAfterWhoAmI(local: string, who: WhoAmIResult): { callsign: string; adopt: boolean } {
  if (who.kind === 'signed-in' && who.callsign !== local) return { callsign: who.callsign, adopt: true };
  return { callsign: local, adopt: false };
}

/** True only for a non-empty callsign that is known to have no account. An unknown status (offline) shows no nudge. */
export function showNudge(callsign: string, registered: boolean | 'offline'): boolean {
  return callsign !== '' && registered === false;
}

/**
 * True when setup shows the registration step after the callsign: every callsign without an account, and a callsign whose
 * status is unknown. Skipped only when the callsign is registered to the account this browser's session is signed in to.
 */
export function registrationStepRequired(callsign: string, accountCallsign: string, registered: boolean | 'offline'): boolean {
  return !(registered === true && callsign === accountCallsign);
}

/** The token of a `?reset=` parameter, or null when the parameter is absent or empty. */
export function resetTokenFromSearch(search: string): string | null {
  const token = new URLSearchParams(search).get('reset');
  return token === null || token === '' ? null : token;
}

/** The token of a `?confirm=` parameter, or null when the parameter is absent or empty. */
export function confirmTokenFromSearch(search: string): string | null {
  const token = new URLSearchParams(search).get('confirm');
  return token === null || token === '' ? null : token;
}

/**
 * True when a session read after a password sign-in shows an account whose only email is still pending. Its password
 * resets have no address until the pending one is confirmed. An unreadable session does not prompt.
 */
export function needsConfirmationAfterSignIn(who: WhoAmIResult): boolean {
  return who.kind === 'signed-in' && who.email === null && who.pendingEmail !== null;
}

/**
 * Finishes a password sign-in the server accepted. The account is established first, so a failed session read or an
 * early exit from the confirmation step leaves the browser signed in. Returns 'confirm-email' when the player is
 * offered the confirmation step, 'finished' otherwise. A session read that throws is logged and does not prompt.
 */
export async function completePasswordSignIn(
  callsign: string,
  establish: (callsign: string) => void,
  readSession: () => Promise<WhoAmIResult>,
): Promise<'confirm-email' | 'finished'> {
  establish(callsign);
  let who: WhoAmIResult;
  try {
    who = await readSession();
  } catch (err) {
    console.error('account: session read after sign-in failed', err);
    return 'finished';
  }
  return needsConfirmationAfterSignIn(who) ? 'confirm-email' : 'finished';
}

/** Where the account callsign is persisted. */
export interface AccountCallsignStore {
  load(): string;
  save(callsign: string): void;
}

/**
 * The browser's account state: the callsign of the last sign-in or registration, and whether the signed-out notice
 * shows. The account callsign is kept when the session ends or the player signs out, so refused writes for that
 * callsign stay queued until the next sign-in. It changes only when an account signs in or registers.
 */
export class AccountSessionState {
  private readonly store: AccountCallsignStore;
  private noticeShown = false;
  private signedInAs = '';

  constructor(store: AccountCallsignStore) {
    this.store = store;
  }

  accountCallsign(): string {
    return this.store.load();
  }

  /** True after the server refuses a write as signed out, until the next sign-in. */
  signedOutNoticeShown(): boolean {
    return this.noticeShown;
  }

  /** The callsign this browser is signed in as now, or ''. Unlike accountCallsign, it is empty after sign-out and after the session ends, and at page load until the session read. */
  signedInCallsign(): string {
    return this.signedInAs;
  }

  /** A sign-in, registration, or a session read that adopts this account. */
  signedIn(callsign: string): void {
    this.store.save(callsign);
    this.signedInAs = callsign;
    this.noticeShown = false;
  }

  /** The server refused a write, or a session read found the session ended. The account callsign stays. */
  sessionEnded(): void {
    this.signedInAs = '';
    this.noticeShown = true;
  }

  /** The player chose Sign out. The account callsign stays so refused writes stay queued; the notice does not show. */
  signedOut(): void {
    this.signedInAs = '';
  }
}

/** The steps of choosing Sign out, supplied by the page. */
export interface SignOutSteps {
  /** True while a real game is running or paused. */
  gameRunning: () => boolean;
  /** Asks the player whether to end the running game. */
  confirmEndGame: () => boolean;
  /** Ends the running game; resolves after its final chunk has been queued and a send has been attempted. */
  endGame: () => Promise<void>;
  /** Ends the session on the server. */
  signOut: () => Promise<void>;
}

/**
 * Signs out. A running game is ended first, after the player confirms, so its final chunk is sent while the session
 * still owns the callsign; a game left running would produce chunks the server refuses as signed out.
 */
export async function signOutEndingGame(steps: SignOutSteps): Promise<'signed-out' | 'cancelled'> {
  if (steps.gameRunning()) {
    if (!steps.confirmEndGame()) return 'cancelled';
    await steps.endGame();
  }
  await steps.signOut();
  return 'signed-out';
}
