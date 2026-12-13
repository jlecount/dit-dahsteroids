import type { Bonus, BonusKind } from '../game/bonus';
import { drawKitten } from './kitten';
import type { SpriteFn } from './sprites';
import { RETRO_FNS, type RetroName } from './retro';
import { SMOOTH_FNS } from './smooth';
import { SPRITE_FNS } from './sprites';
import type { Theme } from './theme';

/** The disco ball spins all the way round; the others rock gently so their faces stay readable. */
function drawSimple(ctx: CanvasRenderingContext2D, t: Theme, b: Bonus, char: string | undefined, fn: SpriteFn, scale: number, spin: number): void {
  const angle = spin >= 1 ? b.age * spin : Math.sin(b.age * 1.4 + b.id) * 0.3 * spin;
  fn(ctx, t, { time: b.age, angle, scale, char });
}

/** Sprite per bonus kind, all drawn at the bonus's position. `char` is only passed in learning mode. */
/**
 * Look of the nine pick-ups, for A/B testing: /?sprites=pixel (default), /?sprites=smooth,
 * or /?sprites=mix to alternate visit by visit.
 */
const STYLE = typeof location === 'undefined' ? 'pixel' : (new URLSearchParams(location.search).get('sprites') ?? 'pixel');
type RetroKind = Exclude<BonusKind, 'kitten' | 'crow' | 'cow' | 'toaster' | 'disco' | 'duck'>;
const pickFns = (b: Bonus): Record<string, SpriteFn> =>
  STYLE === 'smooth' || (STYLE === 'mix' && b.id % 2 === 1) ? SMOOTH_FNS : RETRO_FNS;
const retroSprite = (name: RetroName) => (ctx: CanvasRenderingContext2D, t: Theme, b: Bonus, char: string | undefined): void =>
  pickFns(b)[name]!(ctx, t, { time: b.age, angle: 0, char });
const RETRO_SPRITES = Object.fromEntries(Object.keys(RETRO_FNS).map((n) => [n, retroSprite(n as RetroName)])) as Record<RetroKind, ReturnType<typeof retroSprite>>;

const SPRITES: Record<BonusKind, (ctx: CanvasRenderingContext2D, t: Theme, b: Bonus, char: string | undefined) => void> = {
  kitten: (ctx, t, b, char) =>
    drawKitten(ctx, t, {
      time: b.age,
      angle: b.age * 1.1,
      scale: 0.8,
      scarf: 0.15 + 0.85 * Math.min(1, b.age / b.duration),
      char,
    }),
  crow: (ctx, t, b, char) => drawSimple(ctx, t, b, char, SPRITE_FNS.crow, 0.8, 0.9),
  cow: (ctx, t, b, char) => drawSimple(ctx, t, b, char, SPRITE_FNS.cow, 0.85, 0.5),
  toaster: (ctx, t, b, char) => drawSimple(ctx, t, b, char, SPRITE_FNS.toaster, 0.85, 0.7),
  disco: (ctx, t, b, char) => drawSimple(ctx, t, b, char, SPRITE_FNS.disco, 0.85, 1.0),
  duck: (ctx, t, b, char) => drawSimple(ctx, t, b, char, SPRITE_FNS.duck, 0.85, 0.8),
  ...RETRO_SPRITES,
};

export function drawBonusSprite(ctx: CanvasRenderingContext2D, t: Theme, b: Bonus, showChar: boolean): void {
  ctx.save();
  ctx.translate(b.x, b.y);
  SPRITES[b.kind](ctx, t, b, showChar ? b.char : undefined);
  ctx.restore();
}
