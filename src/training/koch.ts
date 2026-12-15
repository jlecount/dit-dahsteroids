// Owns the Koch character order and the Koch pool of a given length. Imports no config
// module, so config can depend on this module.

/** LCWO Koch order: the first n characters form the pool at length n. */
export const KOCH_ORDER: readonly string[] = 'K M R S U A P T L O W I . N J E F 0 Y , V G 5 / Q 9 Z H 3 8 B ? 4 2 7 C 1 D 6 X'.split(' ');

export const KOCH_MIN_LENGTH = 2;
export const KOCH_MAX_LENGTH = 40;

/** The first `length` characters of KOCH_ORDER. */
export function kochPool(length: number): string[] {
  return KOCH_ORDER.slice(0, length);
}

/** True when `pool` has the same members as kochPool(kochLength), in any order. */
export function isKochPool(pool: readonly string[], kochLength: number): boolean {
  const expected = kochPool(kochLength);
  const members = new Set(pool);
  return members.size === expected.length && expected.every((ch) => members.has(ch));
}
