/**
 * Account screens: registration, sign-in, password-reset request, new password, change email and confirm email. Each returns a
 * card element and runs its requests through an AccountApi. The panels own the form state and the copy shown for each
 * result; the callers own what happens after success (where the player goes next). The exported outcome functions hold
 * the decisions a panel makes from a result, so they can be tested without a DOM.
 */
import type { AccountApi, AccountResult } from '../training/accountApi';
import { completePasswordSignIn } from '../training/accountSession';
import { MAX_NAME_LENGTH, cleanName } from '../training/highscores';
import { esc } from './escape';
import { renderGoogleButton } from './googleButton';
import {
  callsignRequiredText,
  confirmAfterSignInText,
  confirmEmailHeading,
  confirmEmailPrompt,
  confirmationRenewedText,
  confirmationSentText,
  continueLabel,
  emailChangedText,
  emailConfirmedText,
  googleCallsignFirstText,
  googleRegistrationHeading,
  googleUnavailableText,
  linkExpiredResendLabel,
  noAccountPrompt,
  noGoogleAccountText,
  offlineText,
  passwordResetSentText,
  refusalText,
  registeredElsewhereText,
  registeredText,
  registrationBenefits,
  registrationHeading,
  requestNewResetLinkText,
  resendLabel,
  unexpectedFailureText,
} from './accountText';

export interface RegistrationPanelOptions {
  callsign: string;
  googleClientId: string;
  api: AccountApi;
  onRegistered: (callsign: string) => void;
  onSkip: () => void;
  /** Text of the skip control, e.g. skipLine(callsign). */
  skipLabel: string;
}

export interface ConfirmEmailPanelOptions {
  api: AccountApi;
  /** The token from the mailed confirmation link. */
  token: string;
  onDone: () => void;
  /** Runs once the link has reached an answer that retrying cannot change: confirmed, or refused for a reason other than expiry. */
  onSettled?: () => void;
}

export interface SignInPanelOptions {
  googleClientId: string;
  api: AccountApi;
  /** The callsign stored in this browser, or null when it has none. */
  browserCallsign: string | null;
  /** Runs as soon as the server accepts a sign-in: the browser takes on the account. */
  onSignedIn: (callsign: string) => void;
  /** Runs when the sign-in page is done: right after onSignedIn, or after the confirmation step. Navigation only. */
  onSignInFinished: () => void;
  /** Registers the browser's callsign under a Google credential that has no account yet. */
  onRegisterWithGoogle: (credential: string) => void;
  /** Opens registration for a password or Google account. */
  onRegister: () => void;
  onForgot: () => void;
  onCancel: () => void;
}

export interface PasswordResetRequestPanelOptions {
  api: AccountApi;
  onDone: () => void;
}

export interface NewPasswordPanelOptions {
  token: string;
  api: AccountApi;
  onDone: () => void;
}

export interface ChangeEmailPanelOptions {
  api: AccountApi;
  /** The confirmed email on the account, shown above the field. Null while the account has none confirmed yet. */
  currentEmail: string | null;
  onDone: () => void;
}

type FailedResult = Exclude<AccountResult, { kind: 'ok' }>;

/** A status line: its text, and whether it takes the danger colour. */
export interface StatusLine {
  text: string;
  isError: boolean;
}

/** Writes a status line; error lines take the danger colour. */
function showMessage(line: HTMLElement, text: string, isError: boolean): void {
  line.textContent = text;
  line.classList.toggle('error', isError);
}

/** The one-line message for a result that did not succeed. */
function failureText(result: FailedResult): string {
  return result.kind === 'offline' ? offlineText : refusalText(result.error);
}

/** The status line for a request that mails a new confirmation link. */
export function resendResultText(result: AccountResult): StatusLine {
  if (result.kind === 'ok') return { text: confirmationSentText, isError: false };
  return { text: failureText(result), isError: true };
}

/** The outcome of a mailed confirmation link. `renewable` means the link has expired and a new one can be requested. */
export type ConfirmEmailOutcome =
  | { kind: 'confirmed'; text: string }
  | { kind: 'renewable'; text: string }
  | { kind: 'failed'; text: string };

/** Confirms the address for a mailed token. Only an expired link offers a new one. */
export async function confirmEmailOutcome(api: Pick<AccountApi, 'confirmEmail'>, token: string): Promise<ConfirmEmailOutcome> {
  const result = await api.confirmEmail(token);
  if (result.kind === 'confirmed') return { kind: 'confirmed', text: emailConfirmedText(result.email, result.callsign) };
  if (result.kind === 'offline') return { kind: 'failed', text: offlineText };
  if (result.error === 'link_expired') return { kind: 'renewable', text: refusalText(result.error) };
  return { kind: 'failed', text: refusalText(result.error) };
}

