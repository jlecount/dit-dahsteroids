import { describe, expect, it } from 'vitest';
import { writeRefusalAction } from '../src/training/writeRefusal';

const notSignedIn = JSON.stringify({ error: 'not_signed_in' });
const registeredToAnother = JSON.stringify({ error: 'registered_to_another_user' });

describe('writeRefusalAction', () => {
  it('keeps a write refused with not_signed_in for the account callsign', () => {
    expect(writeRefusalAction(403, notSignedIn, 'K1ABC', 'K1ABC')).toBe('keep-signed-out');
  });

  it('drops not_signed_in for a callsign this browser never signed in to', () => {
    expect(writeRefusalAction(403, notSignedIn, 'W1AW', 'K1ABC')).toBe('drop');
  });

  it('drops a write refused with registered_to_another_user', () => {
    expect(writeRefusalAction(403, registeredToAnother, 'K1ABC', 'K1ABC')).toBe('drop');
  });

  it('reports any other status as not a refusal', () => {
    expect(writeRefusalAction(400, notSignedIn, 'K1ABC', 'K1ABC')).toBe('not-a-refusal');
  });
});
