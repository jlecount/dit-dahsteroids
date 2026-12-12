import type { Rng } from '../rng';
import { exponential } from '../rng';
import type { World } from './geometry';
import { wrap } from './geometry';

/** Target spins in rad/s: none, slow/fast clockwise, slow/fast counterclockwise. */
export const SPIN_STATES = [0, 0.7, 2.2, -0.7, -2.2] as const;
export const SPIN_ACCEL = 1.6; // rad/s²
export const IMPULSE = 38; // px/s per tap
export const SHIP_RADIUS = 13;
export const INVULNERABLE_SECONDS = 2.5;
export const MIN_SPIN_INTERVAL = 3;
export const MEAN_EXTRA_SPIN_INTERVAL = 7;

export interface Ship {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  targetSpin: number;
  /** Seconds until the next spin pick. */
  nextSpinIn: number;
  /** Seconds of invulnerability remaining. */
  invulnerable: number;
}

export function nextSpinInterval(rng: Rng): number {
  return MIN_SPIN_INTERVAL + exponential(rng, MEAN_EXTRA_SPIN_INTERVAL);
}

export function pickSpin(rng: Rng): number {
  return SPIN_STATES[Math.floor(rng() * SPIN_STATES.length)]!;
}

export function createShip(rng: Rng, x: number, y: number, invulnerable = 0): Ship {
  return {
    x, y, vx: 0, vy: 0,
    angle: -Math.PI / 2,
    spin: 0,
    targetSpin: pickSpin(rng),
    nextSpinIn: nextSpinInterval(rng),
    invulnerable,
  };
}

export function updateShip(s: Ship, dt: number, world: World, rng: Rng): void {
  s.nextSpinIn -= dt;
  if (s.nextSpinIn <= 0) {
    s.targetSpin = pickSpin(rng);
    s.nextSpinIn = nextSpinInterval(rng);
  }
  // Accelerate toward the target; passing through zero is automatic.
  const diff = s.targetSpin - s.spin;
  const step = SPIN_ACCEL * dt;
  s.spin = Math.abs(diff) <= step ? s.targetSpin : s.spin + Math.sign(diff) * step;

  s.angle += s.spin * dt;
  s.x = wrap(s.x + s.vx * dt, world.width);
  s.y = wrap(s.y + s.vy * dt, world.height);
  if (s.invulnerable > 0) s.invulnerable = Math.max(0, s.invulnerable - dt);
}

/** +1 forward along heading, -1 reverse. */
export function thrust(s: Ship, direction: 1 | -1): void {
  s.vx += Math.cos(s.angle) * IMPULSE * direction;
  s.vy += Math.sin(s.angle) * IMPULSE * direction;
}
