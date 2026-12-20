/**
 * Account screens: registration, sign-in, password-reset request, new password and change email. Each returns a card element and
 * runs its requests through an AccountApi. The panels own the form state and the copy shown for each result; the
 * callers own what happens after success (where the player goes next).
 */
import type { AccountApi, AccountResult } from '../training/accountApi';
import { MAX_NAME_LENGTH, cleanName } from '../training/highscores';
import { esc } from './escape';
import { renderGoogleButton } from './googleButton';
import {
  callsignRequiredText,
  continueLabel,
  emailChangedText,
  googleCallsignFirstText,
  googleRegistrationHeading,
  googleUnavailableText,
  noAccountPrompt,
  noGoogleAccountText,
  offlineText,
  passwordResetSentText,
  refusalText,
  registeredElsewhereText,
  registeredText,
  registrationBenefits,
  registrationHeading,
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

export interface SignInPanelOptions {
  googleClientId: string;
  api: AccountApi;
  /** The callsign stored in this browser, or null when it has none. */
  browserCallsign: string | null;
  onSignedIn: (callsign: string) => void;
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
  /** The email on the account now, shown above the field. */
  currentEmail: string;
  onDone: () => void;
}

type FailedResult = Exclude<AccountResult, { kind: 'ok' }>;

/** Writes a status line; error lines take the danger colour. */
function showMessage(line: HTMLElement, text: string, isError: boolean): void {
  line.textContent = text;
  line.classList.toggle('error', isError);
}

/** The one-line message for a result that did not succeed. */
function failureText(result: FailedResult): string {
  return result.kind === 'offline' ? offlineText : refusalText(result.error);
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
      <label class="account-field"><span>Password</span><input name="password" type="password" autocomplete="new-password" required></label>
      <label class="account-field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
      <p class="account-hint">Used only to send password-reset links.</p>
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
  const { api, browserCallsign, onSignedIn } = options;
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

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void runPanelRequest(el, message, async () => {
      const fields = new FormData(form);
      const result = await api.signIn(String(fields.get('username')).trim(), String(fields.get('password')));
      if (result.kind !== 'ok') {
        showMessage(message, failureText(result), true);
        return;
      }
      onSignedIn(callsignOf(result));
    });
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
        showMessage(message, failureText(result), true);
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
    <p class="account-hint">Current email: <span class="account-current-email">${esc(options.currentEmail)}</span></p>
    <form class="account-form">
      <label class="account-field"><span>New email</span><input name="email" type="email" autocomplete="email" required></label>
      <div class="row"><button type="submit">Change email</button><button type="button" class="link account-done">Back</button></div>
    </form>
    <p class="account-message" role="status"></p>`;

  const message = el.querySelector<HTMLElement>('.account-message')!;
  const form = el.querySelector<HTMLFormElement>('.account-form')!;
  const currentEmail = el.querySelector<HTMLElement>('.account-current-email')!;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void runPanelRequest(el, message, async () => {
      const email = String(new FormData(form).get('email')).trim();
      const result = await options.api.changeEmail(email);
      if (result.kind !== 'ok') {
        showMessage(message, failureText(result), true);
        return;
      }
      currentEmail.textContent = email.toLowerCase();
      form.reset();
      showMessage(message, emailChangedText(email.toLowerCase()), false);
    });
  });

  el.querySelector('.account-done')!.addEventListener('click', options.onDone);
  return el;
}