/**
 * True when the outcome ends the link's use: it is confirmed, or refused for a reason a retry cannot change. An expired
 * link is not ended, since it can be renewed from the same token, and neither is an unreachable server.
 */
export function confirmOutcomeEndsLink(outcome: ConfirmEmailOutcome): boolean {
  return outcome.kind === 'confirmed' || (outcome.kind === 'failed' && outcome.text !== offlineText);
}

/**
 * The status line after a request for a new confirmation link. A request that cannot be made (offline, or a status other
 * than 202) throws in AccountApi; it shows the offline line, the same as a password-reset request.
 */
export async function renewConfirmation(api: Pick<AccountApi, 'resendConfirmationByToken'>, token: string): Promise<StatusLine> {
  try {
    await api.resendConfirmationByToken(token);
  } catch {
    return { text: offlineText, isError: true };
  }
  return { text: confirmationRenewedText, isError: false };
}

/** True when a change-email result clears the password field: the password was refused, so it must be typed again. */
export function clearsPasswordAfter(result: AccountResult): boolean {
  return result.kind === 'refused' && result.error === 'bad_credentials';
}

/** The message for a failed new-password request. Under an invalid token it also says where to request a new link. */
export function newPasswordFailureText(result: FailedResult): string {
  if (result.kind === 'refused' && result.error === 'invalid_token') return `${refusalText(result.error)} ${requestNewResetLinkText}`;
  return failureText(result);
}

/** The callsign of a successful account write. The server sends it on every write that signs in. */
function callsignOf(result: AccountResult & { kind: 'ok' }): string {
  if (result.callsign === null) throw new Error('account write: ok result carries no callsign');
  return result.callsign;
}

/**
 * Runs one account request for a panel. Every button in the panel is disabled while the request runs, so a second
 * submit cannot start. A throw from the request (a server error or a malformed response) shows a one-line message,
 * is logged, and leaves the panel usable. Buttons return to the state they had before the request.
 */
async function runPanelRequest(panel: HTMLElement, message: HTMLElement, request: () => Promise<void>): Promise<void> {
  const buttons = [...panel.querySelectorAll<HTMLButtonElement>('button')];
  const wasDisabled = buttons.map((button) => button.disabled);
  for (const button of buttons) button.disabled = true;
  try {
    await request();
  } catch (error) {
    console.error('account request failed', error);
    showMessage(message, unexpectedFailureText, true);
  } finally {
    buttons.forEach((button, index) => { button.disabled = wasDisabled[index]!; });
  }
}

/** Width of the Google button, in px. The account column in style.css (--account-column) has the same width. */
const GOOGLE_BUTTON_WIDTH_PX = 320;

/** Renders the Google button into `host`. If the script cannot load, the host is hidden and `note` shows. */
function mountGoogleButton(host: HTMLElement, note: HTMLElement, googleClientId: string, onCredential: (credential: string) => void): void {
  renderGoogleButton(host, googleClientId, GOOGLE_BUTTON_WIDTH_PX, onCredential).catch(() => {
    host.hidden = true;
    note.hidden = false;
  });
}

export function registrationPanel(options: RegistrationPanelOptions): HTMLElement {
  const { callsign, api, onRegistered } = options;
  const el = document.createElement('div');
  el.className = 'card account-panel';
  el.innerHTML = `
    <h2>${esc(registrationHeading(callsign))}</h2>
    <ul class="account-benefits">${registrationBenefits(callsign).map((line) => `<li>✓ ${esc(line)}</li>`).join('')}</ul>
    <div class="account-google"></div>
    <p class="account-small account-google-note" hidden>${esc(googleUnavailableText)}</p>
    <p class="account-divider">── or ──</p>
    <form class="account-form">
      <label class="account-field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
      <p class="account-hint">Used only to send password-reset links.</p>
      <label class="account-field"><span>Password</span><input name="password" type="password" autocomplete="new-password" required></label>
      <div class="row"><button type="submit">Register</button></div>
    </form>
    <p class="account-message" role="status"></p>
    <div class="row account-continue" hidden><button type="button" class="account-continue-button">${esc(continueLabel)}</button></div>
    <p class="account-small">We use a cookie to keep you signed in.</p>
    <p><button type="button" class="link account-skip">${esc(options.skipLabel)}</button></p>`;

  const message = el.querySelector<HTMLElement>('.account-message')!;
  const form = el.querySelector<HTMLFormElement>('.account-form')!;
  const continueRow = el.querySelector<HTMLElement>('.account-continue')!;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void runPanelRequest(el, message, async () => {
      const fields = new FormData(form);
      const email = String(fields.get('email')).trim();
      const result = await api.register(callsign, String(fields.get('password')), email);
      if (result.kind !== 'ok') {
        showMessage(message, failureText(result), true);
        return;
      }
      showMessage(message, registeredText(email), false);
      form.hidden = true;
      continueRow.hidden = false;
    });
  });

  el.querySelector('.account-continue-button')!.addEventListener('click', () => onRegistered(callsign));

  mountGoogleButton(el.querySelector<HTMLElement>('.account-google')!, el.querySelector<HTMLElement>('.account-google-note')!, options.googleClientId, (credential) => {
    void runPanelRequest(el, message, async () => {
      const result = await api.google(credential, 'register', callsign);
      if (result.kind !== 'ok') {
        showMessage(message, failureText(result), true);
        return;
      }
      onRegistered(callsign);
    });
  });

  el.querySelector('.account-skip')!.addEventListener('click', options.onSkip);
  return el;
}

