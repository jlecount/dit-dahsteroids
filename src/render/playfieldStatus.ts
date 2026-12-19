// Accuracy readout and next-letter bar drawn in the top corners of the playfield.
// playfieldStatus turns engine values into what is shown; drawPlayfieldStatus paints it.

import type { LevelProgress } from '../game/level-rule';
import type { Theme } from './theme';

export interface PlayfieldStatus {
  accuracy: string;
  /** Null when the pool has no next level or the game is over. */
  nextLetter: { fill: number; close: boolean } | null;
}

/** Accuracy as a whole percent, or an em dash before the first answer. */
export function formatAccuracy(accuracy: number | null): string {
  if (accuracy === null) return '—';
  return `${Math.round(accuracy * 100)}%`;
}

/** What the corners show. The bar is close when the level rule reports a close event or the bar is full. */
export function playfieldStatus(accuracy: number | null, progress: LevelProgress | null): PlayfieldStatus {
  return {
    accuracy: formatAccuracy(accuracy),
    nextLetter: progress === null ? null : { fill: progress.fill, close: progress.close !== null || progress.fill === 1 },
  };
}

const FONT = 'ui-monospace, Menlo, Consolas, monospace';
const MARGIN = 18;
const PLATE_PADDING = 10;
const LABEL_PX = 12;
const BAR_WIDTH = 220;
const BAR_HEIGHT = 14;
/** Pulse period of a close bar, in seconds. */
const PULSE_SECONDS = 2;

function plate(ctx: CanvasRenderingContext2D, t: Theme, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = t.panel;
  ctx.strokeStyle = t.edge;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.stroke();
}

/** Paints the status in world coordinates, unaffected by screen shake. `clock` drives the close pulse. */
export function drawPlayfieldStatus(ctx: CanvasRenderingContext2D, t: Theme, status: PlayfieldStatus, W: number, clock: number): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.textBaseline = 'top';

  // Top left: accuracy.
  const valuePx = 30;
  ctx.font = `bold ${valuePx}px ${FONT}`;
  const valueWidth = ctx.measureText(status.accuracy).width;
  ctx.font = `bold ${LABEL_PX}px ${FONT}`;
  const accuracyWidth = Math.max(valueWidth, ctx.measureText('ACCURACY').width) + PLATE_PADDING * 2;
  plate(ctx, t, MARGIN, MARGIN, accuracyWidth, LABEL_PX + valuePx + PLATE_PADDING * 2 + 4);
  ctx.textAlign = 'left';
  ctx.fillStyle = t.dim;
  ctx.fillText('ACCURACY', MARGIN + PLATE_PADDING, MARGIN + PLATE_PADDING);
  ctx.font = `bold ${valuePx}px ${FONT}`;
  ctx.fillStyle = t.gold;
  ctx.shadowColor = t.gold;
  ctx.shadowBlur = 8 * Math.max(0.5, t.glow);
  ctx.fillText(status.accuracy, MARGIN + PLATE_PADDING, MARGIN + PLATE_PADDING + LABEL_PX + 4);
  ctx.shadowBlur = 0;

  // Top right: next-letter bar.
  const bar = status.nextLetter;
  if (bar !== null) {
    const plateWidth = BAR_WIDTH + PLATE_PADDING * 2;
    const plateX = W - MARGIN - plateWidth;
    const barX = plateX + PLATE_PADDING;
    const barY = MARGIN + PLATE_PADDING + LABEL_PX + 6;
    plate(ctx, t, plateX, MARGIN, plateWidth, barY + BAR_HEIGHT + PLATE_PADDING - MARGIN);
    ctx.font = `bold ${LABEL_PX}px ${FONT}`;
    ctx.fillStyle = t.dim;
    ctx.fillText('NEXT LETTER', barX, MARGIN + PLATE_PADDING);
    ctx.textAlign = 'right';
    ctx.fillStyle = bar.close ? t.gold : t.mode;
    ctx.fillText(`${Math.floor(bar.fill * 100)}%`, barX + BAR_WIDTH, MARGIN + PLATE_PADDING);

    const colour = bar.close ? t.gold : t.mode;
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = colour;
    ctx.fillRect(barX, barY, BAR_WIDTH, BAR_HEIGHT);
    ctx.globalAlpha = bar.close ? 0.7 + 0.3 * Math.cos((clock * 2 * Math.PI) / PULSE_SECONDS) : 1;
    if (bar.close) {
      ctx.shadowColor = t.gold;
      ctx.shadowBlur = 12 * Math.max(0.5, t.glow);
    }
    ctx.fillRect(barX, barY, BAR_WIDTH * bar.fill, BAR_HEIGHT);
  }
  ctx.restore();
}
