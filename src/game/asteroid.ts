import type { Config } from '../config';
import type { Rng } from '../rng';
import { range } from '../rng';
import type { Vec, World } from './geometry';
import { wrappedDistance } from './geometry';

export interface Asteroid {
  id: number;
  char: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  spin: number;
  /** Outline vertices relative to the centre, unrotated. */
  shape: Vec[];
  /** Seconds left of the wrong-answer impact flash (0 = none). */
  hit: number;
  /** Set by Engine.hint(). A hinted asteroid scores 0 when destroyed. */
  hinted: boolean;
}

export const BASE_RADII = [26, 38, 52];

export function makeShape(rng: Rng, radius: number): Vec[] {
  const n = 10 + Math.floor(rng() * 5);
  const pts: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = radius * range(rng, 0.72, 1.0);
    pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return pts;
}

export interface SpawnParams {
  id: number;
  char: string;
  config: Config;
  world: World;
  /** Where the ship is (or null when between lives). */
  ship: Vec | null;
  /** Minimum wrapped distance from the ship at spawn. */
  safeDistance: number;
}

/**
 * Create an asteroid just outside a random edge, heading inward. Returns null
 * if no acceptable spot was found (caller simply tries again later).
 */
export function spawnAsteroid(rng: Rng, p: SpawnParams): Asteroid | null {
  const { world, config } = p;
  const radius = BASE_RADII[Math.floor(rng() * BASE_RADII.length)]! * config.asteroidSize;

  for (let attempt = 0; attempt < 12; attempt++) {
    const edge = Math.floor(rng() * 4);
    const margin = radius + 4;
    let x: number;
    let y: number;
    if (edge === 0) { x = -margin; y = rng() * world.height; }
    else if (edge === 1) { x = world.width + margin; y = rng() * world.height; }
    else if (edge === 2) { x = rng() * world.width; y = -margin; }
    else { x = rng() * world.width; y = world.height + margin; }

    if (p.ship && wrappedDistance({ x, y }, p.ship, world) < p.safeDistance + radius) continue;

    // Aim at a random point in the middle half of the field.
    const tx = world.width * range(rng, 0.25, 0.75);
    const ty = world.height * range(rng, 0.25, 0.75);
    const heading = Math.atan2(ty - y, tx - x);
    const speed = config.asteroidSpeed * range(rng, 1 - config.speedVariation, 1 + config.speedVariation);

    return {
      id: p.id,
      char: p.char,
      x,
      y,
      vx: Math.cos(heading) * speed,
      vy: Math.sin(heading) * speed,
      radius,
      angle: rng() * Math.PI * 2,
      spin: range(rng, -0.8, 0.8),
      shape: makeShape(rng, radius),
      hit: 0,
      hinted: false,
    };
  }
  return null;
}

/** True once the asteroid is fully outside the field and still heading away. */
export function isGone(a: Asteroid, w: World): boolean {
  const m = a.radius;
  return (
    (a.x < -m && a.vx <= 0) ||
    (a.x > w.width + m && a.vx >= 0) ||
    (a.y < -m && a.vy <= 0) ||
    (a.y > w.height + m && a.vy >= 0)
  );
}
