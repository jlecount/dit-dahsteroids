import type { Rng } from '../rng';
import { range } from '../rng';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  /** Index into the explosion colour ramp, 0..1. */
  tint: number;
  kind: 'spark' | 'line';
  angle: number;
}

export function burst(rng: Rng, x: number, y: number, count: number, speed: number, kind: Particle['kind'] = 'spark'): Particle[] {
  const out: Particle[] = [];
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const s = speed * range(rng, 0.2, 1);
    const life = range(rng, 0.5, 1.2);
    out.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life, maxLife: life, size: range(rng, 1.5, 3.5), tint: rng(), kind, angle: a,
    });
  }
  return out;
}

export function updateParticles(list: Particle[], dt: number): void {
  let w = 0;
  for (const p of list) {
    p.life -= dt;
    if (p.life <= 0) continue;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 1 - 0.9 * dt;
    p.vy *= 1 - 0.9 * dt;
    list[w++] = p;
  }
  list.length = w;
}
