import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyConfigPatch, normalizeConfig } from '../src/config';
import type { Asteroid } from '../src/game/asteroid';
import { Director } from '../src/director';
import { BONUS_BASE_OFFSET, rollBonusPoints, type Bonus } from '../src/game/bonus';
import { Engine } from '../src/game/engine';
import { wrapDelta } from '../src/game/geometry';
import { SPIN_STATES, createShip, thrust, updateShip } from '../src/game/ship';
import { orderByThreat, stepSelection, timeToImpact } from '../src/game/targeting';
import { seeded } from '../src/rng';
import { TrainingLog } from '../src/training/log';
import { GameChunker } from '../src/training/gameChunker';
import { rebuildGameRecord } from '../shared/chunks/gameChunks';
import type { LevelChange, ScoreEvent } from '../src/game/engine';
import type { LevelProgress, LevelRule } from '../src/game/level-rule';
import { awardPoints, getScoringVersion, scoreGameRecord } from '../shared/scoring/scoring.js';

const W = { width: 1000, height: 600 };
const ast = (id: number, x: number, y: number, vx = 0, vy = 0, char = 'K'): Asteroid => ({
  id, char, x, y, vx, vy, radius: 30, angle: 0, spin: 0, hit: 0, hinted: false, shape: [{ x: 30, y: 0 }, { x: 0, y: 30 }, { x: -30, y: 0 }],
});

/** A clock the test sets by hand (stands in for the audio clock). */
const manualClock = () => ({ t: 0, now() { return this.t; } });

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
  const cfg = normalizeConfig({ pool: ['K', 'M'], wpm: 15 });
  const make = (events = {}) => new Engine(cfg, W, seeded(3), manualClock(), events);

  it('with Progressive off, difficulty does not change over time', () => {
    const e = make();
    e.time = 300; // five minutes of play
    expect(e.effectiveArcade()).toEqual({ asteroidSpeed: 55, spawnInterval: 3, maxAsteroids: 5, asteroidSize: 1 });
  });

  it('with Progressive on, difficulty follows the curve: Medium at minute 5', () => {
    const e = new Engine(normalizeConfig({ pool: ['K', 'M'], wpm: 15, progressive: true }), W, seeded(3), manualClock());
    expect(e.effectiveArcade()).toEqual({ asteroidSpeed: 55, spawnInterval: 3, maxAsteroids: 5, asteroidSize: 1 }); // minute 0
    e.time = 299.9;
    expect(e.effectiveArcade().asteroidSpeed).toBe(69.44); // still minute 4: 55 x 1.06^4
    e.time = 300;
    expect(e.effectiveArcade()).toEqual({ asteroidSpeed: 73.6, spawnInterval: 2.2, maxAsteroids: 7, asteroidSize: 0.86 });
  });

  it('with Progressive on, a kill at minute 5 scores 147', () => {
    const e = new Engine(normalizeConfig({ pool: ['K', 'M'], wpm: 15, progressive: true }), W, seeded(3), manualClock());
    e.time = 300;
    e.asteroids = [ast(1, 800, 300, 0, 0, 'K')];
    e.selectNearest();
    e.submit('k');
    expect(e.score).toBe(147); // 100 x arcade multiplier 1.4663 (streak 1)
  });

  it('with Progressive on, the asteroid count rises past the starting max but never past 12', () => {
    const e = new Engine(normalizeConfig({ pool: ['K', 'M'], progressive: true }), { width: 1280, height: 720 }, seeded(4), manualClock());
    e.time = 3600; // far past the limits: speed 150, interval 0.8, max 12, size 0.6
    let peak = 0;
    for (let i = 0; i < 400; i++) {
      e.update(0.05);
      if (e.ship) e.ship.invulnerable = 99; // keep the ship alive so the game does not end
      peak = Math.max(peak, e.asteroids.length);
    }
    expect(peak).toBeGreaterThan(5); // Medium starts at 5
    expect(peak).toBeLessThanOrEqual(12);
  });

  it('scores six consecutive kills with a streak that grows 0.1 per kill', () => {
    const e = make();
    const awards: number[] = [];
    for (let i = 0; i < 6; i++) {
      e.asteroids = [ast(i + 1, 800, 300, 0, 0, 'K')];
      e.selectNearest();
      const before = e.score;
      e.submit('k');
      awards.push(e.score - before);
    }
    expect(awards).toEqual([100, 110, 120, 130, 140, 150]);
    expect(e.streak).toBe(6);
    e.asteroids = [ast(50, 800, 300, 0, 0, 'K')];
    e.selectNearest();
    e.submit('m'); // wrong answer
    expect(e.streak).toBe(0);
  });

  it('scores a Hard-difficulty kill at 186', () => {
    const e = new Engine(applyConfigPatch(cfg, { difficulty: 'hard' }), W, seeded(3), manualClock());
    e.asteroids = [ast(1, 800, 300, 0, 0, 'K')];
    e.selectNearest();
    e.submit('k');
    expect(e.score).toBe(186);
  });

  it('uses the paddle speed (sendWpm), not the receive speed, in send mode', () => {
    const e = new Engine(normalizeConfig({ pool: ['K', 'M'], mode: 'send', wpm: 40, sendWpm: 15 }), W, seeded(3), manualClock());
    e.asteroids = [ast(1, 800, 300, 0, 0, 'K')];
    e.selectNearest();
    e.submit('k');
    expect(e.score).toBe(100);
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
    const e = new Engine({ ...DEFAULT_CONFIG, spawnInterval: 0.5, maxAsteroids: 3 }, W, seeded(11), manualClock());
    for (let i = 0; i < 400; i++) { e.update(0.05); if (e.ship) e.ship.invulnerable = 99; expect(e.asteroids.length).toBeLessThanOrEqual(3); }
    expect(e.asteroids.length).toBeGreaterThan(0);
  });

  it('auto-selects the first asteroid that appears', () => {
    const e = make();
    expect(e.selectedId).toBeNull();
    for (let i = 0; i < 20 && e.selectedId === null; i++) e.update(0.1);
    expect(e.selectedId).not.toBeNull();
  });

  const bonusAt = (points: number): Bonus => ({
    id: 1, kind: 'cherries', char: 'K', x: 100, y: 100, dir: 1,
    age: 1, duration: 8, plays: [0], points, played: 1,
  });

  it('a bonus collected at streak 0 pays its base and leaves the streak at 0', () => {
    const e = make();
    e.bonus = bonusAt(200);
    expect(e.claimBonus('k')).toBe(true);
    expect(e.score).toBe(200);
    expect(e.streak).toBe(0);
  });

  it('a bonus collected at streak 11 pays double and leaves the streak at 11', () => {
    const e = make();
    e.streak = 11; // streak multiplier at 11 is x2.0
    e.bonus = bonusAt(200);
    e.claimBonus('k');
    expect(e.score).toBe(400);
    expect(e.streak).toBe(11);
  });

  it('logs kills, streak resets and bonus pickups in order', () => {
    const e = make();
    e.asteroids = [ast(1, 800, 300, 0, 0, 'K')];
    e.selectNearest();
    e.submit('k');
    e.asteroids = [ast(2, 800, 300, 0, 0, 'K')];
    e.selectNearest();
    e.submit('m'); // wrong
    e.submit('m'); // wrong again at streak 0: no second reset event
    e.asteroids = []; // nothing selected, so the bonus letter is not blocked
    e.bonus = bonusAt(200);
    e.claimBonus('k');
    expect(e.scoreEvents.map((x) => x.type)).toEqual(['kill', 'streak_reset', 'bonus']);
    expect(e.scoreEvents[0]).toMatchObject({
      type: 'kill', asteroidId: 1, char: 'K', base: 100, streak: 1, points: 100,
      arcade: { asteroidSpeed: 55, spawnInterval: 3, maxAsteroids: 5, asteroidSize: 1 },
    });
    expect(e.scoreEvents[1]).toMatchObject({ type: 'streak_reset', reason: 'wrong', asteroidId: 2, typed: 'M' });
    expect(e.scoreEvents[2]).toMatchObject({ type: 'bonus', bonusId: 1, kind: 'cherries', char: 'K', base: 200, streak: 1, points: 200 });
  });

  it('logs a streak reset when the ship is lost', () => {
    const e = make();
    e.streak = 3;
    const s = e.ship!;
    e.asteroids = [ast(100, s.x, s.y)];
    e.update(0.01);
    expect(e.ship).toBeNull();
    expect(e.scoreEvents.at(-1)).toMatchObject({ type: 'streak_reset', reason: 'ship_lost' });
  });

  it('rolls bonus bases 100 above the old ranges, in steps of 50', () => {
    const rng = seeded(5);
    for (let i = 0; i < 200; i++) {
      const common = rollBonusPoints(rng, 'cherries'); // old range 100–200
      expect(common).toBeGreaterThanOrEqual(200);
      expect(common).toBeLessThanOrEqual(300);
      expect((common - 200) % 50).toBe(0);
      const rare = rollBonusPoints(rng, 'kitten'); // old range 900–1300
      expect(rare).toBeGreaterThanOrEqual(1000);
      expect(rare).toBeLessThanOrEqual(1400);
      expect((rare - 1000) % 50).toBe(0);
    }
  });
});

