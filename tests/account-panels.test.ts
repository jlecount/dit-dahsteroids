import { describe, expect, it } from 'vitest';
import type { AccountApi } from '../src/training/accountApi';
import { clearsPasswordAfter, confirmEmailOutcome, confirmOutcomeEndsLink, newPasswordFailureText, renewConfirmation, resendResultText } from '../src/ui/accountPanels';
import {
  confirmationRenewedText,
  confirmationSentText,
  emailConfirmedText,
  offlineText,
  refusalText,
  requestNewResetLinkText,
} from '../src/ui/accountText';

const confirmingWith = (result: Awaited<ReturnType<AccountApi['confirmEmail']>>): Pick<AccountApi, 'confirmEmail'> => ({
  confirmEmail: async () => result,
});

describe('confirmEmailOutcome', () => {
  it('reports the confirmed address and callsign on a 200', async () => {
    const outcome = await confirmEmailOutcome(confirmingWith({ kind: 'confirmed', callsign: 'KA7JAS', email: 'op@x.test' }), 'tok');
    expect(outcome).toEqual({ kind: 'confirmed', text: emailConfirmedText('op@x.test', 'KA7JAS') });
  });

  it('offers a new link when the link has expired', async () => {
    const outcome = await confirmEmailOutcome(confirmingWith({ kind: 'refused', error: 'link_expired' }), 'tok');
    expect(outcome).toEqual({ kind: 'renewable', text: refusalText('link_expired') });
  });

  it('shows the refusal line for an invalid token and offers no renewal', async () => {
    const outcome = await confirmEmailOutcome(confirmingWith({ kind: 'refused', error: 'invalid_token' }), 'tok');
    expect(outcome).toEqual({ kind: 'failed', text: refusalText('invalid_token') });
  });

  it('shows the offline line when the server cannot be reached', async () => {
    const outcome = await confirmEmailOutcome(confirmingWith({ kind: 'offline' }), 'tok');
    expect(outcome).toEqual({ kind: 'failed', text: offlineText });
  });
});

describe('confirmOutcomeEndsLink', () => {
  it('ends the link when confirmed or refused as invalid or taken', () => {
    expect(confirmOutcomeEndsLink({ kind: 'confirmed', text: 'x' })).toBe(true);
    expect(confirmOutcomeEndsLink({ kind: 'failed', text: refusalText('invalid_token') })).toBe(true);
    expect(confirmOutcomeEndsLink({ kind: 'failed', text: refusalText('email_taken') })).toBe(true);
  });

  it('keeps the link when it expired, which can be renewed, or the server was unreachable', () => {
    expect(confirmOutcomeEndsLink({ kind: 'renewable', text: 'x' })).toBe(false);
    expect(confirmOutcomeEndsLink({ kind: 'failed', text: offlineText })).toBe(false);
  });
});

describe('renewConfirmation', () => {
  it('shows the renewal line when the new link is sent', async () => {
    const result = await renewConfirmation({ resendConfirmationByToken: async () => undefined }, 'tok');
    expect(result).toEqual({ text: confirmationRenewedText, isError: false });
  });

  it('shows the offline line instead of rejecting when the request cannot be made', async () => {
    const api = { resendConfirmationByToken: async () => { throw new Error('resendConfirmationByToken: offline'); } };
    const result = await renewConfirmation(api, 'tok');
    expect(result).toEqual({ text: offlineText, isError: true });
  });
});

describe('newPasswordFailureText', () => {
  it('adds the request-a-new-link line under an invalid token', () => {
    expect(newPasswordFailureText({ kind: 'refused', error: 'invalid_token' })).toBe(`${refusalText('invalid_token')} ${requestNewResetLinkText}`);
  });

  it('shows only the refusal line for other codes', () => {
    expect(newPasswordFailureText({ kind: 'refused', error: 'bad_password' })).toBe(refusalText('bad_password'));
  });

  it('shows the offline line when the server cannot be reached', () => {
    expect(newPasswordFailureText({ kind: 'offline' })).toBe(offlineText);
  });
});

describe('resendResultText', () => {
  it('confirms that a new link is on its way', () => {
    expect(resendResultText({ kind: 'ok', callsign: null })).toEqual({ text: confirmationSentText, isError: false });
  });

  it('shows the refusal line for a refused request', () => {
    expect(resendResultText({ kind: 'refused', error: 'not_signed_in' })).toEqual({ text: refusalText('not_signed_in'), isError: true });
  });

  it('shows the offline line when the server cannot be reached', () => {
    expect(resendResultText({ kind: 'offline' })).toEqual({ text: offlineText, isError: true });
  });
});

describe('clearsPasswordAfter', () => {
  it('clears the password field after bad_credentials', () => {
    expect(clearsPasswordAfter({ kind: 'refused', error: 'bad_credentials' })).toBe(true);
  });

  it('keeps the password field after other refusals', () => {
    expect(clearsPasswordAfter({ kind: 'refused', error: 'bad_email' })).toBe(false);
  });

  it('keeps the password field after success or an offline failure', () => {
    expect(clearsPasswordAfter({ kind: 'ok', callsign: null })).toBe(false);
    expect(clearsPasswordAfter({ kind: 'offline' })).toBe(false);
  });
});
