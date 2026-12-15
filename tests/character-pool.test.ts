import { describe, expect, it } from 'vitest';
import { CharacterPool } from '../src/training/character-pool';
import { seeded } from '../src/rng';

describe('CharacterPool', () => {
  it('draws a weighted character in proportion to its weight', () => {
    const p = new CharacterPool(['K', 'M', 'R'], { R: 2 });
    const rng = seeded(11);
    let r = 0;
    for (let i = 0; i < 20000; i++) if (p.pick(rng) === 'R') r++;
    expect(Math.abs(r / 20000 - 0.5)).toBeLessThan(0.015);
  });

  it('is uniform without weights', () => {
    const p = new CharacterPool(['K', 'M', 'R']);
    const rng = seeded(11);
    let r = 0;
    for (let i = 0; i < 20000; i++) if (p.pick(rng) === 'R') r++;
    expect(Math.abs(r / 20000 - 1 / 3)).toBeLessThan(0.015);
  });

  it('rejects a zero, negative or non-finite weight', () => {
    expect(() => new CharacterPool(['K'], { K: 0 })).toThrow();
    expect(() => new CharacterPool(['K'], { K: -1 })).toThrow();
    expect(() => new CharacterPool(['K'], { K: Number.NaN })).toThrow();
    expect(() => new CharacterPool(['K'], { K: Number.POSITIVE_INFINITY })).toThrow();
  });

  it('rejects a weight for a character outside the pool', () => {
    expect(() => new CharacterPool(['K', 'M'], { R: 2 })).toThrow();
  });

  it('rejects two weight keys that name the same character after uppercasing', () => {
    expect(() => new CharacterPool(['K'], { k: 2, K: 3 })).toThrow();
  });

  it('compares members regardless of order', () => {
    expect(new CharacterPool(['K', 'M']).sameMembers(['M', 'K'])).toBe(true);
    expect(new CharacterPool(['K', 'M']).sameMembers(['K', 'M', 'R'])).toBe(false);
  });
});