export function signInPanel(options: SignInPanelOptions): HTMLElement {
  const { api, browserCallsign, onSignedIn, onSignInFinished } = options;
  const el = document.createElement('div');
  el.className = 'card account-panel';
  el.innerHTML = `
    <h2 class="account-heading">SIGN IN</h2>
    <div class="account-sign-in">
      <div class="account-google"></div>
      <p class="account-small account-google-note" hidden>${esc(googleUnavailableText)}</p>
      <p class="account-divider">── or ──</p>
      <form class="account-form">
        <label class="account-field"><span>Callsign or email</span><input name="username" type="text" autocomplete="username" required></label>
        <label class="account-field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
        <div class="row"><button type="submit">Sign in</button><button type="button" class="link account-forgot">Forgot password</button></div>
      </form>
      <p class="account-switch">${esc(noAccountPrompt)} <button type="button" class="link account-register">Register</button></p>
    </div>
    <div class="account-confirm-step" hidden>
      <p class="account-small">${esc(confirmAfterSignInText)}</p>
      <div class="row"><button type="button" class="account-confirm-resend">${esc(resendLabel)}</button><button type="button" class="account-confirm-continue">${esc(continueLabel)}</button></div>
    </div>
    <div class="account-no-google" hidden>
      <p class="account-no-google-text"></p>
      <div class="account-form account-callsign-row" hidden>
        <label class="account-field"><span>Callsign</span><input name="callsign" type="text" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" spellcheck="false"></label>
      </div>
      <div class="row"><button type="button" class="account-register-google">Register</button><button type="button" class="link account-no-google-back">Back</button></div>
    </div>
    <p class="account-message" role="status"></p>
    <p class="account-cancel-row"><button type="button" class="link account-cancel">Cancel</button></p>`;

  const heading = el.querySelector<HTMLElement>('.account-heading')!;
  const message = el.querySelector<HTMLElement>('.account-message')!;
  const form = el.querySelector<HTMLFormElement>('.account-form')!;
  const signInSection = el.querySelector<HTMLElement>('.account-sign-in')!;
  const confirmStep = el.querySelector<HTMLElement>('.account-confirm-step')!;
  const cancelRow = el.querySelector<HTMLElement>('.account-cancel-row')!;
  const noGoogleSection = el.querySelector<HTMLElement>('.account-no-google')!;
  const noGoogleText = el.querySelector<HTMLElement>('.account-no-google-text')!;
  const callsignRow = el.querySelector<HTMLElement>('.account-callsign-row')!;
  const callsignInput = el.querySelector<HTMLInputElement>('input[name=callsign]')!;
  /** Shows either the sign-in form or the step that asks whether to register a new Google login. */
  const showGoogleRegistrationStep = (shown: boolean): void => {
    heading.textContent = shown ? googleRegistrationHeading : 'SIGN IN';
    signInSection.hidden = shown;
    cancelRow.hidden = shown;
    noGoogleSection.hidden = !shown;
    showMessage(message, '', false);
  };
  /** The Google credential waiting for a registration decision; null while the no-account section is hidden. */
  let credentialAwaitingRegistration: string | null = null;
  /** True when the Register action needs a callsign typed in the panel, because the browser has none usable. */
  let callsignNeeded = false;

  /** Shows the step that offers a new confirmation link before the sign-in finishes. */
  const showConfirmationStep = (): void => {
    signInSection.hidden = true;
    cancelRow.hidden = true;
    confirmStep.hidden = false;
    showMessage(message, '', false);
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void runPanelRequest(el, message, async () => {
      const fields = new FormData(form);
      const result = await api.signIn(String(fields.get('username')).trim(), String(fields.get('password')));
      if (result.kind !== 'ok') {
        showMessage(message, failureText(result), true);
        return;
      }
      const outcome = await completePasswordSignIn(callsignOf(result), onSignedIn, () => api.whoAmI());
      if (outcome === 'confirm-email') showConfirmationStep();
      else onSignInFinished();
    });
  });

  el.querySelector('.account-confirm-resend')!.addEventListener('click', () => {
    void runPanelRequest(el, message, async () => {
      const line = resendResultText(await api.resendMyConfirmation());
      showMessage(message, line.text, line.isError);
    });
  });
  el.querySelector('.account-confirm-continue')!.addEventListener('click', () => {
    onSignInFinished();
  });

  /** Asks whether the browser's callsign can take a new Google registration, then shows the no-account section. */
  const offerGoogleRegistration = async (credential: string): Promise<void> => {
    credentialAwaitingRegistration = credential;
    if (browserCallsign === null) {
      callsignNeeded = true;
    } else {
      const registered = await api.isRegistered(browserCallsign);
      if (registered === 'offline') {
        showMessage(message, offlineText, true);
        return;
      }
      callsignNeeded = registered;
    }
    noGoogleText.textContent = callsignNeeded || browserCallsign === null ? googleCallsignFirstText : noGoogleAccountText(browserCallsign);
    callsignRow.hidden = !callsignNeeded;
    showGoogleRegistrationStep(true);
  };

  mountGoogleButton(el.querySelector<HTMLElement>('.account-google')!, el.querySelector<HTMLElement>('.account-google-note')!, options.googleClientId, (credential) => {
    void runPanelRequest(el, message, async () => {
      const result = await api.google(credential, 'sign-in');
      if (result.kind === 'refused' && result.error === 'no_account') {
        await offerGoogleRegistration(credential);
        return;
      }
      if (result.kind !== 'ok') {
        showMessage(message, failureText(result), true);
        return;
      }
      onSignedIn(callsignOf(result));
      onSignInFinished();
    });
  });

  el.querySelector('.account-register-google')!.addEventListener('click', () => {
    if (credentialAwaitingRegistration === null) return;
    const credential = credentialAwaitingRegistration;
    if (!callsignNeeded) {
      options.onRegisterWithGoogle(credential);
      return;
    }
    void runPanelRequest(el, message, async () => {
      const callsign = cleanName(callsignInput.value);
      if (callsign === '') {
        showMessage(message, callsignRequiredText, true);
        return;
      }
      const registered = await api.isRegistered(callsign);
      if (registered === 'offline') {
        showMessage(message, offlineText, true);
        return;
      }
      if (registered) {
        showMessage(message, registeredElsewhereText, true);
        return;
      }
      const result = await api.google(credential, 'register', callsign);
      if (result.kind !== 'ok') {
        showMessage(message, failureText(result), true);
        return;
      }
      onSignedIn(callsignOf(result));
      onSignInFinished();
    });
  });

  el.querySelector('.account-no-google-back')!.addEventListener('click', () => {
    credentialAwaitingRegistration = null;
    showGoogleRegistrationStep(false);
  });
  el.querySelector('.account-register')!.addEventListener('click', options.onRegister);
  el.querySelector('.account-forgot')!.addEventListener('click', options.onForgot);
  el.querySelector('.account-cancel')!.addEventListener('click', options.onCancel);
  return el;
}

