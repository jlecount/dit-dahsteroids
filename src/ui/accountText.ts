/**
 * Copy for the account screens (registration, sign-in, password reset) and the game-over nudge.
 * Pure: no DOM. Strings are fixed by the design spec; the refusal lines map server error codes to player-facing text.
 */

export function registrationHeading(callsign: string): string {
  return `CLAIM YOUR CALLSIGN: ${callsign}`;
}

/** The three benefit lines on the registration screen, in display order. The first names the callsign. */
export function registrationBenefits(callsign: string): readonly string[] {
  return [
    `Play on any computer: sign in and you're ${callsign} there too`,
    'Your name on the leaderboard is yours alone',
    'Settings saved to your account',
  ];
}

export function skipLine(callsign: string): string {
  return `Skip, play now: anyone can still post as ${callsign}`;
}

export function noGoogleAccountText(callsign: string): string {
  return `No account uses this Google login. Register ${callsign} with it?`;
}

/** The registered-elsewhere line split around "Sign in", so setup can show those words as a link to the sign-in page. */
export const registeredElsewhereParts = { before: 'That callsign is registered. ', link: 'Sign in', after: ' or pick another.' } as const;

export const registeredElsewhereText = registeredElsewhereParts.before + registeredElsewhereParts.link + registeredElsewhereParts.after;

export const signedOutNotice = 'Signed out. Sign in to save your scores.';

export function nudgeText(callsign: string): string {
  return `◆ ${callsign} isn't registered. Anyone can post as it.`;
}

const refusalMessages: ReadonlyMap<string, string> = new Map([
  ['callsign_taken', 'That callsign is already registered.'],
  ['email_taken', 'That email already has an account.'],
  ['bad_password', 'The password must be 8 to 200 characters.'],
  ['bad_email', 'Enter a valid email address.'],
  ['bad_credentials', 'That callsign or email and password do not match.'],
  ['invalid_token', 'That reset link is invalid or has already been used.'],
  ['bad_google_token', 'Google sign-in could not be verified. Try again.'],
  ['bad callsign', 'That callsign is not allowed. Use letters, digits, / or -.'],
  ['bad request', 'The request was not understood. Try again.'],
  ['google_account', 'This account signs in with Google. Use Google to sign in.'],
  ['rate limited', 'Too many attempts. Wait a minute and try again.'],
  ['unsupported media type', 'The request could not be sent. Reload the page and try again.'],
  ['not_signed_in', 'Sign in to change this.'],
  ['no_account', 'No account uses this Google login.'],
  ['not found', 'Not found. Reload the page and try again.'],
  ['method not allowed', 'The request could not be sent. Reload the page and try again.'],
]);

/** The one-line message for a refusal code from the account endpoints. Throws on a code the client does not know. */
export function refusalText(error: string): string {
  const message = refusalMessages.get(error);
  if (message === undefined) throw new Error(`refusalText: unknown refusal code ${error}`);
  return message;
}

export const offlineText = 'No connection to the server. Try again when you are online.';

export const passwordResetSentText = 'If an account matches, a reset link is on its way.';

export function registeredText(email: string): string {
  return `Registered. Password-reset links go to ${email}.`;
}

export function emailChangedText(email: string): string {
  return `Email changed. Password-reset links go to ${email}.`;
}

export const googleUnavailableText = 'Google sign-in is unavailable. Use a password instead.';

export const googleCallsignFirstText = 'No account uses this Google login. Enter a callsign to register it with.';

export const callsignRequiredText = 'A callsign is required: letters, digits, / or -.';

/** Shown when an account request throws (a server error or a malformed response). */
export const unexpectedFailureText = 'Something went wrong. Try again.';

export const continueLabel = 'Continue';

/** Text before the Register link under the sign-in form. */
export const noAccountPrompt = 'No account?';

/** Heading of the sign-in panel while it asks whether to register a new Google login. */
export const googleRegistrationHeading = 'REGISTER WITH GOOGLE';

/** The title-screen link to the sign-in panel, which also leads to registration. */
export const signInLinkLabel = 'Sign in / Register';
