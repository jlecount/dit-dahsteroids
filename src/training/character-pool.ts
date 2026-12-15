import type { Rng } from '../rng';

/**
 * Draw from a nonempty set of characters, optionally weighted.
 * A character without a weight has weight 1. Weights must be finite and greater than 0.
 * Without weights, each pick consumes one rng() value as Math.floor(rng() * n).
 */
export class CharacterPool {
  readonly chars: readonly string[];
  private readonly cumulativeWeights: readonly number[];
  private readonly uniform: boolean;

  constructor(chars: Iterable<string>, weights: Readonly<Record<string, number>> = {}) {
    this.chars = [...new Set([...chars].map((c) => c.toUpperCase()))];
    if (this.chars.length === 0) throw new Error('Character pool must not be empty');

    const weightOf = new Map<string, number>();
    for (const [ch, w] of Object.entries(weights)) {
      const upper = ch.toUpperCase();
      if (!Number.isFinite(w) || w <= 0) throw new Error(`Invalid weight ${w} for character ${ch}`);
      if (!this.chars.includes(upper)) throw new Error(`Weight given for ${ch}, which is not in the pool`);
      if (weightOf.has(upper)) throw new Error(`Two weights given for character ${upper}`);
      weightOf.set(upper, w);
    }
    const perChar = this.chars.map((c) => weightOf.get(c) ?? 1);
    this.uniform = perChar.every((w) => w === 1);
    let running = 0;
    this.cumulativeWeights = perChar.map((w) => (running += w));
  }

  pick(rng: Rng): string {
    if (this.uniform) return this.chars[Math.floor(rng() * this.chars.length)]!;
    const target = rng() * this.cumulativeWeights[this.cumulativeWeights.length - 1]!;
    const index = this.cumulativeWeights.findIndex((total) => target < total);
    return this.chars[index]!;
  }

  has(ch: string): boolean {
    return this.chars.includes(ch.toUpperCase());
  }

  /** True when `chars` names exactly the same set of characters as this pool, ignoring order. */
  sameMembers(chars: readonly string[]): boolean {
    const other = new Set(chars.map((c) => c.toUpperCase()));
    return other.size === this.chars.length && this.chars.every((c) => other.has(c));
  }
}