describe('config', () => {
  it('rejects garbage and keeps a nonempty pool', () => {
    const c = normalizeConfig({ pool: ['~', '§'], wpm: 9999, mode: 'x' });
    expect(c.pool).toEqual(DEFAULT_CONFIG.pool);
    expect(c.wpm).toBe(40);
    expect(c.mode).toBe('receive');
  });
});

describe('training log', () => {
  it('records latency from transmission end and flags early answers', () => {
    const log = new TrainingLog();
    log.selectTarget(5, 'K');
    log.presentationEnded(5, 10);
    const a = log.recordAttempt(12.5, 'k', false)!;
    expect(a.correct).toBe(true);
    expect(a.latency).toBeCloseTo(2.5);
    expect(a.heard).toBe(1);
    log.selectTarget(6, 'M');
    log.presentationEnded(6, 20);
    const early = log.recordAttempt(19.7, 'x', false)!;
    expect(early.early).toBe(true);
    expect(early.correct).toBe(false);
    expect(log.summary().attempts).toBe(2);
  });

  it('stores whether the target was hinted when the answer was made', () => {
    const log = new TrainingLog();
    log.selectTarget(5, 'K');
    const hinted = log.recordAttempt(1, 'k', true)!;
    expect(hinted.hinted).toBe(true);
    expect(hinted.correct).toBe(true);
    const plain = log.recordAttempt(2, 'k', false)!;
    expect(plain.hinted).toBe(false);
    expect(log.attempts).toHaveLength(2);
  });
});

