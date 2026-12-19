import { arcadeValuesOf, showsCharacters, type Config, type GameMode } from '../config';
import type { ArcadeValues } from '../../shared/scoring/scoring.js';
import {
  CURRENT_SCORING_VERSION,
  awardPoints,
  getScoringVersion,
  streakMultiplier as versionStreakMultiplier,
} from '../../shared/scoring/scoring.js';
import type { Clock } from '../cw/transmitter';
import type { Rng } from '../rng';
import { range } from '../rng';
import { render as renderMorse } from '../cw/encoder';
import { CharacterPool } from '../training/character-pool';
import { AnswerTally, type LevelClose, type LevelProgress, type LevelRule } from './level-rule';
import type { Bonus } from './bonus';
import type { BonusKind } from './bonus';
import { BONUS_DEFS, BONUS_INTERVAL, nextBonusDelay, pickBonusKind, spawnBonus, updateBonus } from './bonus';
import type { AnswerFacts, AnswerTarget } from './answer-facts';
import { AnswerFactsTracker } from './answer-facts';
import type { Asteroid } from './asteroid';
import { isGone, spawnAsteroid } from './asteroid';
import type { Vec, World } from './geometry';
import { wrappedDistance, wrappedOffset } from './geometry';
import type { AttackStyle, Particle, Pulse, Ring } from './particles';
import { ATTACK_SECONDS, burst, chunks, updateParticles, updatePulses, updateRings } from './particles';
import type { Ship } from './ship';
import { SHIP_RADIUS, INVULNERABLE_SECONDS, createShip, thrust, updateShip } from './ship';
import { orderByThreat, stepSelection } from './targeting';

export const START_LIVES = 3;
export const SAFE_SPAWN_DISTANCE = 220;
export const RESPAWN_DELAY = 1.5;
/** Base points for one asteroid, before multipliers. */
export const ASTEROID_BASE_POINTS = 100;
/** Game time from the start of play, or from beginLevel(), to the first asteroid spawn attempt. */
export const FIRST_SPAWN_DELAY = 0.4;

/** Streak multiplier under the current scoring version (the HUD shows it). */
export function streakMultiplier(streak: number): number {
  return versionStreakMultiplier(getScoringVersion(CURRENT_SCORING_VERSION), streak);
}
const HIT_FORGIVENESS = 0.85;
/** Duration of the non-destructive impact flash on a wrong answer. */
export const WRONG_FLASH_SECONDS = 0.6;

export type SubmitResult = 'correct' | 'wrong' | 'none';

/** Why the streak went back to 0, with the facts of a wrong answer. */
export type StreakReset =
  | { reason: 'wrong'; asteroidId: number; typed: string }
  | { reason: 'ship_lost' }
  | { reason: 'hinted'; asteroidId: number };

/** One score- or streak-changing event, in game order. Sub-project 2 sends these to the server for replay. */
export type ScoreEvent =
  | { type: 'kill'; t: number; asteroidId: number; char: string; base: number; streak: number; points: number; hinted: boolean; arcade: ArcadeValues; answer: AnswerFacts }
  | { type: 'bonus'; t: number; bonusId: number; kind: BonusKind; char: string; base: number; streak: number; points: number; arcade: ArcadeValues; answer: AnswerFacts }
  | ({ type: 'streak_reset'; t: number } & StreakReset);

/** Weight of the newest character in the draw, until it has NEW_CHARACTER_ANSWERS answers in its level. */
export const NEW_CHARACTER_WEIGHT = 2;
export const NEW_CHARACTER_ANSWERS = 10;

/** The settings one level was played under. `startArcade` is the game's start values. */
export type LevelSettings = Pick<Config, 'mode' | 'pool' | 'wpm' | 'sendWpm' | 'difficulty' | 'progressive' | 'playback'> & { startArcade: ArcadeValues };

