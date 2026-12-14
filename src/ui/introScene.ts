import { makeShape } from '../game/asteroid';
import type { Vec } from '../game/geometry';
import type { Theme } from '../render/theme';
import type { Rng } from '../rng';
import { range } from '../rng';

/** Logical width of the intro's top panel; height follows the panel's aspect. */
export const SCENE_WIDTH = 1280;
const SHIP_SCALE = 1.7;
const SHIP_R = 13 * SHIP_SCALE;
/** Clear space kept between the lowest rock edge and the ship's nose. */
const SAFE_GAP = 70;

export interface Rock {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  angle: number;
  spin: number;
  shape: Vec[];
  color: number;
}

/** Lowest y any rock may reach; the ship sits below it. */
export const dangerLimit = (height: number): number => shipY(height) - SHIP_R - SAFE_GAP;
const shipY = (height: number): number => height - SHIP_R - 22;

/** Vertical room given to each lane of the belt. */
const LANE_PITCH = 66;

/**
 * Frogger-style belt: horizontal lanes stacked above the ship, each lane drifting one way at its
 * own speed, alternating direction lane to lane. `count` is the approximate total number of rocks.
 */
export function makeRocks(rng: Rng, count: number, height: number): Rock[] {
  const limit = dangerLimit(height);
  const lanes = Math.max(2, Math.floor(limit / LANE_PITCH));
  const pitch = limit / lanes;
  const perLane = Math.max(2, Math.ceil(count / lanes));
  const maxR = Math.max(12, Math.min(46, pitch / 2 - 4));
  const rocks: Rock[] = [];
  for (let lane = 0; lane < lanes; lane++) {
    const y = pitch * (lane + 0.5);
    const speed = range(rng, 45, 150) * (lane % 2 === 0 ? 1 : -1);
    const slot = SCENE_WIDTH / perLane;
    for (let i = 0; i < perLane; i++) {
      const r = range(rng, 12, maxR);
      rocks.push({
        x: slot * (i + 0.5) + range(rng, -slot * 0.25, slot * 0.25),
        y,
        vx: speed,
        vy: 0,
        r,
        angle: rng() * Math.PI * 2,
        spin: range(rng, -2.5, 2.5),
        shape: makeShape(rng, r),
        color: Math.floor(rng() * 1000),
      });
    }
  }
  return rocks;
}

/** Advance the belt: every rock slides along its lane and wraps around the screen edges. */
export function stepRocks(rocks: Rock[], dt: number, _height: number): void {
  for (const k of rocks) {
    k.x += k.vx * dt;
    k.angle += k.spin * dt;
    if (k.x < -k.r) k.x += SCENE_WIDTH + 2 * k.r;
    else if (k.x > SCENE_WIDTH + k.r) k.x -= SCENE_WIDTH + 2 * k.r;
  }
}

function drawShip(ctx: CanvasRenderingContext2D, t: Theme, height: number, clock: number): void {
  ctx.save();
  ctx.translate(SCENE_WIDTH / 2, shipY(height));
  ctx.rotate(-Math.PI / 2);
  ctx.scale(SHIP_SCALE, SHIP_SCALE);
  const r = 13;
  // Nervous engine flicker.
  const len = 5 + 5 * Math.abs(Math.sin(clock * 31));
  ctx.beginPath();
  ctx.moveTo(-r * 0.7, -r * 0.35);
  ctx.lineTo(-r * 0.7 - len, 0);
  ctx.lineTo(-r * 0.7, r * 0.35);
  ctx.strokeStyle = t.ship.flame1;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = t.ship.flame2;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(-r * 0.8, r * 0.7);
  ctx.lineTo(-r * 0.45, 0);
  ctx.lineTo(-r * 0.8, -r * 0.7);
  ctx.closePath();
  ctx.shadowColor = t.ship.glow;
  ctx.shadowBlur = 12 * t.glow;
  ctx.strokeStyle = t.ship.stroke;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawRock(ctx: CanvasRenderingContext2D, t: Theme, k: Rock): void {
  const color = t.asteroids[k.color % t.asteroids.length]!;
  const cos = Math.cos(k.angle);
  const sin = Math.sin(k.angle);
  ctx.beginPath();
  k.shape.forEach((p, i) => {
    const x = k.x + p.x * cos - p.y * sin;
    const y = k.y + p.x * sin + p.y * cos;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = color + '22';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 6 * t.glow;
  ctx.lineWidth = 2;
  ctx.stroke();
}

/** Runs the swarm-and-ship animation on `canvas` until the returned stop function is called. */
export function startIntroScene(canvas: HTMLCanvasElement, theme: Theme, rng: Rng = Math.random): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  let height = 360;
  let rocks: Rock[] = [];
  const fit = (): void => {
    const w = canvas.clientWidth || SCENE_WIDTH;
    const h = canvas.clientHeight || 360;
    height = Math.max(200, Math.round((SCENE_WIDTH * h) / w));
    canvas.width = SCENE_WIDTH;
    canvas.height = height;
    rocks = makeRocks(rng, 30, height);
  };
  fit();
  window.addEventListener('resize', fit);

  let raf = 0;
  let last = performance.now();
  let clock = 0;
  const frame = (now: number): void => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;
    stepRocks(rocks, dt, height);
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, SCENE_WIDTH, height);
    ctx.lineJoin = 'round';
    for (const k of rocks) drawRock(ctx, theme, k);
    ctx.shadowBlur = 0;
    drawShip(ctx, theme, height, clock);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', fit);
  };
}