describe('Director playback', () => {
  const run = (playback: 'once' | 'continuous') => {
    const tones: number[] = [];
    const sink = { tone: (s: number) => void tones.push(s), cancel: () => {} };
    const clock = { t: 0, now() { return this.t; } };
    const d = new Director(sink, sink, clock, new TrainingLog(), { ...DEFAULT_CONFIG, playback }, () => {});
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
    const e = new Engine(DEFAULT_CONFIG, { width: 800, height: 600 }, seeded(7), manualClock(), { fired: () => fired++ });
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

describe('bonus objects', () => {
  const cfg = { ...DEFAULT_CONFIG, mode: 'receive' as const, spawnInterval: 99, maxAsteroids: 0 };
  const bigW = { width: 1280, height: 720 };

  it('appears one at a time, between 60 and 240 s apart, and always leaves', () => {
    const e = new Engine(cfg, bigW, seeded(5), manualClock());
    let appearances: number[] = [];
    let prev = false;
    for (let t = 0; t < 3000; t += 0.1) {
      e.update(0.1);
      if (e.bonus && !prev) appearances.push(t);
      prev = !!e.bonus;
    }
    expect(appearances.length).toBeGreaterThan(8);
    for (let i = 1; i < appearances.length; i++) {
      const gap = appearances[i]! - appearances[i - 1]!;
      expect(gap).toBeGreaterThan(59.5);
      expect(gap).toBeLessThan(240.5);
    }
  });

  it('fires plays, and collecting needs the letter to have sounded', () => {
    const plays: string[] = [];
    let got = 0;
    const e = new Engine(cfg, bigW, seeded(9), manualClock(), { bonusPlay: (b) => plays.push(b.char), bonusCollected: () => got++ });
    e.setBonusInterval(1, 1);
    while (!e.bonus) e.update(0.05);
    const b = e.bonus;
    expect(e.claimBonus(b.char)).toBe(false); // not heard yet
    while (plays.length === 0) e.update(0.05);
    expect(e.claimBonus(b.char === 'Q' ? 'Z' : 'Q')).toBe(false); // wrong letter
    expect(e.claimBonus(b.char.toLowerCase())).toBe(true);
    expect(got).toBe(1);
    expect(e.bonus).toBeNull();
  });

  it('plays 2-3 times per crossing and reports it leaving', () => {
    const plays: number[] = [];
    let gone = 0;
    const e = new Engine(cfg, bigW, seeded(2), manualClock(), { bonusPlay: () => plays.push(1), bonusGone: () => gone++ });
    e.setBonusInterval(1, 1);
    while (!e.bonus) e.update(0.05);
    while (e.bonus) e.update(0.05);
    expect(plays.length).toBeGreaterThanOrEqual(2);
    expect(plays.length).toBeLessThanOrEqual(3);
    expect(gone).toBe(1);
  });
});

describe('Director bonus audio', () => {
  it('never sounds the bonus letter over the target, and the target carries on after', () => {
    const clock = { t: 0, now() { return this.t; } };
    const rec = () => {
      const tones: { s: number; e: number }[] = [];
      return {
        tones,
        tone: (s: number, d: number) => void tones.push({ s, e: s + d }),
        cancel: () => {
          const now = clock.t;
          for (let i = tones.length - 1; i >= 0; i--) {
            if (tones[i]!.s >= now) tones.splice(i, 1);
            else tones[i]!.e = Math.min(tones[i]!.e, now);
          }
        },
      };
    };
    const target = rec(), ref = rec(), bonus = rec();
    const cfg = { ...DEFAULT_CONFIG, mode: 'receive' as const, playback: 'continuous' as const, repeatGap: 0.3, maxRepeats: 0 };
    const d = new Director(target, ref, clock, new TrainingLog(), cfg, () => {}, bonus);
    d.select(ast(900, 0, 0, 0, 0, 'Q'));
    // Fire bonus plays at many different moments across the target's cycle.
    for (let i = 0; i < 600; i++) {
      clock.t += 0.05;
      if (i % 37 === 5) d.playBonus({ id: 1, char: 'K' });
      d.update();
    }
    expect(bonus.tones.length).toBeGreaterThan(5);
    const overlap = bonus.tones.some((b) => target.tones.some((a) => a.s < b.e && b.s < a.e));
    expect(overlap).toBe(false);
    const lastTarget = Math.max(...target.tones.map((t) => t.e));
    expect(lastTarget).toBeGreaterThan(clock.t - 6); // target still repeating at the end
  });
});

describe('answer facts', () => {
  it('a kill event carries the answer facts of the destroyed asteroid', () => {
    const clock = manualClock();
    const e = new Engine(normalizeConfig({ pool: ['K', 'M'], wpm: 15 }), W, seeded(3), clock);
    clock.t = 10;
    e.asteroids = [ast(1, 800, 300, 0, 0, 'K')];
    e.selectNearest();
    e.noteHeard({ kind: 'asteroid', id: 1 }, 10.2);
    clock.t = 11;
    e.noteReplay();
    clock.t = 11.5;
    e.submit('m'); // wrong
    clock.t = 12;
    e.submit('k');
    expect(e.scoreEvents.at(-1)).toMatchObject({
      type: 'kill',
      answer: {
        firstSelectedAt: 10, firstHeardAt: 10.2, answeredAt: 12, answerSeconds: 1.8, answerFrom: 'first_heard',
        presentationsHeard: 1, replays: 1, wrongAttempts: [{ char: 'M', at: 11.5 }],
      },
    });
  });

  it('in Send mode, a bonus is timed from when it appeared', () => {
    const clock = manualClock();
    const cfg = { ...DEFAULT_CONFIG, mode: 'send' as const, spawnInterval: 99, maxAsteroids: 0 };
    const e = new Engine(cfg, { width: 1280, height: 720 }, seeded(9), clock);
    e.setBonusInterval(1, 1);
    for (let i = 0; i < 1000 && !e.bonus; i++) { clock.t += 0.05; e.update(0.05); }
    const b = e.bonus!;
    const appearedAt = Math.round(clock.t * 1000) / 1000;
    clock.t += 2;
    expect(e.claimBonus(b.char)).toBe(true);
    expect(e.scoreEvents.at(-1)).toMatchObject({
      type: 'bonus',
      answer: { firstSelectedAt: appearedAt, answerSeconds: 2, answerFrom: 'first_selected' },
    });
  });
});

describe('game record', () => {
  it('bundles the version, the settings the game started with, its length, score and events', () => {
    const e = new Engine(applyConfigPatch(normalizeConfig({ pool: ['K', 'M'], wpm: 15, progressive: true }), { difficulty: 'hard' }), W, seeded(3), manualClock());
    e.time = 61.23456;
    e.asteroids = [ast(1, 800, 300, 0, 0, 'K')];
    e.selectNearest();
    e.submit('k');
    expect(e.gameRecord()).toEqual({
      scoringVersion: 'v1',
      durationSeconds: 61.235,
      finalScore: e.score,
      levels: [{
        settings: {
          mode: 'receive', pool: ['K', 'M'], wpm: 15, sendWpm: DEFAULT_CONFIG.sendWpm, difficulty: 'hard', progressive: true,
          playback: DEFAULT_CONFIG.playback,
          startArcade: { asteroidSpeed: 85, spawnInterval: 1.5, maxAsteroids: 8, asteroidSize: 0.8 },
        },
        startSeconds: 0,
        endSeconds: 61.235,
        score: e.score,
        events: e.scoreEvents,
      }],
    });
  });

  it('is a copy: later play does not change a record already taken', () => {
    const e = new Engine(normalizeConfig({ pool: ['K', 'M'] }), W, seeded(3), manualClock());
    const record = e.gameRecord();
    e.asteroids = [ast(1, 800, 300, 0, 0, 'K')];
    e.selectNearest();
    e.submit('k');
    expect(record.levels[0]!.events).toEqual([]);
    expect(record.finalScore).toBe(0);
  });
});

describe('levels', () => {
  const cfg = normalizeConfig({ pool: ['K', 'M'], wpm: 15 });
  /** A rule that records what it was shown, adds 'R' once `ready` is set, and reports `progress` as set. */
  const stubRule = () => {
    const s = { ready: false, progress: null as LevelProgress | null, seen: [] as { k: number; kAcc: number; secs: number }[] };
    const rule: LevelRule = {
      nextPool: (pool, t, secs) => {
        s.seen.push({ k: t.answers('K'), kAcc: t.recentAccuracy('K', 10), secs });
        return s.ready ? [...pool, 'R'] : null;
      },
      progress: () => s.progress,
    };
    return { s, rule };
  };
  const kill = (e: Engine, id: number, ch: string) => {
    e.asteroids = [ast(id, 800, 300, 0, 0, ch)];
    e.selectNearest();
    e.submit(ch);
  };
  const miss = (e: Engine, id: number, ch: string, typed: string) => {
    e.asteroids = [ast(id, 800, 300, 0, 0, ch)];
    e.selectNearest();
    e.submit(typed);
  };
  /** Spawns one asteroid per update for `updates` updates and returns the characters drawn. */
  const drawChars = (e: Engine, updates: number): string[] => {
    const chars: string[] = [];
    for (let i = 0; i < updates; i++) {
      e.update(0.6);
      for (const a of e.asteroids) chars.push(a.char);
      e.asteroids = [];
    }
    return chars;
  };
  const shareOf = (chars: string[], ch: string) => chars.filter((c) => c === ch).length / chars.length;

  it('counts an asteroid once, correct only if the first answer was right', () => {
    const { s, rule } = stubRule();
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    miss(e, 1, 'K', 'm');
    kill(e, 1, 'K');
    expect(s.seen.at(-1)).toMatchObject({ k: 1, kAcc: 0 });
  });

  it('counts a wrong answer even if that asteroid is never destroyed', () => {
    const { s, rule } = stubRule();
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    miss(e, 1, 'K', 'm');
    kill(e, 2, 'K');
    expect(s.seen.at(-1)).toMatchObject({ k: 2, kAcc: 0.5 });
  });

  it('does not count bonus claims', () => {
    const { s, rule } = stubRule();
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    e.bonus = { id: 1, kind: 'cherries', char: 'K', x: 100, y: 100, dir: 1, age: 1, duration: 8, plays: [0], points: 200, played: 1 };
    expect(e.claimBonus('k')).toBe(true);
    kill(e, 2, 'K');
    expect(s.seen.at(-1)!.k).toBe(1);
  });

  it('asks the rule only after a correct answer, with the time spent in the level', () => {
    const { s, rule } = stubRule();
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    e.time = 50;
    miss(e, 1, 'K', 'm');
    expect(s.seen).toHaveLength(0);
    kill(e, 1, 'K');
    expect(s.seen.at(-1)!.secs).toBe(50);
  });

  it('starts the next level with the extra character and keeps score, lives and streak', () => {
    const { s, rule } = stubRule();
    s.ready = true;
    const changes: LevelChange[] = [];
    const e = new Engine(cfg, W, seeded(3), manualClock(), { levelUp: (c) => changes.push(c) }, { levelRule: rule });
    kill(e, 1, 'K');
    expect(changes).toEqual([{ level: 2, newChar: 'R', pool: ['K', 'M', 'R'] }]);
    expect(e.level).toBe(2);
    expect(e.config.pool).toEqual(['K', 'M', 'R']);
    expect(e.score).toBe(100);
    expect(e.streak).toBe(1);
    expect(e.lives).toBe(3);
  });

  it('rejects a rule pool that is not the current pool plus exactly one character', () => {
    const rule: LevelRule = { nextPool: () => ['K', 'R'], progress: () => null };
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    expect(() => kill(e, 1, 'K')).toThrow();
  });

  it('scores level 2 with the larger pool', () => {
    const { s, rule } = stubRule();
    s.ready = true;
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    kill(e, 1, 'K');
    e.beginLevel();
    s.ready = false;
    kill(e, 2, 'K');
    const ev = e.scoreEvents.at(-1) as Extract<ScoreEvent, { type: 'kill' }>;
    expect(ev.points).toBe(awardPoints(getScoringVersion('v1'), { base: 100, streak: ev.streak, charCount: 3, wpm: cfg.wpm, arcade: ev.arcade }));
  });

  it('records each level with its own settings, span, subtotal and events', () => {
    const { s, rule } = stubRule();
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    e.time = 10;
    kill(e, 1, 'K');
    e.time = 200;
    s.ready = true;
    kill(e, 2, 'K');
    e.beginLevel();
    s.ready = false;
    e.time = 210;
    kill(e, 3, 'K');
    const record = e.gameRecord();
    expect(record.levels).toHaveLength(2);
    expect(record.levels[0]!.endSeconds).toBe(200);
    expect(record.levels[1]!.startSeconds).toBe(200);
    expect(record.levels[1]!.settings.pool).toEqual(['K', 'M', 'R']);
    expect(record.levels[1]!.settings.startArcade).toEqual(record.levels[0]!.settings.startArcade);
    expect(record.levels[0]!.score + record.levels[1]!.score).toBe(record.finalScore);
    expect(record.levels[0]!.events.length + record.levels[1]!.events.length).toBe(e.scoreEvents.length);
  });

  it('scoreGameRecord of the record equals the engine score', () => {
    const { s, rule } = stubRule();
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    kill(e, 1, 'K');
    kill(e, 2, 'K');
    miss(e, 3, 'K', 'm');
    s.ready = true;
    kill(e, 4, 'K');
    kill(e, 5, 'K');
    kill(e, 6, 'K');
    expect(e.level).toBeGreaterThan(1);
    expect(scoreGameRecord(getScoringVersion('v1'), e.gameRecord())).toBe(e.score);
    expect(e.score).toBeGreaterThan(0);
  });

  it('chunks of a played game rebuild its record', () => {
    const { s, rule } = stubRule();
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    const chunker = new GameChunker({ gameId: 'game-rebuild', playedAt: 0, scoringVersion: e.scoringVersionId, name: 'K1ABC' });
    const chunks = [chunker.start(e.gameRecord())];
    kill(e, 1, 'K');
    kill(e, 2, 'K');
    chunks.push(chunker.tick(e.gameRecord(), false));
    miss(e, 3, 'K', 'm');
    s.ready = true;
    kill(e, 4, 'K');
    kill(e, 5, 'K');
    kill(e, 6, 'K');
    expect(e.level).toBeGreaterThan(1);
    chunks.push(chunker.tick(e.gameRecord(), false));
    chunks.push(chunker.final(e.gameRecord(), 'over', false));
    expect(rebuildGameRecord(e.scoringVersionId, chunks)).toEqual(e.gameRecord());
  });

  it('never changes level without a rule', () => {
    const e = new Engine(cfg, W, seeded(3), manualClock());
    for (let i = 1; i <= 20; i++) kill(e, i, 'K');
    expect(e.level).toBe(1);
    expect(e.gameRecord().levels).toHaveLength(1);
  });

  it('draws the new character twice as often until it has 10 answers', () => {
    const { s, rule } = stubRule();
    const e = new Engine({ ...cfg, spawnInterval: 0.5, maxAsteroids: 20 }, W, seeded(11), manualClock(), {}, { levelRule: rule });
    s.ready = true;
    kill(e, 1, 'K');
    e.beginLevel();
    s.ready = false;
    const first = drawChars(e, 3000);
    expect(shareOf(first, 'R')).toBeGreaterThan(0.46);
    expect(shareOf(first, 'R')).toBeLessThan(0.54);
    for (let i = 0; i < 10; i++) kill(e, 100 + i, 'R');
    const second = drawChars(e, 3000);
    expect(shareOf(second, 'R')).toBeGreaterThan(1 / 3 - 0.04);
    expect(shareOf(second, 'R')).toBeLessThan(1 / 3 + 0.04);
  });

  it('keeps the weighted draw when setConfig names the same characters', () => {
    const { s, rule } = stubRule();
    const e = new Engine({ ...cfg, spawnInterval: 0.5, maxAsteroids: 20 }, W, seeded(11), manualClock(), {}, { levelRule: rule });
    s.ready = true;
    kill(e, 1, 'K');
    e.beginLevel();
    s.ready = false;
    e.setConfig({ ...e.config, pool: ['R', 'K', 'M'] });
    const chars = drawChars(e, 3000);
    expect(shareOf(chars, 'R')).toBeGreaterThan(0.46);
    expect(shareOf(chars, 'R')).toBeLessThan(0.54);
  });

  it('reports the level rule progress, and null without a rule', () => {
    const { s, rule } = stubRule();
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    s.progress = { fill: 0.4, close: null };
    expect(e.levelProgress()).toEqual({ fill: 0.4, close: null });
    const none = new Engine(cfg, W, seeded(3), manualClock());
    expect(none.levelProgress()).toBeNull();
  });

  it('reports no level progress after game over', () => {
    const { s, rule } = stubRule();
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
    s.progress = { fill: 0.4, close: null };
    expect(e.levelProgress()).toEqual({ fill: 0.4, close: null });
    e.lives = 1;
    const ship = e.ship!;
    e.asteroids = [ast(100, ship.x, ship.y)];
    e.update(0.016);
    expect(e.gameOver).toBe(true);
    expect(e.levelProgress()).toBeNull();
  });

  describe('almost-there event', () => {
    const close = { kind: 'time' as const, secondsLeft: 30 };

    it('fires once per level, the first time the level is close', () => {
      const { s, rule } = stubRule();
      const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
      e.time = 5;
      s.progress = { fill: 0.5, close };
      e.update(0.1);
      expect(e.almostThere).toEqual({ close, mode: 'receive', at: e.time });
      const at = e.time;
      s.progress = { fill: 0.6, close: null };
      e.update(0.1);
      s.progress = { fill: 0.7, close };
      e.update(0.1);
      expect(e.almostThere!.at).toBe(at);
    });

    it('fires again in the next level', () => {
      const { s, rule } = stubRule();
      const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
      s.progress = { fill: 0.5, close };
      e.update(0.1);
      const firstAt = e.almostThere!.at;
      s.progress = null;
      s.ready = true;
      kill(e, 1, 'K');
      expect(e.almostThere).toBeNull();
      e.beginLevel();
      s.ready = false;
      s.progress = { fill: 0.5, close };
      e.update(0.1);
      expect(e.almostThere).toEqual({ close, mode: 'receive', at: e.time });
      expect(e.almostThere!.at).not.toBe(firstAt);
    });

    it('does not fire on the answer that unlocks the next level', () => {
      const { s, rule } = stubRule();
      s.ready = true;
      s.progress = { fill: 0.9, close };
      const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
      kill(e, 1, 'K');
      expect(e.levelIntro).not.toBeNull();
      expect(e.almostThere).toBeNull();
    });

    it('does not fire without a level rule', () => {
      const e = new Engine(cfg, W, seeded(3), manualClock());
      e.update(0.1);
      e.update(0.1);
      expect(e.almostThere).toBeNull();
    });

    it('keeps the mode it fired in when the config changes later', () => {
      const { s, rule } = stubRule();
      const e = new Engine({ ...cfg, mode: 'learning' }, W, seeded(3), manualClock(), {}, { levelRule: rule });
      s.progress = { fill: 0.5, close };
      e.update(0.1);
      e.setConfig({ ...e.config, mode: 'receive' });
      expect(e.almostThere!.mode).toBe('learning');
    });

    it('is cleared by game over', () => {
      const { s, rule } = stubRule();
      const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
      s.progress = { fill: 0.5, close };
      e.update(0.1);
      expect(e.almostThere).not.toBeNull();
      e.lives = 1;
      const ship = e.ship!;
      e.asteroids = [ast(100, ship.x, ship.y)];
      e.update(0.016);
      expect(e.gameOver).toBe(true);
      expect(e.almostThere).toBeNull();
    });
  });

  describe('level intro', () => {
    it('clears the field and holds the game while the intro runs', () => {
      const { s, rule } = stubRule();
      s.ready = true;
      const selections: (Asteroid | null)[] = [];
      let bonusGoneCount = 0;
      let introSeenByLevelUp: LevelChange | null | undefined;
      const e: Engine = new Engine(cfg, W, seeded(3), manualClock(), {
        selected: (a) => selections.push(a),
        bonusGone: () => bonusGoneCount++,
        levelUp: () => { introSeenByLevelUp = e.levelIntro; },
      }, { levelRule: rule });
      e.asteroids = [ast(1, 800, 300, 0, 0, 'K'), ast(2, 200, 100, 0, 0, 'M')];
      e.bonus = { id: 9, kind: 'cherries', char: 'K', x: 100, y: 100, dir: 1, age: 1, duration: 8, plays: [0], points: 200, played: 1 };
      e.selectNearest();
      e.submit(e.selected!.char === 'Z' ? 'Q' : 'Z'); // wrong: sets lastWrong
      expect(e.lastWrong).not.toBeNull();
      e.hitFlash = 0.3;
      e.submit(e.selected!.char);
      expect(e.lastAward).toBeNull();
      expect(e.lastWrong).toBeNull();
      expect(e.levelIntro).toEqual({ level: 2, newChar: 'R', pool: ['K', 'M', 'R'] });
      expect(introSeenByLevelUp).toEqual({ level: 2, newChar: 'R', pool: ['K', 'M', 'R'] });
      expect(e.asteroids).toEqual([]);
      expect(e.bonus).toBeNull();
      expect(bonusGoneCount).toBe(1);
      expect(e.selectedId).toBeNull();
      expect(selections.at(-1)).toBeNull();
      expect(e.ship).not.toBeNull();

      const shipBefore = structuredClone(e.ship);
      const t = e.time;
      expect(e.hitFlash).toBe(0.3);
      for (let i = 0; i < 200; i++) e.update(0.05);
      expect(e.hitFlash).toBe(0);
      expect(e.time).toBe(t);
      expect(e.asteroids).toEqual([]);
      expect(e.ship).toEqual(shipBefore);

      e.asteroids = [ast(5, 800, 300, 0, 0, 'K')];
      e.select(1);
      e.thrust(1);
      expect(e.selectedId).toBeNull();
      expect(e.ship).toEqual(shipBefore);
      expect(e.submit('k')).toBe('none');
      expect(e.claimBonus('k')).toBe(false);
    });

    it('beginLevel resumes play', () => {
      const { s, rule } = stubRule();
      s.ready = true;
      const selections: (Asteroid | null)[] = [];
      const e = new Engine(cfg, W, seeded(3), manualClock(), { selected: (a) => selections.push(a) }, { levelRule: rule });
      kill(e, 1, 'K');
      s.ready = false;
      selections.length = 0;
      e.beginLevel();
      expect(e.levelIntro).toBeNull();
      const t = e.time;
      for (let i = 0; i < 20; i++) e.update(0.05);
      expect(e.time).toBeCloseTo(t + 1);
      expect(e.asteroids.length).toBeGreaterThan(0);
      expect(selections[0]).not.toBeNull();
      expect(selections[0]).toBe(e.asteroids[0]);
    });

    it('rejects a pool change mid-level when a level rule is set', () => {
      const { rule } = stubRule();
      const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: rule });
      expect(() => e.setConfig({ ...e.config, pool: ['K', 'M', 'R'] })).toThrow(/mid-level/);
      expect(e.config.pool).toEqual(['K', 'M']);
    });

    it('allows a pool change when no level rule is set', () => {
      const e = new Engine(cfg, W, seeded(3), manualClock());
      e.setConfig({ ...e.config, pool: ['K', 'M', 'R'] });
      expect(e.config.pool).toEqual(['K', 'M', 'R']);
    });

    it('beginLevel without an intro throws', () => {
      const e = new Engine(cfg, W, seeded(3), manualClock());
      expect(() => e.beginLevel()).toThrow('No level intro to end');
    });
  });
});

describe('first-try accuracy', () => {
  const cfg = normalizeConfig({ pool: ['K', 'M'], wpm: 15 });
  const kill = (e: Engine, id: number, ch: string) => {
    e.asteroids = [ast(id, 800, 300, 0, 0, ch)];
    e.selectNearest();
    e.submit(ch);
  };
  const miss = (e: Engine, id: number, ch: string, typed: string) => {
    e.asteroids = [ast(id, 800, 300, 0, 0, ch)];
    e.selectNearest();
    e.submit(typed);
  };

  it('is null before the first counted answer', () => {
    const e = new Engine(cfg, W, seeded(3), manualClock());
    expect(e.firstTryAccuracy).toBeNull();
  });

  it('counts an asteroid once: a miss then a correct answer to it is one wrong answer', () => {
    const e = new Engine(cfg, W, seeded(3), manualClock());
    miss(e, 1, 'K', 'm');
    kill(e, 1, 'K');
    expect(e.firstTryAccuracy).toBe(0);
    kill(e, 2, 'K');
    expect(e.firstTryAccuracy).toBe(0.5);
  });

  it('ignores hinted asteroids', () => {
    const e = new Engine(cfg, W, seeded(3), manualClock());
    kill(e, 1, 'K');
    e.asteroids = [{ ...ast(2, 800, 300, 0, 0, 'K'), hinted: true }];
    e.selectNearest();
    e.submit('K');
    expect(e.firstTryAccuracy).toBe(1);
  });

  it('spans levels and is not reset by a level change', () => {
    const e = new Engine(cfg, W, seeded(3), manualClock(), {}, { levelRule: { nextPool: (p) => (p.includes('R') ? null : [...p, 'R']), progress: () => null } });
    miss(e, 1, 'K', 'm');
    kill(e, 2, 'K');
    expect(e.level).toBe(2);
    e.beginLevel();
    kill(e, 3, 'K');
    expect(e.firstTryAccuracy).toBeCloseTo(2 / 3);
  });
});

describe('hints', () => {
  const cfg = normalizeConfig({ pool: ['K', 'M'], wpm: 15, hints: true });
  /** A rule that records what it was shown and adds 'R' once `ready` is set. */
  const stubRule = () => {
    const s = { ready: false, seen: [] as { k: number }[] };
    const rule: LevelRule = {
      nextPool: (pool, t) => {
        s.seen.push({ k: t.answers('K') });
        return s.ready ? [...pool, 'R'] : null;
      },
      progress: () => null,
    };
    return { s, rule };
  };
  const selectOnly = (e: Engine, id: number, ch: string) => {
    e.asteroids = [ast(id, 800, 300, 0, 0, ch)];
    e.selectNearest();
  };
  const kill = (e: Engine, id: number, ch: string) => {
    selectOnly(e, id, ch);
    e.submit(ch);
  };

  it('hint marks the selected asteroid only when hints are on', () => {
    const e = new Engine(cfg, W, seeded(1), manualClock());
    selectOnly(e, 1, 'K');
    expect(e.hint()).toBe(true);
    expect(e.asteroids[0]!.hinted).toBe(true);
    expect(e.hint()).toBe(false);

    const off = new Engine(normalizeConfig({ pool: ['K', 'M'], wpm: 15, hints: false }), W, seeded(1), manualClock());
    selectOnly(off, 1, 'K');
    expect(off.hint()).toBe(false);
    expect(off.asteroids[0]!.hinted).toBe(false);
  });

  it('hint does nothing in modes that already show letters', () => {
    for (const mode of ['learning', 'send'] as const) {
      const e = new Engine(normalizeConfig({ pool: ['K', 'M'], wpm: 15, hints: true, mode }), W, seeded(1), manualClock());
      selectOnly(e, 1, 'K');
      expect(e.hint()).toBe(false);
      expect(e.asteroids[0]!.hinted).toBe(false);
    }
  });

  it('hint does nothing with no selection, after game over, or during a level intro', () => {
    const empty = new Engine(cfg, W, seeded(1), manualClock());
    empty.asteroids = [];
    expect(empty.hint()).toBe(false);

    const over = new Engine(cfg, W, seeded(1), manualClock());
    selectOnly(over, 1, 'K');
    over.gameOver = true;
    expect(over.hint()).toBe(false);
    expect(over.asteroids[0]!.hinted).toBe(false);

    const { s, rule } = stubRule();
    s.ready = true;
    const e = new Engine(cfg, W, seeded(1), manualClock(), {}, { levelRule: rule });
    kill(e, 1, 'K');
    expect(e.levelIntro).not.toBeNull();
    // Selection is set by hand so that only the intro guard can refuse the hint.
    e.asteroids = [ast(2, 800, 300, 0, 0, 'K')];
    e.selectedId = 2;
    expect(e.hint()).toBe(false);
    expect(e.asteroids[0]!.hinted).toBe(false);
  });

  it('a hinted kill scores 0, resets the streak, and counts one hint', () => {
    const e = new Engine(cfg, W, seeded(1), manualClock());
    e.streak = 4;
    selectOnly(e, 1, 'K');
    e.hint();
    const scoreBefore = e.score;
    expect(e.submit('k')).toBe('correct');
    expect(e.score).toBe(scoreBefore);
    expect(e.streak).toBe(0);
    expect(e.hintCount).toBe(1);
    const [kill, reset] = e.scoreEvents.slice(-2);
    expect(kill).toMatchObject({ type: 'kill', hinted: true, points: 0, streak: 5, base: 100 });
    expect(reset).toEqual({ type: 'streak_reset', t: 0, reason: 'hinted', asteroidId: 1 });
  });

  it('a hinted kill at streak 0 still logs the reset', () => {
    const e = new Engine(cfg, W, seeded(1), manualClock());
    selectOnly(e, 1, 'K');
    e.hint();
    e.submit('k');
    expect(e.scoreEvents.map((ev) => ev.type)).toEqual(['kill', 'streak_reset']);
  });

  it('an ordinary kill is logged with hinted: false', () => {
    const e = new Engine(cfg, W, seeded(1), manualClock());
    kill(e, 1, 'K');
    expect(e.scoreEvents[0]).toMatchObject({ type: 'kill', hinted: false, points: 100 });
    expect(e.hintCount).toBe(0);
  });

  it('hinted answers are not tallied, right or wrong', () => {
    const { s, rule } = stubRule();
    const e = new Engine(cfg, W, seeded(1), manualClock(), {}, { levelRule: rule });
    e.streak = 2;
    selectOnly(e, 1, 'K');
    e.hint();
    expect(e.submit('m')).toBe('wrong');
    expect(e.asteroids[0]!.hit).toBeGreaterThan(0);
    expect(e.scoreEvents.at(-1)).toMatchObject({ type: 'streak_reset', reason: 'wrong' });
    expect(e.submit('k')).toBe('correct');
    expect(s.seen).toEqual([]);

    kill(e, 2, 'K');
    expect(s.seen.at(-1)!.k).toBe(1);
  });

  it('an asteroid hinted before hints are turned off still scores 0', () => {
    const e = new Engine(cfg, W, seeded(1), manualClock());
    selectOnly(e, 1, 'K');
    e.hint();
    e.setConfig({ ...cfg, hints: false });
    e.submit('k');
    expect(e.scoreEvents[0]).toMatchObject({ type: 'kill', points: 0, hinted: true });
  });
});

describe('Director heard reports', () => {
  const setup = (mode: 'receive' | 'send' = 'receive') => {
    const clock = manualClock();
    const sink = { tone: () => {}, cancel: () => {} };
    const heard: { kind: string; id: number; at: number }[] = [];
    const d = new Director(sink, sink, clock, new TrainingLog(), { ...DEFAULT_CONFIG, mode, playback: 'once' as const },
      (target, at) => heard.push({ ...target, at }), sink);
    const run = (until: number) => { while (clock.t < until - 1e-9) { clock.t += 0.05; d.update(); } };
    return { d, heard, run };
  };

  it('reports the target when its Morse starts, not one switched away within the select delay', () => {
    const { d, heard, run } = setup();
    d.select(ast(900, 0, 0, 0, 0, 'E'));
    run(0.1);
    d.select(ast(901, 0, 0, 0, 0, 'E')); // switched before 900 sounded
    run(1);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ kind: 'asteroid', id: 901 });
    expect(heard[0]!.at).toBeCloseTo(0.3);
  });

  it('reports a bonus letter when it sounds', () => {
    const { d, heard, run } = setup();
    d.playBonus({ id: 7, char: 'K' });
    run(1);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ kind: 'bonus', id: 7 });
    expect(heard[0]!.at).toBeCloseTo(0.1);
  });

  it('replay says whether it replayed', () => {
    const r = setup();
    expect(r.d.replay()).toBe(false); // nothing selected
    r.d.select(ast(900, 0, 0, 0, 0, 'E'));
    expect(r.d.replay()).toBe(true);
    const send = setup('send');
    send.d.select(ast(900, 0, 0, 0, 0, 'E'));
    expect(send.d.replay()).toBe(false); // nothing is played in Send mode
  });
});