/** One level of a finished game. */
export interface LevelRecord {
  settings: LevelSettings;
  /** Game time the level started, in seconds, rounded to milliseconds. */
  startSeconds: number;
  /** Game time the level ended, in seconds, rounded to milliseconds. The last level ends at the game's end. */
  endSeconds: number;
  /** Points scored during this level. */
  score: number;
  /** Score and streak events made during this level, in game order. */
  events: ScoreEvent[];
}

/** Everything needed to rescore one finished game under any scoring version. The client sends it to `POST /api/games` as chunks (see gameChunker.ts). */
export interface GameRecord {
  scoringVersion: string;
  /** Active play time in seconds, rounded to milliseconds. */
  durationSeconds: number;
  finalScore: number;
  /** The game's levels in order; the first is the level the game started on. */
  levels: LevelRecord[];
}

/** A level entered mid-game: its 1-based number, the character it added, and the pool it plays. */
export interface LevelChange {
  level: number;
  newChar: string;
  pool: readonly string[];
}

/** A level that became close to its goal: the close hint, the mode it was fired in, and the game time it fired at. */
export interface AlmostThere {
  close: LevelClose;
  mode: GameMode;
  at: number;
}

export interface EngineOptions {
  /** Decides after each correct answer whether to enter the next level. Without it, the game stays on level 1. */
  levelRule?: LevelRule;
}

/** Where a level began, kept until the game record is taken. */
interface LevelStart {
  settings: LevelSettings;
  startSeconds: number;
  startScore: number;
  /** Index in `scoreEvents` of this level's first event. */
  firstEventIndex: number;
}

export interface EngineEvents {
  /** Selection changed (id null = nothing selected). */
  selected?(a: Asteroid | null): void;
  destroyed?(a: Asteroid, points: number): void;
  /** A wrong answer struck the selected asteroid. */
  wrong?(a: Asteroid): void;
  /** The ship fired a pulse at the selected asteroid. */
  fired?(): void;
  shipLost?(livesLeft: number): void;
  respawned?(): void;
  /** The bonus's letter should sound now. */
  bonusPlay?(b: Bonus): void;
  bonusCollected?(b: Bonus, points: number): void;
  /** The bonus crossed off-screen uncollected. */
  bonusGone?(b: Bonus): void;
  gameOver?(): void;
  /** A level rule added a character; the game is now on the new level. */
  levelUp?(change: LevelChange): void;
}

export class Engine {
  readonly world: World;
  config: Config;
  asteroids: Asteroid[] = [];
  particles: Particle[] = [];
  rings: Ring[] = [];
  pulses: Pulse[] = [];
  /** Dev-only: look of the answer pulse. */
  attackStyle: AttackStyle = 'lightning';
  /** The current bonus object, if any (at most one at a time). */
  bonus: Bonus | null = null;
  /** The level change whose intro is running; null once beginLevel() ends it. */
  levelIntro: LevelChange | null = null;
  /** The close event of the current level, once it has fired; null until then and after a level change or game over. */
  almostThere: AlmostThere | null = null;
  private pulseSeq = 0;
  ship: Ship | null;
  lives = START_LIVES;
  score = 0;
  /** Scoring version this game is scored under (the server scores the game from it). */
  readonly scoringVersionId = CURRENT_SCORING_VERSION;
  private readonly scoring = getScoringVersion(CURRENT_SCORING_VERSION);
  /** Correct answers in a row; reset by a wrong answer or a lost ship. */
  streak = 0;
  /** Every score- or streak-changing event so far, in game order. */
  scoreEvents: ScoreEvent[] = [];
  /** Hinted asteroids destroyed this game. */
  hintCount = 0;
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
  /** Peak shake amplitude (px) and its full duration, for the current shake. */
  shakeAmp = 5;
  shakeDur = 0.25;
  /** Ship-hit flash timer for the renderer. */
  hitFlash = 0;