export function passwordResetRequestPanel(options: PasswordResetRequestPanelOptions): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card account-panel';
  el.innerHTML = `
    <h2>RESET PASSWORD</h2>
    <form class="account-form">
      <label class="account-field"><span>Callsign or email</span><input name="usernameOrEmail" type="text" autocomplete="username" required></label>
      <div class="row"><button type="submit">Send reset link</button><button type="button" class="link account-done">Back</button></div>
    </form>
    <p class="account-message" role="status"></p>`;

  const message = el.querySelector<HTMLElement>('.account-message')!;
  const form = el.querySelector<HTMLFormElement>('.account-form')!;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void runPanelRequest(el, message, async () => {
      const usernameOrEmail = String(new FormData(form).get('usernameOrEmail')).trim();
      try {
        await options.api.requestPasswordReset(usernameOrEmail);
      } catch {
        showMessage(message, offlineText, true);
        return;
      }
      showMessage(message, passwordResetSentText, false);
    });
  });

  el.querySelector('.account-done')!.addEventListener('click', options.onDone);
  return el;
}

export function newPasswordPanel(options: NewPasswordPanelOptions): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card account-panel';
  el.innerHTML = `
    <h2>NEW PASSWORD</h2>
    <form class="account-form">
      <label class="account-field"><span>New password</span><input name="password" type="password" autocomplete="new-password" required></label>
      <div class="row"><button type="submit">Set password</button></div>
    </form>
    <p class="account-message" role="status"></p>`;

  const message = el.querySelector<HTMLElement>('.account-message')!;
  const form = el.querySelector<HTMLFormElement>('.account-form')!;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void runPanelRequest(el, message, async () => {
      const password = String(new FormData(form).get('password'));
      const result = await options.api.resetPassword(options.token, password);
      if (result.kind !== 'ok') {
        showMessage(message, newPasswordFailureText(result), true);
        return;
      }
      options.onDone();
    });
  });
  return el;
}