describe('Director level intro', () => {
  type Span = { s: number; e: number };
  const setup = (mode: 'receive' | 'send' = 'receive') => {
    const clock = manualClock();
    const targetTones: Span[] = [];
    const introTones: Span[] = [];
    const recorder = (into: Span[]) => ({
      tone: (s: number, d: number) => void into.push({ s, e: s + d }),
      cancel: () => {},
    });
    const d = new Director(recorder(targetTones), recorder(introTones), clock, new TrainingLog(),
      { ...DEFAULT_CONFIG, mode, playback: 'once' as const }, () => {});
    const run = (until: number) => { while (clock.t < until - 1e-9) { clock.t += 0.05; d.update(); } };
    return { d, clock, targetTones, introTones, run };
  };

  it('plays the new character 3 times, then reports done', () => {
    const { d, introTones, run } = setup();
    let done = 0;
    d.playLevelIntro('R', () => done++);
    run(15);
    expect(introTones).toHaveLength(9); // 'R' is .-. : 3 tones per play
    expect(done).toBe(1);
  });

  it('plays in Send mode too', () => {
    const { d, introTones, run } = setup('send');
    let done = 0;
    d.playLevelIntro('R', () => done++);
    run(15);
    expect(introTones).toHaveLength(9);
    expect(done).toBe(1);
  });

  it('starts after a 0.6 s delay and leaves a 1 s gap between plays', () => {
    const { d, introTones, run } = setup();
    d.playLevelIntro('R', () => {});
    run(15);
    expect(introTones[0]!.s).toBeCloseTo(0.6);
    const playEnd = introTones[2]!.e;
    expect(introTones[3]!.s - playEnd).toBeCloseTo(1);
    expect(introTones[6]!.s - introTones[5]!.e).toBeCloseTo(1);
  });

  it('reports done only after the last play has ended', () => {
    const { d, clock, introTones, run } = setup();
    let doneAt: number | null = null;
    d.playLevelIntro('R', () => { doneAt = clock.t; });
    run(15);
    const lastToneEnd = introTones[8]!.e;
    expect(doneAt).not.toBeNull();
    expect(doneAt!).toBeGreaterThanOrEqual(lastToneEnd);
    expect(doneAt!).toBeLessThan(lastToneEnd + 0.1);
  });

  it('stopAll cancels the intro without reporting done', () => {
    const { d, introTones, run } = setup();
    let done = 0;
    d.playLevelIntro('R', () => done++);
    run(1);
    const toneCountAtStop = introTones.length;
    d.stopAll();
    run(15);
    expect(done).toBe(0);
    expect(introTones).toHaveLength(toneCountAtStop);
  });

  it('a new intro replaces a running one, and only the new one reports done', () => {
    const { d, run } = setup();
    let firstDone = 0;
    let secondDone = 0;
    d.playLevelIntro('R', () => firstDone++);
    run(1);
    d.playLevelIntro('K', () => secondDone++);
    run(20);
    expect(firstDone).toBe(0);
    expect(secondDone).toBe(1);
  });

  it('does not start the target while the intro plays', () => {
    const { d, targetTones, introTones, run } = setup();
    d.playLevelIntro('R', () => {});
    d.select(ast(900, 0, 0, 0, 0, 'E'));
    run(15);
    expect(targetTones).toEqual([]);
    expect(introTones).toHaveLength(9);
  });

  it('replay is refused while the intro plays', () => {
    const { d } = setup();
    d.select(ast(900, 0, 0, 0, 0, 'E'));
    d.playLevelIntro('R', () => {});
    expect(d.replay()).toBe(false);
  });

  it('refuses a character that cannot be played', () => {
    const { d } = setup();
    expect(() => d.playLevelIntro('~', () => {})).toThrow('Cannot play level intro for "~"');
  });
});