  private pool: CharacterPool;
  private nextId = 1;
  private spawnTimer = FIRST_SPAWN_DELAY;
  /** Arcade values at the start of play; Progressive scales from these. */
  private startArcade: ArcadeValues;
  private respawnTimer = 0;
  private bonusRange: readonly [number, number] = BONUS_INTERVAL;
  /** Dev: always spawn this kind instead of a weighted pick. */
  private forcedBonusKind: BonusKind | null = null;
  private bonusTimer: number;
  /** Raw answer facts per asteroid and bonus, on the audio clock. */
  private readonly answers: AnswerFactsTracker;
  /** One entry per level played, in order; the last entry is the current level. */
  private readonly levelStarts: LevelStart[];
  private readonly levelRule: LevelRule | undefined;
  /** Answers to the current level's asteroids. */
  private tally = new AnswerTally();
  /** Ids of asteroids whose first answer was wrong. Ids are unique per game, so the set is not cleared at level changes. */
  private readonly wrongAsteroidIds = new Set<number>();
  /** The character drawn at NEW_CHARACTER_WEIGHT until it has NEW_CHARACTER_ANSWERS answers; null otherwise. */
  private weightedNewChar: string | null = null;
  /** Whether the current level's close event has fired. Reset by enterLevel. */
  private closeFired = false;
  /** Counted asteroids this game (the tally's rules: not hinted, first answer only). */
  private firstTryCounted = 0;
  /** Of the counted asteroids, those answered right on the first try. */
  private firstTryCorrect = 0;

  constructor(
    config: Config,
    world: World,
    private readonly rng: Rng,
    clock: Clock,
    private readonly events: EngineEvents = {},
    options: EngineOptions = {},
  ) {
    this.answers = new AnswerFactsTracker(clock);
    this.config = config;
    this.startArcade = arcadeValuesOf(config);
    this.levelRule = options.levelRule;
    this.levelStarts = [this.startLevel()];
    this.world = world;
    this.pool = new CharacterPool(config.pool);
    this.ship = createShip(rng, world.width / 2, world.height / 2);
    this.bonusTimer = nextBonusDelay(rng, this.bonusRange);
  }

  /** Change how often bonuses appear (dev/testing); restarts the countdown. */
  setBonusKind(kind: BonusKind | null): void {
    this.forcedBonusKind = kind;
  }

  setBonusInterval(min: number, max: number): void {
    this.bonusRange = [min, max];
    this.bonusTimer = nextBonusDelay(this.rng, this.bonusRange);
  }

  /** Replaces the settings. With a level rule set, the pool cannot change within a level. */
  setConfig(config: Config): void {
    if (this.levelRule && !this.pool.sameMembers(config.pool)) {
      throw new Error(`Pool changed mid-level: [${this.config.pool.join(', ')}] -> [${config.pool.join(', ')}]`);
    }
    this.config = config;
    this.startArcade = arcadeValuesOf(config);
    if (!this.pool.sameMembers(config.pool)) {
      this.pool = new CharacterPool(config.pool);
      this.weightedNewChar = null;
    }
  }

  /** The 1-based number of the level being played. */
  get level(): number {
    return this.levelStarts.length;
  }

  /** Arcade values in effect right now: the configured ones, or the Progressive curve at this.time. */
  effectiveArcade(): ArcadeValues {
    return this.config.progressive ? this.scoring.progression(this.startArcade, this.time) : arcadeValuesOf(this.config);
  }

  /** A presentation of this object's Morse started sounding at `at` (audio clock). */
  noteHeard(target: AnswerTarget, at: number): void {
    this.answers.heard(target, at);
  }

  /** The player replayed the selected asteroid's Morse. */
  noteReplay(): void {
    if (this.selectedId !== null) this.answers.replayed({ kind: 'asteroid', id: this.selectedId });
  }

  /** A snapshot of this game for rescoring. Later play does not change a record already taken. */
  gameRecord(): GameRecord {
    const levels = this.levelStarts.map((start, i): LevelRecord => {
      const next = this.levelStarts[i + 1];
      return {
        settings: start.settings,
        startSeconds: start.startSeconds,
        endSeconds: next ? next.startSeconds : this.eventTime(),
        score: (next ? next.startScore : this.score) - start.startScore,
        events: this.scoreEvents.slice(start.firstEventIndex, next?.firstEventIndex),
      };
    });
    return structuredClone({
      scoringVersion: this.scoringVersionId,
      durationSeconds: this.eventTime(),
      finalScore: this.score,
      levels,
    });
  }

