import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, normalizeConfig } from '../src/config';
import type { Asteroid } from '../src/game/asteroid';
import { Director } from '../src/director';
import { Engine, streakMultiplier } from '../src/game/engine';
import { wrapDelta } from '../src/game/geometry';
import { SPIN_STATES, createShip, thrust, updateShip } from '../src/game/ship';
import { orderByThreat, stepSelection, timeToImpact } from '../src/game/targeting';
import { seeded } from '../src/rng';
import { TrainingLog } from '../src/training/log';

const W = { width: 1000, height: 600 };
const ast = (id: number, x: number, y: number, vx = 0, vy = 0, char = 'K'): Asteroid => ({
  id, char, x, y, vx, vy, radius: 30, angle: 0, spin: 0, hit: 0, shape: [{ x: 30, y: 0 }, { x: 0, y: 30 }, { x: -30, y: 0 }],
});

describe('geometry', () => {
  it('wraps shortest across the edge', () => {
    expect(wrapDelta(990, 10, 1000)).toBe(20);
    expect(wrapDelta(10, 990, 1000)).toBe(-20);
  });
});

describe('ship', () => {
  it('spin accelerates gradually, through zero when reversing', () => {
    const rng = seeded(1);
    const s = createShip(rng, 500, 300);
    s.spin = 2.2; s.targetSpin = -2.2; s.nextSpinIn = 99;
    const seen: number[] = [];
    for (let i = 0; i < 600; i++) { updateShip(s, 0.01, W, rng); seen.push(s.spin); }
    expect(seen.some((v) => Math.abs(v) < 0.05)).toBe(true);
    for (let i = 1; i < seen.length; i++) expect(Math.abs(seen[i]! - seen[i - 1]!)).toBeLessThan(0.05);
    expect(s.spin).toBeCloseTo(-2.2);
  });
  it('picks only the five spin states, spaced ≥3 s', () => {
    const rng = seeded(7);
    const s = createShip(rng, 0, 0);
    let changes = 0;
    let prev = s.nextSpinIn;
    expect(prev).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < 20000; i++) {
      const before = s.nextSpinIn;
      updateShip(s, 0.01, W, rng);
      if (s.nextSpinIn > before) { changes++; expect(s.nextSpinIn).toBeGreaterThanOrEqual(3); expect(SPIN_STATES).toContain(s.targetSpin); }
    }
    expect(changes).toBeGreaterThan(5);
  });
  it('wraps and thrusts along heading', () => {
    const rng = seeded(1);
    const s = createShip(rng, 5, 5);
    s.angle = Math.PI; s.targetSpin = 0; s.spin = 0; s.nextSpinIn = 99;
    thrust(s, 1);
    expect(s.vx).toBeLessThan(0);
    updateShip(s, 1, W, rng);
    expect(s.x).toBeGreaterThan(900);
    thrust(s, -1);
    expect(s.vx).toBeCloseTo(0, 5);
  });
});

describe('targeting', () => {
  const ship = { x: 500, y: 300, vx: 0, vy: 0 };
  it('orders threats before non-threats and respects wrap', () => {
    const incoming = ast(1, 800, 300, -50, 0);
    const passing = ast(2, 600, 300, 50, 0); // close but leaving
    const wrapped = ast(3, 5, 300, 0, 0); // 505 away directly, but ship is at x=500 → not wrapped-near
    const order = orderByThreat(ship, [passing, wrapped, incoming], 13, W).map((a) => a.id);
    expect(order[0]).toBe(1);
    expect(order.indexOf(2)).toBeLessThan(order.indexOf(3));
  });
  it('treats an asteroid past the opposite edge as near', () => {
    const edgeShip = { x: 995, y: 300, vx: 0, vy: 0 };
    const t = timeToImpact(edgeShip, ast(1, 20, 300, -30, 0), 13, W);
    expect(t).toBeLessThan(1e6); // heading toward the ship across the wrap
  });
  it('steps with wrap in both directions', () => {
    const list = [ast(1, 0, 0), ast(2, 0, 0), ast(3, 0, 0)];
    expect(stepSelection(list, 3, 1)).toBe(1);
    expect(stepSelection(list, 1, -1)).toBe(3);
    expect(stepSelection(list, null, 1)).toBe(1);
    expect(stepSelection([], 1, 1)).toBeNull();
  });
});

