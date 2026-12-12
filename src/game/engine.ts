import type { Config } from '../config';
import type { Rng } from '../rng';
import { range } from '../rng';
import { CharacterPool } from '../training/character-pool';
import type { Asteroid } from './asteroid';
import { isGone, spawnAsteroid } from './asteroid';
import type { Vec, World } from './geometry';
import { wrappedDistance } from './geometry';
import type { Particle } from './particles';
import { burst, updateParticles } from './particles';
import type { Ship } from './ship';
import { SHIP_RADIUS, INVULNERABLE_SECONDS, createShip, thrust, updateShip } from './ship';
import { orderByThreat, stepSelection } from './targeting';

export const START_LIVES = 3;
export const SAFE_SPAWN_DISTANCE = 220;
export const RESPAWN_DELAY = 1.5;
export const ASTEROID_POINTS = 100;
const HIT_FORGIVENESS = 0.85;
/** Duration of the non-destructive impact flash on a wrong answer. */
export const WRONG_FLASH_SECONDS = 0.6;

export type SubmitResult = 'correct' | 'wrong' | 'none';

export interface EngineEvents {
  /** Selection changed (id null = nothing selected). */
  selected?(a: Asteroid | null): void;
  destroyed?(a: Asteroid, points: number): void;
  shipLost?(livesLeft: number): void;
  respawned?(): void;
  gameOver?(): void;
}

export class Engine {
  readonly world: World;
  config: Config;
  asteroids: Asteroid[] = [];
  particles: Particle[] = [];
  ship: Ship | null;
  lives = START_LIVES;
  score = 0;
  selectedId: number | null = null;
  gameOver = false;
  /** Seconds of game time elapsed. */
  time = 0;
  /** Last awarded points, for the HUD's "why" popup. */
  lastAward: { points: number; x: number; y: number; at: number } | null = null;
  /** Last wrong answer (the key pressed), for the top-of-screen feedback line. */
  lastWrong: { char: string; at: number } | null = null;
  /** Screen-shake timer (seconds) for wrong-answer impacts. */
  shake = 0;
  /** Ship-hit flash timer for the renderer. */
  hitFlash = 0;

  private pool: CharacterPool;
  private nextId = 1;
  private spawnTimer = 0.4;
  private respawnTimer = 0;

  constructor(
    config: Config,
    world: World,
    private readonly rng: Rng,
    private readonly events: EngineEvents = {},
  ) {
    this.config = config;
    this.world = world;
    this.pool = new CharacterPool(config.pool);
    this.ship = createShip(rng, world.width / 2, world.height / 2);
  }

  setConfig(config: Config): void {
    this.config = config;
    this.pool = new CharacterPool(config.pool);
  }

  get selected(): Asteroid | null {
    return this.asteroids.find((a) => a.id === this.selectedId) ?? null;
  }

  /** Asteroids nearest-first by time to impact. */
  ordered(): Asteroid[] {
    const ref = this.ship ?? { x: this.world.width / 2, y: this.world.height / 2, vx: 0, vy: 0 };
    return orderByThreat(ref, this.asteroids, SHIP_RADIUS, this.world);
  }

  update(dt: number): void {
    if (this.gameOver) {
      updateParticles(this.particles, dt);
      return;
    }
    this.time += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.shake = Math.max(0, this.shake - dt);

    for (const a of this.asteroids) {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.angle += a.spin * dt;
      if (a.hit > 0) a.hit = Math.max(0, a.hit - dt);
    }
    const before = this.asteroids.length;
    this.asteroids = this.asteroids.filter((a) => !isGone(a, this.world));
    const removedSelected = this.selectedId !== null && !this.asteroids.some((a) => a.id === this.selectedId);
    if (this.asteroids.length !== before && removedSelected) this.selectNearest();

    if (this.ship) {
      updateShip(this.ship, dt, this.world, this.rng);
      if (this.ship.invulnerable <= 0 && this.collides(this.ship)) this.loseShip();
    } else {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) this.respawn();
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = this.config.spawnInterval;
      this.trySpawn();
    }