  /** Where a level starts now, with the settings it is played under. */
  private startLevel(): LevelStart {
    const c = this.config;
    return {
      settings: {
        mode: c.mode, pool: [...c.pool], wpm: c.wpm, sendWpm: c.sendWpm, difficulty: c.difficulty, progressive: c.progressive,
        playback: c.playback, startArcade: { ...this.startArcade },
      },
      startSeconds: this.eventTime(),
      startScore: this.score,
      firstEventIndex: this.scoreEvents.length,
    };
  }

  /** Game time spent in the current level so far, in seconds. */
  private levelSeconds(): number {
    const current = this.levelStarts[this.levelStarts.length - 1]!;
    return this.eventTime() - current.startSeconds;
  }

  /** Progress toward the next level, from the level rule; null without a level rule or after game over. */
  levelProgress(): LevelProgress | null {
    if (!this.levelRule || this.gameOver) return null;
    return this.levelRule.progress(this.config.pool, this.tally, this.levelSeconds());
  }

  /** Records the close event the first time the current level reports a close hint. */
  private checkAlmostThere(): void {
    if (this.closeFired || this.gameOver || this.levelIntro !== null) return;
    const close = this.levelProgress()?.close;
    if (!close) return;
    this.closeFired = true;
    this.almostThere = { close, mode: this.config.mode, at: this.time };
  }

  /** Asks the level rule about the next level, after a correct answer. */
  private offerLevelChange(): void {
    if (!this.levelRule) return;
    const next = this.levelRule.nextPool(this.config.pool, this.tally, this.levelSeconds());
    if (next !== null) this.enterLevel(next);
  }

  /** Starts the next level with `nextPool`, which must be the current pool plus exactly one character. */
  private enterLevel(nextPool: string[]): void {
    const current = this.config.pool;
    const added = nextPool.filter((c) => !current.includes(c));
    const removed = current.filter((c) => !nextPool.includes(c));
    if (nextPool.length !== current.length + 1 || added.length !== 1 || removed.length !== 0) {
      throw new Error(`A level must add exactly one character: [${current.join(', ')}] -> [${nextPool.join(', ')}]`);
    }
    const newChar = added[0]!;
    this.config = { ...this.config, pool: [...nextPool] };
    this.tally = new AnswerTally();
    this.closeFired = false;
    this.almostThere = null;
    this.weightedNewChar = newChar;
    this.pool = new CharacterPool(nextPool, { [newChar]: NEW_CHARACTER_WEIGHT });
    this.levelStarts.push(this.startLevel());
    const change: LevelChange = { level: this.level, newChar, pool: [...nextPool] };
    this.startIntro(change);
    this.events.levelUp?.(change);
  }

  /** Clears the field, bonus and selection, and holds the game until beginLevel(). Ship, particles, rings and pulses stay. */
  private startIntro(change: LevelChange): void {
    for (const a of this.asteroids) this.answers.forget({ kind: 'asteroid', id: a.id });
    this.asteroids = [];
    if (this.bonus) {
      const b = this.bonus;
      this.answers.forget({ kind: 'bonus', id: b.id });
      this.bonus = null;
      this.events.bonusGone?.(b);
    }
    this.selectedId = null;
    this.events.selected?.(null);
    this.lastAward = null;
    this.lastWrong = null;
    this.levelIntro = change;
  }

  /** Ends the level intro: play resumes with the opening spawn delay and a fresh bonus countdown. */
  beginLevel(): void {
    if (this.levelIntro === null) throw new Error('No level intro to end');
    this.levelIntro = null;
    this.spawnTimer = FIRST_SPAWN_DELAY;
    this.bonusTimer = nextBonusDelay(this.rng, this.bonusRange);
  }

