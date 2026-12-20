import { describe, expect, it } from 'vitest';
import * as accountTextExports from '../src/ui/accountText';
import {
  callsignRequiredText,
  continueLabel,
  unexpectedFailureText,
  googleCallsignFirstText,
  googleRegistrationHeading,
  noAccountPrompt,
  signInLinkLabel,
  googleUnavailableText,
  nudgeText,
  noGoogleAccountText,
  offlineText,
  passwordResetSentText,
  refusalText,
  registeredElsewhereParts,
  registeredElsewhereText,
  registeredText,
  emailChangedText,
  confirmAfterSignInText,
  confirmEmailHeading,
  confirmEmailPrompt,
  confirmationRenewedText,
  confirmationSentText,
  emailConfirmedText,
  linkExpiredResendLabel,
  requestNewResetLinkText,
  resendLabel,
  resetGoesToText,
  unconfirmedEmailText,
  emailStatusLine,
  registrationBenefits,
  registrationHeading,
  signedOutNotice,
  skipLine,
} from '../src/ui/accountText';

describe('accountText', () => {
  it('builds the registration heading from the callsign', () => {
    expect(registrationHeading('KA7JAS')).toBe('CLAIM YOUR CALLSIGN: KA7JAS');
  });

  it('lists the three registration benefits verbatim', () => {
    expect(registrationBenefits('KA7JAS')).toEqual([
      "Play on any computer: sign in and you're KA7JAS there too",
      'Your name on the leaderboard is yours alone',
      'Settings saved to your account',
    ]);
  });

  it('builds the skip line from the callsign', () => {
    expect(skipLine('KA7JAS')).toBe('Skip, play now: anyone can still post as KA7JAS');
  });

  it('builds the no-Google-account line from the callsign', () => {
    expect(noGoogleAccountText('KA7JAS')).toBe('No account uses this Google login. Register KA7JAS with it?');
  });

  it('holds the registered-elsewhere line', () => {
    expect(registeredElsewhereText).toBe('That callsign is registered. Sign in or pick another.');
  });

  it('splits the registered-elsewhere line around its Sign in link', () => {
    const { before, link, after } = registeredElsewhereParts;
    expect(link).toBe('Sign in');
    expect(before + link + after).toBe(registeredElsewhereText);
  });

  it('holds the signed-out notice', () => {
    expect(signedOutNotice).toBe('Signed out. Sign in to save your scores.');
  });

  it('builds the game-over nudge from the callsign', () => {
    expect(nudgeText('KA7JAS')).toBe("◆ KA7JAS isn't registered. Anyone can post as it.");
  });

  it('maps every known refusal code to a line', () => {
    for (const code of ['callsign_taken', 'email_taken', 'bad_password', 'bad_email', 'bad_credentials', 'invalid_token', 'bad_google_token']) {
      expect(refusalText(code).length).toBeGreaterThan(0);
    }
  });

  it('throws on an unknown refusal code', () => {
    expect(() => refusalText('nope')).toThrow();
  });
});

describe('accountText panel messages', () => {
  it('holds the offline line', () => {
    expect(offlineText).toBe('No connection to the server. Try again when you are online.');
  });

  it('holds the password-reset confirmation', () => {
    expect(passwordResetSentText).toBe('If an account matches, a reset link is on its way.');
  });

  it('no longer holds a callsign hint for accounts that registered before 1.8.0', () => {
    expect('passwordResetBeforeConfirmationHint' in accountTextExports).toBe(false);
  });

  it('builds the registered confirmation from the email', () => {
    expect(registeredText('player@example.com')).toBe('Registered. Confirm your email: a link is on its way to player@example.com.');
  });

  it('builds the email-changed confirmation from the new email', () => {
    expect(emailChangedText('new@example.com')).toBe('Confirm the new address: a link is on its way to new@example.com.');
  });

  it('holds the confirmation-sent line', () => {
    expect(confirmationSentText).toBe('A new link is on its way.');
  });

  it('holds the renewed-link line', () => {
    expect(confirmationRenewedText).toBe('If the link can still be renewed, a new one is on its way.');
  });

  it('holds the resend button label', () => {
    expect(resendLabel).toBe('Resend');
  });

  it('holds the expired-link resend label', () => {
    expect(linkExpiredResendLabel).toBe('Send a new link');
  });
});

