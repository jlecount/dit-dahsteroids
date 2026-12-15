import type { Rng } from '../rng';
import { range } from '../rng';
import type { World } from './geometry';
import { schedulePlays } from './bonusSchedule';

/**
 * Bonus objects: rare, one-at-a-time visitors that cross the top of the screen,
 * sound their letter a couple of times, and pay out if typed while on screen.
 * To add a kind: extend BonusKind, add a BONUS_DEFS entry here and a sprite in
 * render/bonus.ts. Nothing else needs to change.
 */
export type BonusKind =
  | 'kitten' | 'crow' | 'cow' | 'toaster' | 'disco' | 'duck'
  | 'cherries' | 'mushroom' | 'star' | 'heart' | 'fireflower' | 'strawberry' | 'block' | 'ghost' | 'centimushroom';

export interface BonusDef {
  kind: BonusKind;
  name: string;
  /** Relative chance of being the next visitor (weights need not sum to 100). */
  weight: number;
  /** Base award range [min, max] before BONUS_BASE_OFFSET; rolled per visit in steps of 50, then scored with the same multipliers as an asteroid. */
  points: readonly [min: number, max: number];
  /** Seconds to cross the screen. */
  crossSeconds: number;
  /** Lane height (px from top). */
  laneY: number;
  /** Rough sprite radius, for the off-screen margin and the burst. */
  radius: number;
}

const def = (kind: BonusKind, name: string, weight: number, points: [number, number], crossSeconds: number, laneY: number, radius: number): BonusDef =>
  ({ kind, name, weight, points, crossSeconds, laneY, radius });

/**
 * Weights are percentages: the five silly visitors share 10% (rare, worth a lot),
 * the nine retro pick-ups share the other 90% (common, worth less).
 */
export const BONUS_DEFS: Record<BonusKind, BonusDef> = {
  kitten: def('kitten', 'Knitting kitten', 1, [900, 1300], 5, 100, 60),
  cow: def('cow', 'Cow in a UFO', 1, [900, 1300], 4.5, 115, 65),
  crow: def('crow', 'Gentleman crow', 2, [600, 900], 5.5, 85, 65),
  duck: def('duck', 'Spacesuit duck', 2, [800, 1200], 5, 105, 55),
  toaster: def('toaster', 'Flying toaster', 2, [600, 900], 6.5, 95, 60),
  disco: def('disco', 'Disco ball', 2, [700, 1000], 6, 120, 55),
  cherries: def('cherries', 'Cherries', 10, [100, 200], 8, 100, 45),
  mushroom: def('mushroom', 'Super mushroom', 10, [200, 300], 8, 110, 45),
  star: def('star', 'Invincibility star', 10, [300, 450], 6.5, 90, 45),
  heart: def('heart', 'Red heart', 10, [150, 250], 8, 105, 45),
  fireflower: def('fireflower', 'Fire flower', 10, [250, 350], 8, 95, 45),
  strawberry: def('strawberry', 'Strawberry', 10, [200, 300], 8, 115, 45),
  block: def('block', 'Question block', 10, [200, 300], 8, 100, 45),
  ghost: def('ghost', 'Ghost', 10, [200, 400], 7, 120, 45),
  centimushroom: def('centimushroom', 'Centipede mushroom', 10, [100, 200], 8, 90, 45),
};

/** Seconds between bonus appearances: uniform in [min, max] (mean 150 s). */
export const BONUS_INTERVAL: readonly [min: number, max: number] = [60, 240];

export interface Bonus {
  id: number;
  kind: BonusKind;
  char: string;
  x: number;
  y: number;
  /** +1 left→right, -1 right→left. */
  dir: 1 | -1;
  /** Seconds since entry. */
  age: number;
  duration: number;
  /** Start times (s since entry) of each scheduled play of the letter. */
  plays: number[];
  /** Base award rolled for this visit (BONUS_BASE_OFFSET included, before multipliers). */
  points: number;
  /** How many plays have started so far. */
  played: number;
}

export function nextBonusDelay(rng: Rng, [min, max]: readonly [number, number] = BONUS_INTERVAL): number {
  return range(rng, min, max);
}

/** Weighted random choice of the next bonus kind. */
export function pickBonusKind(rng: Rng): BonusKind {
  const kinds = Object.keys(BONUS_DEFS) as BonusKind[];
  const total = kinds.reduce((n, k) => n + BONUS_DEFS[k].weight, 0);
  let roll = rng() * total;
  for (const k of kinds) {
    roll -= BONUS_DEFS[k].weight;
    if (roll < 0) return k;
  }
  return kinds[kinds.length - 1]!;
}

/** Added to every rolled bonus base (spec: "the BONUS_DEFS range plus 100"). */
export const BONUS_BASE_OFFSET = 100;

/** Roll a base award within the kind's range plus BONUS_BASE_OFFSET, in steps of 50. */
export function rollBonusPoints(rng: Rng, kind: BonusKind): number {
  const [lo, hi] = BONUS_DEFS[kind].points;
  return lo + BONUS_BASE_OFFSET + Math.floor(rng() * ((hi - lo) / 50 + 1)) * 50;
}

export function spawnBonus(rng: Rng, o: { id: number; kind: BonusKind; char: string; world: World; playDur: number }): Bonus {
  const def = BONUS_DEFS[o.kind];
  const b: Bonus = {
    id: o.id, kind: o.kind, char: o.char, x: 0, y: def.laneY,
    dir: rng() < 0.5 ? 1 : -1, age: 0, duration: def.crossSeconds,
    plays: schedulePlays(rng, def.crossSeconds, o.playDur), points: rollBonusPoints(rng, o.kind), played: 0,
  };
  placeBonus(b, o.world);
  return b;
}

function placeBonus(b: Bonus, world: World): void {
  const def = BONUS_DEFS[b.kind];
  const margin = def.radius + 40;
  const u = Math.min(1, b.age / b.duration);
  const span = world.width + 2 * margin;
  b.x = b.dir > 0 ? -margin + u * span : world.width + margin - u * span;
  b.y = def.laneY + Math.sin(b.age * 2) * 6;
}

/** Advance a bonus; reports whether a play just came due and whether it has left. */
export function updateBonus(b: Bonus, dt: number, world: World): { fire: boolean; gone: boolean } {
  b.age += dt;
  placeBonus(b, world);
  let fire = false;
  while (b.played < b.plays.length && b.age >= b.plays[b.played]!) {
    b.played++;
    fire = true;
  }
  return { fire, gone: b.age >= b.duration };
}