    if (this.selectedId === null && this.asteroids.length > 0) this.selectNearest();
    updateParticles(this.particles, dt);
  }

  thrust(dir: 1 | -1): void {
    if (this.ship && !this.gameOver) thrust(this.ship, dir);
  }

  select(dir: 1 | -1): void {
    this.setSelected(stepSelection(this.ordered(), this.selectedId, dir));
  }

  selectNearest(): void {
    this.setSelected(this.ordered()[0]?.id ?? null);
  }

  /** Answer for the selected asteroid. Wrong answers only flash the asteroid. */
  submit(ch: string): SubmitResult {
    const target = this.selected;
    if (!target || this.gameOver) return 'none';
    if (ch.toUpperCase() !== target.char) {
      target.hit = WRONG_FLASH_SECONDS;
      this.lastWrong = { char: ch.toUpperCase(), at: this.time };
      // A few sparks off the rim: it was struck, but not destroyed.
      this.particles.push(...burst(this.rng, target.x, target.y, 26, 140 + target.radius * 2));
      this.particles.push(...burst(this.rng, target.x, target.y, 8, 100 + target.radius, 'line'));
      this.shake = Math.max(this.shake, 0.25);
      return 'wrong';
    }
    this.destroy(target);
    return 'correct';
  }

  private destroy(a: Asteroid): void {
    this.asteroids = this.asteroids.filter((x) => x.id !== a.id);
    this.score += ASTEROID_POINTS;
    this.lastAward = { points: ASTEROID_POINTS, x: a.x, y: a.y, at: this.time };
    this.particles.push(...burst(this.rng, a.x, a.y, 34, 150 + a.radius * 2));
    this.particles.push(...burst(this.rng, a.x, a.y, 10, 90, 'line'));
    this.events.destroyed?.(a, ASTEROID_POINTS);
    // The old selection is gone; always announce what replaces it (or nothing).
    this.selectedId = null;
    const next = this.ordered()[0]?.id ?? null;
    if (next === null) this.events.selected?.(null);
    else this.setSelected(next);
  }

  private setSelected(id: number | null): void {
    if (id === this.selectedId) return;
    this.selectedId = id;
    this.events.selected?.(this.selected);
  }

  private collides(s: Ship): boolean {
    return this.asteroids.some(
      (a) => wrappedDistance(s, a, this.world) < a.radius * HIT_FORGIVENESS + SHIP_RADIUS * 0.8,
    );
  }

  private loseShip(): void {
    const s = this.ship!;
    this.particles.push(...burst(this.rng, s.x, s.y, 40, 200));
    this.particles.push(...burst(this.rng, s.x, s.y, 12, 120, 'line'));
    this.ship = null;
    this.lives--;
    this.hitFlash = 0.4;
    this.events.shipLost?.(this.lives);
    if (this.lives <= 0) {
      this.gameOver = true;
      this.events.gameOver?.();
    } else {
      this.respawnTimer = RESPAWN_DELAY;
    }
  }

  private respawn(): void {
    const { width, height } = this.world;
    let best: Vec = { x: width / 2, y: height / 2 };
    let bestClear = -1;
    for (let i = 0; i < 40; i++) {
      const p = { x: range(this.rng, width * 0.1, width * 0.9), y: range(this.rng, height * 0.1, height * 0.9) };
      const clear = this.asteroids.reduce(
        (m, a) => Math.min(m, wrappedDistance(p, a, this.world) - a.radius),
        Infinity,
      );
      if (clear > bestClear) { bestClear = clear; best = p; }
    }
    this.ship = createShip(this.rng, best.x, best.y, INVULNERABLE_SECONDS);
    this.events.respawned?.();
    this.selectNearest();
  }

  private trySpawn(): void {
    if (this.asteroids.length >= this.config.maxAsteroids) return;
    const a = spawnAsteroid(this.rng, {
      id: this.nextId,
      char: this.pool.pick(this.rng),
      config: this.config,
      world: this.world,
      ship: this.ship,
      safeDistance: SAFE_SPAWN_DISTANCE,
    });
    if (!a) {
      this.spawnTimer = 0.25;
      return;
    }
    this.nextId++;
    this.asteroids.push(a);
  }
}