describe('accountText confirmation messages', () => {
  it('heads the confirmation screen', () => {
    expect(confirmEmailHeading).toBe('CONFIRM EMAIL');
  });

  it('prompts for confirmation of the address', () => {
    expect(confirmEmailPrompt).toBe('Confirm this email address for your account.');
  });

  it('builds the confirmed line from the email and callsign', () => {
    expect(emailConfirmedText('op@example.com', 'K1ABC')).toBe('Email confirmed: op@example.com for K1ABC.');
  });

  it('builds the unconfirmed-email line from the pending address', () => {
    expect(unconfirmedEmailText('new@example.com')).toBe('Email new@example.com is not confirmed');
  });

  it('builds the reset-destination line from the email and pending address', () => {
    expect(resetGoesToText('old@example.com', 'new@example.com')).toBe(
      'Reset links go to old@example.com until new@example.com is confirmed',
    );
  });

  it('holds the sign-in confirmation prompt', () => {
    expect(confirmAfterSignInText).toBe('Signed in. Confirm your email to use password reset.');
  });

  it('holds the Google-unavailable note', () => {
    expect(googleUnavailableText).toBe('Google sign-in is unavailable. Use a password instead.');
  });
});

describe('accountText sign-in messages', () => {
  it('asks for a callsign when the browser has none to register', () => {
    expect(googleCallsignFirstText).toBe('No account uses this Google login. Enter a callsign to register it with.');
  });

  it('offers registration below the sign-in form', () => {
    expect(noAccountPrompt).toBe('No account?');
  });

  it('heads the Google registration step', () => {
    expect(googleRegistrationHeading).toBe('REGISTER WITH GOOGLE');
  });

  it('labels the title-screen link with both actions', () => {
    expect(signInLinkLabel).toBe('Sign in / Register');
  });

  it('asks for a callsign when the field is empty', () => {
    expect(callsignRequiredText).toBe('A callsign is required: letters, digits, / or -.');
  });
});

describe('accountText refusal lines for every auth route code', () => {
  it.each([
    ['bad callsign', 'That callsign is not allowed. Use letters, digits, / or -.'],
    ['bad request', 'The request was not understood. Try again.'],
    ['google_account', 'This account signs in with Google. Use Google to sign in.'],
    ['rate limited', 'Too many attempts. Wait a minute and try again.'],
    ['unsupported media type', 'The request could not be sent. Reload the page and try again.'],
    ['not_signed_in', 'Sign in to change this.'],
    ['no_account', 'No account uses this Google login.'],
    ['not found', 'Not found. Reload the page and try again.'],
    ['method not allowed', 'The request could not be sent. Reload the page and try again.'],
  ])('maps %s', (code, line) => {
    expect(refusalText(code)).toBe(line);
  });
});

describe('accountText confirmation and reset refusal lines', () => {
  it.each([
    ['invalid_token', 'That link is invalid or has already been used.'],
    ['link_expired', 'This link has expired.'],
    ['no_pending_email', 'There is no email waiting for confirmation.'],
    ['email_pending_limit', 'This email is waiting for confirmation on too many accounts. Use another email.'],
  ])('maps %s', (code, line) => {
    expect(refusalText(code)).toBe(line);
  });

  it('does not name password reset in the shared invalid_token line', () => {
    expect(refusalText('invalid_token')).not.toContain('Forgot password');
  });

  it('holds the new-reset-link hint for the new-password page', () => {
    expect(requestNewResetLinkText).toBe('Request a new link from Sign in → Forgot password.');
  });
});

describe('accountText unexpected failure', () => {
  it('holds the generic line for a request that threw', () => {
    expect(unexpectedFailureText).toBe('Something went wrong. Try again.');
  });
});

describe('accountText continue line', () => {
  it('holds the continue label', () => {
    expect(continueLabel).toBe('Continue');
  });
});

describe('emailStatusLine', () => {
  it('shows nothing when the account has a confirmed email and no pending one', () => {
    expect(emailStatusLine('op@x.test', null)).toBeNull();
  });

  it('shows the unconfirmed line when only a pending email is set', () => {
    expect(emailStatusLine(null, 'op@x.test')).toBe('Email op@x.test is not confirmed');
  });

  it('shows the reset line when a confirmed and a pending email are both set', () => {
    expect(emailStatusLine('old@x.test', 'new@x.test')).toBe('Reset links go to old@x.test until new@x.test is confirmed');
  });

  it('shows nothing when no email is set', () => {
    expect(emailStatusLine(null, null)).toBeNull();
  });
});
