import { describe, expect, it } from 'vitest';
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

  it('builds the registered confirmation from the email', () => {
    expect(registeredText('player@example.com')).toBe('Registered. Password-reset links go to player@example.com.');
  });

  it('builds the email-changed confirmation from the email', () => {
    expect(emailChangedText('new@example.com')).toBe('Email changed. Password-reset links go to new@example.com.');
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