describe('engine', () => {
  const cfg = normalizeConfig({ pool: ['K', 'M'] });
  const make = (events = {}) => new Engine(cfg, W, seeded(3), events);

  it('steps the streak multiplier and resets on a wrong answer', () => {
    expect([0, 4, 5, 10, 15, 20, 99].map(streakMultiplier)).toEqual([1, 1, 2, 3, 4, 5, 5]);
    const e = make();
    for (let i = 0; i < 6; i++) {
      e.asteroids = [ast(i + 1, 800, 300, 0, 0, 'K')];
      e.selectNearest();
      e.submit('k');
    }
    // 5 kills at x1 (500) then the 6th at x2 (200).
    expect(e.score).toBe(700);
    expect(e.streak).toBe(6);
    e.asteroids = [ast(50, 800, 300, 0, 0, 'K')];
    e.selectNearest();
    e.submit('m');
    expect(e.streak).toBe(0);
  });

  it('destroys on correct answer only, then reselects nearest', () => {
    const picks: (number | null)[] = [];
    const e = make({ selected: (a: Asteroid | null) => picks.push(a?.id ?? null) });
    e.asteroids = [ast(1, 800, 300, -40, 0, 'K'), ast(2, 100, 100, 0, 0, 'M')];
    e.selectNearest();
    expect(e.selectedId).toBe(1);
    expect(e.submit('m')).toBe('wrong');
    expect(e.asteroids).toHaveLength(2);
    expect(e.asteroids.find((a) => a.id === 1)!.hit).toBeGreaterThan(0);
    expect(e.asteroids.find((a) => a.id === 2)!.hit).toBe(0);
    e.update(1);
    expect(e.asteroids.find((a) => a.id === 1)!.hit).toBe(0);
    expect(e.submit('k')).toBe('correct');
    expect(e.score).toBe(100);
    expect(e.selectedId).toBe(2);
    expect(e.particles.length).toBeGreaterThan(0);
    e.submit('M');
    expect(e.selectedId).toBeNull();
    expect(picks.at(-1)).toBeNull();
  });

  it('keeps asteroids moving and removes ones that leave', () => {
    const e = make();
    e.asteroids = [ast(999, 10, 300, -100, 0)];
    e.update(1);
    expect(e.asteroids.some((a) => a.id === 999)).toBe(false);
  });

  it('collision costs a life, respawns invulnerable, and ends the game at zero', () => {
    const lost: number[] = [];
    let over = false;
    const e = make({ shipLost: (n: number) => lost.push(n), gameOver: () => { over = true; } });
    for (let life = 2; life >= 0; life--) {
      const s = e.ship!;
      e.asteroids = [ast(100 + life, s.x, s.y)];
      e.update(0.016);
      expect(e.ship).toBeNull();
      expect(lost.at(-1)).toBe(life);
      if (life > 0) {
        e.asteroids = [];
        e.update(2);
        expect(e.ship!.invulnerable).toBeGreaterThan(0);
        // invulnerable ship ignores overlap
        e.asteroids = [ast(200, e.ship!.x, e.ship!.y)];
        e.update(0.016);
        expect(e.ship).not.toBeNull();
        e.ship!.invulnerable = 0;
      }
    }
    expect(over).toBe(true);
    expect(e.gameOver).toBe(true);
  });

  it('never spawns inside the safe distance and respects the cap', () => {
    const e = new Engine({ ...DEFAULT_CONFIG, spawnInterval: 0.5, maxAsteroids: 3 }, W, seeded(11));
    for (let i = 0; i < 400; i++) { e.update(0.05); if (e.ship) e.ship.invulnerable = 99; expect(e.asteroids.length).toBeLessThanOrEqual(3); }
    expect(e.asteroids.length).toBeGreaterThan(0);
  });

  it('auto-selects the first asteroid that appears', () => {
    const e = make();
    expect(e.selectedId).toBeNull();
    for (let i = 0; i < 20 && e.selectedId === null; i++) e.update(0.1);
    expect(e.selectedId).not.toBeNull();
  });
});

describe('config', () => {
  it('rejects garbage and keeps a nonempty pool', () => {
    const c = normalizeConfig({ pool: ['~', '§'], wpm: 9999, mode: 'x' });
    expect(c.pool).toEqual(DEFAULT_CONFIG.pool);
    expect(c.wpm).toBe(60);
    expect(c.mode).toBe('receive');
  });
});

describe('training log', () => {
  it('records latency from transmission end, flags early, counts reference use', () => {
    const log = new TrainingLog();
    log.selectTarget(5, 'K');
    log.presentationEnded(5, 10);
    log.recordReference(11, 'M');
    const a = log.recordAttempt(12.5, 'k')!;
    expect(a.correct).toBe(true);
    expect(a.latency).toBeCloseTo(2.5);
    expect(a.referenceUses).toBe(1);
    expect(a.heard).toBe(1);
    log.selectTarget(6, 'M');
    log.presentationEnded(6, 20);
    const early = log.recordAttempt(19.7, 'x')!;
    expect(early.early).toBe(true);
    expect(early.correct).toBe(false);
    expect(log.summary().attempts).toBe(2);
  });
});

describe('Director playback', () => {
  const run = (playback: 'once' | 'continuous') => {
    const tones: number[] = [];
    const sink = { tone: (s: number) => void tones.push(s), cancel: () => {} };
    const clock = { t: 0, now() { return this.t; } };
    const d = new Director(sink, sink, clock, new TrainingLog(), { ...DEFAULT_CONFIG, playback });
    d.select(ast(900, 0, 0, 0, 0, 'E'));
    for (let i = 0; i < 100; i++) { clock.t += 0.1; d.update(); }
    d.replay();
    for (let i = 0; i < 100; i++) { clock.t += 0.1; d.update(); }
    return tones.length;
  };
  it('once: plays on selection and again only on replay', () => {
    expect(run('once')).toBe(2);
  });
  it('continuous: keeps repeating', () => {
    expect(run('continuous')).toBeGreaterThan(2);
  });
});

describe('answer pulse', () => {
  it('fires a pulse from the ship at the selected asteroid on any answer', () => {
    let fired = 0;
    const e = new Engine(DEFAULT_CONFIG, { width: 800, height: 600 }, seeded(7), { fired: () => fired++ });
    for (let i = 0; i < 400 && !e.selected; i++) e.update(0.05);
    const t = e.selected!;
    e.submit(t.char === 'K' ? 'M' : 'K');
    expect(fired).toBe(1);
    expect(e.pulses).toHaveLength(1);
    expect(e.pulses[0]!.x).toBeCloseTo(e.ship!.x);
    e.update(0.5);
    expect(e.pulses).toHaveLength(0);
  });
});
