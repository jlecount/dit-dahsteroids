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
  kind: 'spark' | 'line' | 'chunk';
  angle: number;
  /** Chunks tumble: current rotation and angular velocity (rad/s). */
  rot?: number;
  spin?: number;
}

/** Expanding ring or flash drawn at an explosion. */
export interface Ring {
  x: number;
  y: number;
  r0: number;
  r1: number;
  life: number;
  maxLife: number;
  kind: 'ring' | 'flash';
  /** Which colour ramp: asteroid/ship blast or wrong-answer strike. */
  strong: boolean;
}

/** Tumbling rock fragments thrown outward from a blast. */
export function chunks(rng: Rng, x: number, y: number, count: number, speed: number, size: number): Particle[] {
  const out: Particle[] = [];
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const s = speed * range(rng, 0.25, 1);
    const life = range(rng, 0.9, 1.7);
    out.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life, maxLife: life, size: size * range(rng, 0.4, 1), tint: rng(), kind: 'chunk', angle: a,
      rot: rng() * Math.PI * 2, spin: range(rng, -9, 9),
    });
  }
  return out;
}

export function updateRings(list: Ring[], dt: number): void {
  let w = 0;
  for (const r of list) {
    r.life -= dt;
    if (r.life > 0) list[w++] = r;
  }
  list.length = w;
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
    if (p.rot !== undefined && p.spin !== undefined) p.rot += p.spin * dt;
    p.vx *= 1 - 0.9 * dt;
    p.vy *= 1 - 0.9 * dt;
    list[w++] = p;
  }
  list.length = w;
}

/** A bolt fired from the ship at the target when an answer is entered. */
export interface Pulse {
  x: number;
  y: number;
  /** Shortest wrapped offset from the ship to the target. */
  dx: number;
  dy: number;
  life: number;
  maxLife: number;
  style: AttackStyle;
  seed: number;
}

/** Dev-only attack looks, chosen with the ?attack= URL param. */
export const ATTACK_STYLES = ['bolt', 'lightning', 'missile', 'beam', 'orb', 'lance'] as const;
export type AttackStyle = (typeof ATTACK_STYLES)[number];
export const PULSE_SECONDS = 0.16;
export const ATTACK_SECONDS: Record<AttackStyle, number> = {
  bolt: 0.16, lightning: 0.22, missile: 0.3, beam: 0.28, orb: 0.26, lance: 0.3,
};

export function updatePulses(list: Pulse[], dt: number): void {
  let w = 0;
  for (const p of list) {
    p.life -= dt;
    if (p.life > 0) list[w++] = p;
  }
  list.length = w;
}
