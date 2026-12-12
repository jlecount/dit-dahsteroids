import type { Rng } from '../rng';

/** Uniform draw from a nonempty set of characters. */
export class CharacterPool {
  readonly chars: readonly string[];

  constructor(chars: Iterable<string>) {
    this.chars = [...new Set([...chars].map((c) => c.toUpperCase()))];
    if (this.chars.length === 0) throw new Error('Character pool must not be empty');
  }

  pick(rng: Rng): string {
    return this.chars[Math.floor(rng() * this.chars.length)]!;
  }

  has(ch: string): boolean {
    return this.chars.includes(ch.toUpperCase());
  }
}