  /**
   * Counts an asteroid's answer in the level tally. Only the first answer to each asteroid
   * counts: a wrong first answer is recorded as wrong, a correct one only if no wrong answer came before.
   */
  private tallyAnswer(a: Asteroid, correct: boolean): void {
    if (a.hinted) return;
    if (this.wrongAsteroidIds.has(a.id)) return;
    if (!correct) this.wrongAsteroidIds.add(a.id);
    this.firstTryCounted++;
    if (correct) this.firstTryCorrect++;
    this.tally.record(a.char, correct);
    if (this.weightedNewChar !== null && this.tally.answers(this.weightedNewChar) >= NEW_CHARACTER_ANSWERS) {
      this.weightedNewChar = null;
      this.pool = new CharacterPool(this.config.pool);
    }
  }

  get selected(): Asteroid | null {
    return this.asteroids.find((a) => a.id === this.selectedId) ?? null;
  }

  /** Share of counted asteroids answered right on the first try, over the whole game; null before the first counted answer. */
  get firstTryAccuracy(): number | null {
    return this.firstTryCounted === 0 ? null : this.firstTryCorrect / this.firstTryCounted;
  }

  /** Asteroids nearest-first by time to impact. */
  ordered(): Asteroid[] {
    const ref = this.ship ?? { x: this.world.width / 2, y: this.world.height / 2, vx: 0, vy: 0 };
    return orderByThreat(ref, this.asteroids, SHIP_RADIUS, this.world);
  }

  update(dt: number): void {
    if (this.gameOver || this.levelIntro !== null) {
      updateParticles(this.particles, dt);
      updateRings(this.rings, dt);
      updatePulses(this.pulses, dt);
      this.shake = Math.max(0, this.shake - dt);
      // The intro decays the ship-hit flash at the running rate; game over leaves it as it was.
      if (this.levelIntro !== null) this.hitFlash = Math.max(0, this.hitFlash - dt);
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
      this.spawnTimer = this.effectiveArcade().spawnInterval;
      this.trySpawn();
    }

    this.updateBonusObject(dt);

    if (this.selectedId === null && this.asteroids.length > 0) this.selectNearest();
    updateParticles(this.particles, dt);
    updateRings(this.rings, dt);
    updatePulses(this.pulses, dt);
    this.checkAlmostThere();
  }

  private updateBonusObject(dt: number): void {
    this.bonusTimer -= dt;
    const b = this.bonus;
    if (b) {
      const r = updateBonus(b, dt, this.world);
      if (r.fire) this.events.bonusPlay?.(b);
      if (r.gone) {
        this.bonus = null;
        this.events.bonusGone?.(b);
      }
    } else if (this.bonusTimer <= 0) {
      this.bonusTimer = nextBonusDelay(this.rng, this.bonusRange);
      const char = this.pool.pick(this.rng);
      const playDur = renderMorse(char, { wpm: this.config.wpm, extraCharUnits: this.config.extraCharUnits }).duration;
      this.bonus = spawnBonus(this.rng, { id: this.nextId++, kind: this.forcedBonusKind ?? pickBonusKind(this.rng), char, world: this.world, playDur });
      this.answers.selected({ kind: 'bonus', id: this.bonus.id }); // a bonus can be answered without selecting it
    }
  }

  /**
   * Try to claim the bonus with a typed key. Only counts once the player could
   * know the letter (it has sounded, or the game shows letters), and never
   * steals the key from the selected asteroid when both share the letter.
   * Returns true if the key was consumed.
   */
  claimBonus(ch: string): boolean {
    const b = this.bonus;
    if (!b || this.gameOver || this.levelIntro !== null) return false;
    const c = ch.toUpperCase();
    if (c !== b.char) return false;
    if (this.config.mode === 'receive' && b.played === 0) return false;
    if (this.selected?.char === c) return false;
    const def = BONUS_DEFS[b.kind];
    const streak = Math.max(1, this.streak);
    const points = this.award(b.points, streak); // a bonus does not change the streak
    this.scoreEvents.push({
      type: 'bonus', t: this.eventTime(), bonusId: b.id, kind: b.kind, char: b.char,
      base: b.points, streak, points, arcade: this.effectiveArcade(),
      answer: this.answers.answer({ kind: 'bonus', id: b.id }, this.config.mode),
    });
    this.score += points;
    this.lastAward = { points, x: b.x, y: b.y, at: this.time };
    if (this.ship) {
      const o = wrappedOffset(this.ship, b, this.world);
      const life = ATTACK_SECONDS[this.attackStyle];
      this.pulses.push({ x: this.ship.x, y: this.ship.y, dx: o.x, dy: o.y, life, maxLife: life, style: this.attackStyle, seed: ++this.pulseSeq * 7919 });
      this.events.fired?.();
    }
    this.explode(b.x, b.y, def.radius, 1);
    this.addShake(0.4, 9);
    this.bonus = null;
    this.events.bonusCollected?.(b, points);
    return true;
  }

