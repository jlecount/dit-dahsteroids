/**
 * What's New background parade: rare single-character visits drawn on the
 * panel's own canvas. Responsibility: choosing and animating visits (timing,
 * geometry, sprite choice) and drawing them through drawBonusSprite. It holds
 * no game state, scores nothing and plays no sound. The panel's canvas is
 * supplied by the caller; the loop ends when that canvas leaves the document.
 */
import { BONUS_DEFS, type Bonus, type BonusKind } from '../game/bonus';
import type { Rng } from '../rng';
import { range } from '../rng';
import { drawBonusSprite } from './bonus';
import type { Theme } from './theme';

/** Empty screen between visits, in seconds. */
export const VISIT_GAP_SECONDS: readonly [number, number] = [20, 40];
/** Probability that a visit is the kitten chased by the ghost. */
export const CHASE_SHARE = 1 / 6;
/** Seconds for a drifting character to cross the canvas. */
export const DRIFT_CROSS_SECONDS: readonly [number, number] = [12, 18];
/** Height of a drifting character as a fraction of the canvas height. */
export const DRIFT_HEIGHT_FRACTION: readonly [number, number] = [0.1, 0.8];
/** Seconds for the chase to cross the canvas. */
export const CHASE_SECONDS = 6;
/** Horizontal distance, in px, by which the ghost trails the kitten. */
export const CHASE_GAP_PX = 60;
/** Upper bound on one animation step, so a background tab does not skip ahead. */
export const MAX_FRAME_SECONDS = 0.1;

const DRIFT_SPRITES: readonly BonusKind[] = (Object.keys(BONUS_DEFS) as BonusKind[]).filter((kind) => kind !== 'kitten');

export type NewsVisit =
  | { kind: 'chase' }
  | { kind: 'drift'; sprite: BonusKind; dir: 1 | -1; heightFraction: number; crossSeconds: number };

/** Seconds of empty screen before the next visit. */
export function nextVisitGap(rng: Rng): number {
  return range(rng, VISIT_GAP_SECONDS[0], VISIT_GAP_SECONDS[1]);
}

/** Chooses the next visit: the kitten chase with probability CHASE_SHARE, otherwise one drifting character. */
export function planVisit(rng: Rng): NewsVisit {
  if (rng() < CHASE_SHARE) return { kind: 'chase' };
  const sprite = DRIFT_SPRITES[Math.floor(rng() * DRIFT_SPRITES.length)]!;
  const dir = rng() < 0.5 ? 1 : -1;
  const heightFraction = range(rng, DRIFT_HEIGHT_FRACTION[0], DRIFT_HEIGHT_FRACTION[1]);
  const crossSeconds = range(rng, DRIFT_CROSS_SECONDS[0], DRIFT_CROSS_SECONDS[1]);
  return { kind: 'drift', sprite, dir, heightFraction, crossSeconds };
}

/** Seconds a visit takes to cross the canvas. */
function visitSeconds(visit: NewsVisit): number {
  return visit.kind === 'chase' ? CHASE_SECONDS : visit.crossSeconds;
}

function bonusAt(id: number, kind: BonusKind, x: number, y: number, dir: 1 | -1, age: number, duration: number): Bonus {
  return { id, kind, char: '', x, y, dir, age, duration, plays: [], points: 0, played: 0 };
}

/**
 * Sprites of a visit at `elapsed` seconds into it, for a canvas of the given size.
 * The chase starts with the kitten's trailing edge off-screen and ends with the
 * ghost's leading edge off-screen; a drift starts and ends with the sprite's
 * radius off-screen. The ghost is listed first so the kitten draws over it.
 */
export function visitBonuses(visit: NewsVisit, width: number, height: number, elapsed: number): Bonus[] {
  const progress = Math.min(1, elapsed / visitSeconds(visit));
  if (visit.kind === 'chase') {
    const kittenRadius = BONUS_DEFS.kitten.radius;
    const ghostRadius = BONUS_DEFS.ghost.radius;
    const startX = -kittenRadius;
    const endX = width + kittenRadius + CHASE_GAP_PX + ghostRadius;
    const kittenX = startX + (endX - startX) * progress;
    const y = height - kittenRadius;
    return [
      bonusAt(1, 'ghost', kittenX - CHASE_GAP_PX, y, 1, elapsed, CHASE_SECONDS),
      bonusAt(2, 'kitten', kittenX, y, 1, elapsed, CHASE_SECONDS),
    ];
  }
  const radius = BONUS_DEFS[visit.sprite].radius;
  const fromX = visit.dir === 1 ? -radius : width + radius;
  const toX = visit.dir === 1 ? width + radius : -radius;
  const x = fromX + (toX - fromX) * progress;
  return [bonusAt(1, visit.sprite, x, visit.heightFraction * height, visit.dir, elapsed, visit.crossSeconds)];
}

/**
 * Runs until canvas leaves the document. Does nothing under prefers-reduced-motion: reduce.
 * The first visit comes after one nextVisitGap; each visit is planned when the previous one ends.
 */
export function runNewsVisits(canvas: HTMLCanvasElement, theme: Theme, rng: Rng): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('runNewsVisits: canvas 2D context is unavailable');

  let silentSeconds = nextVisitGap(rng);
  let visit: NewsVisit | null = null;
  let elapsed = 0;
  let previousTime: number | null = null;

  const frame = (now: number): void => {
    if (!canvas.isConnected) return;
    const dt = previousTime === null ? 0 : Math.min((now - previousTime) / 1000, MAX_FRAME_SECONDS);
    previousTime = now;

    if (visit === null) {
      silentSeconds -= dt;
      if (silentSeconds <= 0) {
        visit = planVisit(rng);
        elapsed = 0;
      }
    } else {
      elapsed += dt;
      if (elapsed >= visitSeconds(visit)) {
        visit = null;
        silentSeconds = nextVisitGap(rng);
      }
    }

    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (visit !== null) {
      for (const bonus of visitBonuses(visit, canvas.width, canvas.height, elapsed)) {
        drawBonusSprite(ctx, theme, bonus, false);
      }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
