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
export type BonusKind = 'kitten';

export interface BonusDef {
  kind: BonusKind;
  name: string;
  /** Base award; multiplied by the streak multiplier like an asteroid. */
  points: number;
  /** Seconds to cross the screen. */
  crossSeconds: number;
  /** Lane height (px from top). */
  laneY: number;
  /** Rough sprite radius, for the off-screen margin and the burst. */
  radius: number;
}

export const BONUS_DEFS: Record<BonusKind, BonusDef> = {
  kitten: { kind: 'kitten', name: 'Knitting kitten', points: 500, crossSeconds: 9, laneY: 100, radius: 60 },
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
  /** How many plays have started so far. */
  played: number;
}

export function nextBonusDelay(rng: Rng, [min, max]: readonly [number, number] = BONUS_INTERVAL): number {
  return range(rng, min, max);
}

export function pickBonusKind(rng: Rng): BonusKind {
  const kinds = Object.keys(BONUS_DEFS) as BonusKind[];
  return kinds[Math.floor(rng() * kinds.length)]!;
}

export function spawnBonus(rng: Rng, o: { id: number; kind: BonusKind; char: string; world: World; playDur: number }): Bonus {
  const def = BONUS_DEFS[o.kind];
  const b: Bonus = {
    id: o.id, kind: o.kind, char: o.char, x: 0, y: def.laneY,
    dir: rng() < 0.5 ? 1 : -1, age: 0, duration: def.crossSeconds,
    plays: schedulePlays(rng, def.crossSeconds, o.playDur), played: 0,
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