  /** Start (or strengthen) a screen shake; a weaker one never cuts a stronger one short. */
  private addShake(dur: number, amp: number): void {
    if (this.shake > 0 && this.shakeAmp * (this.shake / this.shakeDur) >= amp) return;
    this.shake = dur;
    this.shakeDur = dur;
    this.shakeAmp = amp;
  }

  /** Big layered blast: flash, double shockwave, sparks, streaks and tumbling chunks. */
  private explode(x: number, y: number, radius: number, scale: number): void {
    const r = radius * scale;
    this.rings.push(
      { x, y, r0: r * 0.2, r1: r * 1.2, life: 0.18, maxLife: 0.18, kind: 'flash', strong: true },
      { x, y, r0: r * 0.4, r1: r * 3.2, life: 0.55, maxLife: 0.55, kind: 'ring', strong: true },
      { x, y, r0: r * 0.2, r1: r * 2.0, life: 0.38, maxLife: 0.38, kind: 'ring', strong: false },
    );
    this.particles.push(...burst(this.rng, x, y, Math.round(70 * scale), 180 + r * 3));
    this.particles.push(...burst(this.rng, x, y, Math.round(22 * scale), 140 + r * 2, 'line'));
    this.particles.push(...chunks(this.rng, x, y, Math.round(9 * scale), 120 + r * 1.5, Math.max(5, r * 0.28)));
  }

  thrust(dir: 1 | -1): void {
    if (this.ship && !this.gameOver && this.levelIntro === null) thrust(this.ship, dir);
  }

  select(dir: 1 | -1): void {
    if (this.levelIntro !== null) return;
    this.setSelected(stepSelection(this.ordered(), this.selectedId, dir));
  }

  selectNearest(): void {
    this.setSelected(this.ordered()[0]?.id ?? null);
  }

  /**
   * Marks the selected asteroid hinted: its kill will score 0 and reset the streak.
   * Returns false, changing nothing, when hints are off, the mode already shows letters, the game is
   * over or in a level intro, nothing is selected, or the asteroid is already hinted.
   */
  hint(): boolean {
    const target = this.selected;
    if (!this.config.hints || showsCharacters(this.config.mode) || this.gameOver || this.levelIntro !== null || !target || target.hinted) return false;
    target.hinted = true;
    return true;
  }

  /** Answer for the selected asteroid. Wrong answers only flash the asteroid. */
  submit(ch: string): SubmitResult {
    const target = this.selected;
    if (!target || this.gameOver || this.levelIntro !== null) return 'none';
    if (this.ship) {
      const o = wrappedOffset(this.ship, target, this.world);
      this.pulses.push({ x: this.ship.x, y: this.ship.y, dx: o.x, dy: o.y, life: ATTACK_SECONDS[this.attackStyle], maxLife: ATTACK_SECONDS[this.attackStyle], style: this.attackStyle, seed: ++this.pulseSeq * 7919 });
      this.events.fired?.();
    }
    if (ch.toUpperCase() !== target.char) {
      target.hit = WRONG_FLASH_SECONDS;
      this.tallyAnswer(target, false);
      this.answers.wrong({ kind: 'asteroid', id: target.id }, ch);
      this.recordStreakReset({ reason: 'wrong', asteroidId: target.id, typed: ch.toUpperCase() });
      this.lastWrong = { char: ch.toUpperCase(), at: this.time };
      // A few sparks off the rim: it was struck, but not destroyed.
      this.particles.push(...burst(this.rng, target.x, target.y, 26, 140 + target.radius * 2));
      this.particles.push(...burst(this.rng, target.x, target.y, 8, 100 + target.radius, 'line'));
      this.addShake(0.25, 5);
      this.events.wrong?.(target);
      return 'wrong';
    }
    this.tallyAnswer(target, true);
    this.destroy(target);
    if (!target.hinted) this.offerLevelChange();
    this.checkAlmostThere();
    return 'correct';
  }