describe('bonus kinds', () => {
  it('weights the pick and rolls points within each kind\'s range', async () => {
    const { BONUS_DEFS, pickBonusKind, rollBonusPoints } = await import('../src/game/bonus');
    const rng = seeded(5);
    const n = 20000;
    const count: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const k = pickBonusKind(rng);
      count[k] = (count[k] ?? 0) + 1;
      const p = rollBonusPoints(rng, k);
      const [lo, hi] = BONUS_DEFS[k].points;
      expect(p).toBeGreaterThanOrEqual(lo + BONUS_BASE_OFFSET);
      expect(p).toBeLessThanOrEqual(hi + BONUS_BASE_OFFSET);
      expect(p % 50).toBe(0);
    }
    const total = Object.values(BONUS_DEFS).reduce((s, d) => s + d.weight, 0);
    for (const d of Object.values(BONUS_DEFS)) expect(Math.abs(count[d.kind]! / n - d.weight / total)).toBeLessThan(0.015);
  });
});

describe('bonus weights', () => {
  it('silly visitors total 10% and retro pick-ups 90%', async () => {
    const { BONUS_DEFS } = await import('../src/game/bonus');
    const silly = ['kitten', 'cow', 'crow', 'duck', 'toaster', 'disco'] as const;
    const total = Object.values(BONUS_DEFS).reduce((s, d) => s + d.weight, 0);
    expect(total).toBe(100);
    expect(silly.reduce((s, k) => s + BONUS_DEFS[k].weight, 0)).toBe(10);
  });
});
