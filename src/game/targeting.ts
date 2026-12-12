import type { Asteroid } from './asteroid';
import type { Vec, World } from './geometry';
import { wrappedOffset } from './geometry';

export interface Mover extends Vec {
  vx: number;
  vy: number;
  radius?: number;
}

/**
 * Estimated seconds until the asteroid reaches the ship on its current
 * straight-line course, accounting for the ship's wrapping. Asteroids that
 * will not hit sort after every asteroid that will, nearest first.
 */
export function timeToImpact(ship: Mover, a: Asteroid, shipRadius: number, w: World): number {
  const o = wrappedOffset(ship, a, w);
  const rvx = a.vx - ship.vx;
  const rvy = a.vy - ship.vy;
  const reach = a.radius + shipRadius;
  const v2 = rvx * rvx + rvy * rvy;
  const dist = Math.hypot(o.x, o.y);
  if (dist <= reach) return 0;
  if (v2 > 1e-9) {
    // Solve |o + rv t| = reach for the earliest t >= 0.
    const b = o.x * rvx + o.y * rvy;
    const c = o.x * o.x + o.y * o.y - reach * reach;
    const disc = b * b - v2 * c;
    if (b < 0 && disc >= 0) return (-b - Math.sqrt(disc)) / v2;
  }
  return 1e6 + dist;
}

/** Asteroids ordered nearest-first by time to impact (ties by id). */
export function orderByThreat(ship: Mover, list: readonly Asteroid[], shipRadius: number, w: World): Asteroid[] {
  return list
    .map((a) => ({ a, t: timeToImpact(ship, a, shipRadius, w) }))
    .sort((p, q) => p.t - q.t || p.a.id - q.a.id)
    .map((p) => p.a);
}

/** Next/previous id in threat order with wrap. Returns null if nothing exists. */
export function stepSelection(ordered: readonly Asteroid[], currentId: number | null, dir: 1 | -1): number | null {
  if (ordered.length === 0) return null;
  const i = ordered.findIndex((a) => a.id === currentId);
  if (i < 0) return ordered[dir === 1 ? 0 : ordered.length - 1]!.id;
  return ordered[(i + dir + ordered.length) % ordered.length]!.id;
}