  /** Points for one award under the current settings. The only caller of awardPoints. */
  private award(base: number, streak: number): number {
    const c = this.config;
    return awardPoints(this.scoring, {
      base,
      streak,
      charCount: c.pool.length,
      wpm: c.mode === 'send' ? c.sendWpm : c.wpm,
      arcade: this.effectiveArcade(),
    });
  }

  private destroy(a: Asteroid): void {
    this.asteroids = this.asteroids.filter((x) => x.id !== a.id);
    const streak = this.streak + 1; // the streak the kill would have had
    const points = a.hinted ? 0 : this.award(ASTEROID_BASE_POINTS, streak);
    this.scoreEvents.push({
      type: 'kill', t: this.eventTime(), asteroidId: a.id, char: a.char,
      base: ASTEROID_BASE_POINTS, streak, points, hinted: a.hinted, arcade: this.effectiveArcade(),
      answer: this.answers.answer({ kind: 'asteroid', id: a.id }, this.config.mode),
    });
    if (a.hinted) {
      this.scoreEvents.push({ type: 'streak_reset', t: this.eventTime(), reason: 'hinted', asteroidId: a.id });
      this.streak = 0;
      this.hintCount++;
    } else {
      this.streak = streak;
    }
    this.score += points;
    this.lastAward = { points, x: a.x, y: a.y, at: this.time };
    this.explode(a.x, a.y, a.radius, 1);
    this.addShake(0.4, 9);
    this.events.destroyed?.(a, points);
    // The old selection is gone; always announce what replaces it (or nothing).
    this.selectedId = null;
    const next = this.ordered()[0]?.id ?? null;
    if (next === null) this.events.selected?.(null);
    else this.setSelected(next);
  }

  private setSelected(id: number | null): void {
    if (id === this.selectedId) return;
    this.selectedId = id;
    if (id !== null) this.answers.selected({ kind: 'asteroid', id });
    this.events.selected?.(this.selected);
  }

  private collides(s: Ship): boolean {
    return this.asteroids.some(
      (a) => wrappedDistance(s, a, this.world) < a.radius * HIT_FORGIVENESS + SHIP_RADIUS * 0.8,
    );
  }

  /** Game time rounded to milliseconds, as stored on score events. */
  private eventTime(): number {
    return Math.round(this.time * 1000) / 1000;
  }

  /** Zero the streak, logging the reset only when there was a streak to lose. */
  private recordStreakReset(reset: StreakReset): void {
    if (this.streak > 0) this.scoreEvents.push({ type: 'streak_reset', t: this.eventTime(), ...reset });
    this.streak = 0;
  }

  private loseShip(): void {
    const s = this.ship!;
    this.explode(s.x, s.y, SHIP_RADIUS * 2, 1.5);
    this.addShake(0.7, 15);
    this.ship = null;
    this.recordStreakReset({ reason: 'ship_lost' });
    this.lives--;
    this.hitFlash = 0.4;
    this.events.shipLost?.(this.lives);
    if (this.lives <= 0) {
      this.gameOver = true;
      this.almostThere = null;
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
    const arcade = this.effectiveArcade();
    if (this.asteroids.length >= arcade.maxAsteroids) return;
    const a = spawnAsteroid(this.rng, {
      id: this.nextId,
      char: this.pool.pick(this.rng),
      config: { ...this.config, ...arcade },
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
