// Password hashing with scrypt. Responsibility: turning a password into a stored hash and checking a password against one.
// Parameters and encodings are fixed by the player-accounts design; changing them invalidates every stored hash.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };
const KEY_BYTES = 64;
const SALT_BYTES = 16;

/**
 * @param {string} password
 * @returns {Promise<{ hash: string, salt: string }>} the derived key and the salt, both hex-encoded
 */
export async function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES);
  const key = await scryptAsync(password, salt, KEY_BYTES, SCRYPT_OPTIONS);
  return { hash: key.toString('hex'), salt: salt.toString('hex') };
}

/**
 * @param {string} password
 * @param {string} hash hex-encoded key from hashPassword
 * @param {string} salt hex-encoded salt from hashPassword
 * @returns {Promise<boolean>}
 */
export async function passwordMatches(password, hash, salt) {
  const expected = Buffer.from(hash, 'hex');
  const actual = await scryptAsync(password, Buffer.from(salt, 'hex'), KEY_BYTES, SCRYPT_OPTIONS);
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
