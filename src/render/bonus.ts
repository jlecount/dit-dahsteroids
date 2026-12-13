import type { Bonus, BonusKind } from '../game/bonus';
import { drawKitten } from './kitten';
import type { Theme } from './theme';

/** Sprite per bonus kind, all drawn at the bonus's position. `char` is only passed in visible mode. */
const SPRITES: Record<BonusKind, (ctx: CanvasRenderingContext2D, t: Theme, b: Bonus, char: string | undefined) => void> = {
  kitten: (ctx, t, b, char) =>
    drawKitten(ctx, t, {
      time: b.age,
      angle: b.age * 1.1,
      scale: 0.8,
      scarf: 0.15 + 0.85 * Math.min(1, b.age / b.duration),
      char,
    }),
};

export function drawBonusSprite(ctx: CanvasRenderingContext2D, t: Theme, b: Bonus, showChar: boolean): void {
  ctx.save();
  ctx.translate(b.x, b.y);
  SPRITES[b.kind](ctx, t, b, showChar ? b.char : undefined);
  ctx.restore();
}