export function changeEmailPanel(options: ChangeEmailPanelOptions): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card account-panel';
  el.innerHTML = `
    <h2>CHANGE EMAIL</h2>
    <p class="account-hint account-current-line" ${options.currentEmail === null ? 'hidden' : ''}>Current email: <span class="account-current-email">${esc(options.currentEmail ?? '')}</span></p>
    <form class="account-form">
      <label class="account-field"><span>New email</span><input name="email" type="email" autocomplete="email" required></label>
      <label class="account-field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
      <div class="row"><button type="submit">Change email</button><button type="button" class="link account-done">Back</button></div>
    </form>
    <p class="account-message" role="status"></p>`;

  const message = el.querySelector<HTMLElement>('.account-message')!;
  const form = el.querySelector<HTMLFormElement>('.account-form')!;

  // The current line keeps the confirmed address: the old address stays until the new one is confirmed.
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void runPanelRequest(el, message, async () => {
      const fields = new FormData(form);
      const email = String(fields.get('email')).trim();
      const result = await options.api.changeEmail(email, String(fields.get('password')));
      if (result.kind !== 'ok') {
        if (clearsPasswordAfter(result)) form.querySelector<HTMLInputElement>('input[name=password]')!.value = '';
        showMessage(message, failureText(result), true);
        return;
      }
      form.reset();
      showMessage(message, emailChangedText(email.toLowerCase()), false);
    });
  });

  el.querySelector('.account-done')!.addEventListener('click', options.onDone);
  return el;
}

/**
 * The page a mailed confirmation link opens. Confirming is a POST made by the Confirm button, so opening the link changes
 * nothing. An expired link offers a new one; a finished confirmation offers Continue.
 */
export function confirmEmailPanel(options: ConfirmEmailPanelOptions): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card account-panel';
  el.innerHTML = `
    <h2>${esc(confirmEmailHeading)}</h2>
    <p class="account-hint">${esc(confirmEmailPrompt)}</p>
    <form class="account-form">
      <div class="row"><button type="submit">Confirm</button></div>
    </form>
    <p class="account-message" role="status"></p>
    <div class="row account-renew" hidden><button type="button" class="account-renew-button">${esc(linkExpiredResendLabel)}</button></div>
    <div class="row account-continue" hidden><button type="button" class="account-continue-button">${esc(continueLabel)}</button></div>`;

  const message = el.querySelector<HTMLElement>('.account-message')!;
  const form = el.querySelector<HTMLFormElement>('.account-form')!;
  const renewRow = el.querySelector<HTMLElement>('.account-renew')!;
  const continueRow = el.querySelector<HTMLElement>('.account-continue')!;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void runPanelRequest(el, message, async () => {
      const outcome = await confirmEmailOutcome(options.api, options.token);
      if (confirmOutcomeEndsLink(outcome)) options.onSettled?.();
      if (outcome.kind === 'confirmed') {
        showMessage(message, outcome.text, false);
        form.hidden = true;
        continueRow.hidden = false;
        return;
      }
      showMessage(message, outcome.text, true);
      if (outcome.kind === 'renewable') {
        form.hidden = true;
        renewRow.hidden = false;
      }
    });
  });

  el.querySelector('.account-renew-button')!.addEventListener('click', () => {
    void runPanelRequest(el, message, async () => {
      const line = await renewConfirmation(options.api, options.token);
      showMessage(message, line.text, line.isError);
    });
  });
  el.querySelector('.account-continue-button')!.addEventListener('click', options.onDone);
  return el;
}
