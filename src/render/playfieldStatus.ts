// The three plates along the top of the playfield: ACCURACY, TIME TO RESPOND and NEXT LETTER.
// playfieldStatus turns engine and training-log values into what is shown; drawPlayfieldStatus paints it.

import type { LevelProgress } from '../game/level-rule';
import type { Theme } from './theme';

/** Speed band of a response time: green under 1 s, yellow 1–2 s, red above 2 s. */
export type ResponseTimeBand = 'green' | 'yellow' | 'red';

export interface PlayfieldStatus {
  accuracy: string;
  /** Null when the pool has no next level or the game is over. */
  nextLetter: { fill: number; close: boolean } | null;
  /** Band and needle are null before the first correct answer that followed a finished tone. */
  responseTime: { text: string; band: ResponseTimeBand | null; needle: number | null };
}

/** Correct answers the TIME TO RESPOND median covers. */
export const RESPONSE_TIME_WINDOW = 10;
/** Response time at the right end of the dial, in seconds; slower times pin there. */
const DIAL_MAX_SECONDS = 3;

/** Accuracy as a whole percent, or an em dash before the first answer. */
export function formatAccuracy(accuracy: number | null): string {
  if (accuracy === null) return '—';
  return `${Math.round(accuracy * 100)}%`;
}

/** Seconds to one decimal with an "s" suffix; an answer made before the tone ended shows as 0.0s. */
export function formatResponseTime(seconds: number | null): string {
  if (seconds === null) return '—';
  return `${Math.max(0, seconds).toFixed(1)}s`;
}

export function responseTimeBand(seconds: number): ResponseTimeBand {
  if (seconds < 1) return 'green';
  if (seconds <= 2) return 'yellow';
  return 'red';
}

/** Needle position across the dial, 0 at 0 s and 1 at 3 s, pinned at both ends. */
export function dialFraction(seconds: number): number {
  return Math.min(1, Math.max(0, seconds / DIAL_MAX_SECONDS));
}

/** What the plates show. The bar is close when the level rule reports a close event or the bar is full. */
export function playfieldStatus(accuracy: number | null, progress: LevelProgress | null, responseSeconds: number | null): PlayfieldStatus {
  return {
    accuracy: formatAccuracy(accuracy),
    nextLetter: progress === null ? null : { fill: progress.fill, close: progress.close !== null || progress.fill === 1 },
    responseTime: {
      text: formatResponseTime(responseSeconds),
      band: responseSeconds === null ? null : responseTimeBand(responseSeconds),
      needle: responseSeconds === null ? null : dialFraction(responseSeconds),
    },
  };
}

const FONT = 'ui-monospace, Menlo, Consolas, monospace';
const MARGIN = 18;
const PLATE_GAP = 10;
const PLATE_WIDTH = 220;
const PLATE_HEIGHT = 66;
const PLATE_PADDING = 10;
const LABEL_PX = 12;
const VALUE_PX = 30;
/** Top of the value line, below the label. */
const VALUE_Y = PLATE_PADDING + LABEL_PX + 4;
const BAR_HEIGHT = 14;
/** Pulse period of a close bar, in seconds. */
const PULSE_SECONDS = 2;

/** Band colours are fixed across themes so green, yellow and red keep their meaning. */
const BAND_COLOURS: Record<ResponseTimeBand, string> = { green: '#1fae5a', yellow: '#f4ff3a', red: '#ff3b3b' };
/** Cyan differs from all three bands, so the needle never matches the band it sits in. */
const NEEDLE_COLOUR = '#3cf0ff';
/** Dial centre and size, relative to the plate's top-left corner. */
const DIAL = { x: 34, y: 32, radius: 22, ringWidth: 6, needleLength: 24, needleTail: 5, hubRadius: 3.5 };
/** The dial sweeps 270° clockwise from the lower left. */
const DIAL_START = (135 * Math.PI) / 180;
const DIAL_SWEEP = (270 * Math.PI) / 180;
/** Half the gap left between neighbouring bands. */
const BAND_HALF_GAP = (3 * Math.PI) / 180;
/** Text left edge on the TIME TO RESPOND plate, right of the dial. */
const RESPONSE_TEXT_X = 70;
/** Red plate pulse: shadow blur rises to the peak and falls back over one period. */
const RED_PULSE_SECONDS = 1.4;
const RED_PULSE_PEAK_BLUR = 14;
const RED_STEADY_BLUR = 10;
const RED_GLOW = 'rgba(255,59,59,.8)';

function plateOutline(ctx: CanvasRenderingContext2D, colour: string, x: number, y: number): void {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x + 0.5, y + 0.5, PLATE_WIDTH - 1, PLATE_HEIGHT - 1, 6);
  ctx.stroke();
}

function label(ctx: CanvasRenderingContext2D, t: Theme, text: string, x: number, y: number): void {
  ctx.font = `bold ${LABEL_PX}px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = t.dim;
  ctx.fillText(text, x, y + PLATE_PADDING);
}

function glowingValue(ctx: CanvasRenderingContext2D, t: Theme, text: string, colour: string, x: number, y: number): void {
  ctx.font = `bold ${VALUE_PX}px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = colour;
  ctx.shadowColor = colour;
  ctx.shadowBlur = 8 * Math.max(0.5, t.glow);
  ctx.fillText(text, x, y + VALUE_Y);
  ctx.shadowBlur = 0;
}

let redHatch: CanvasPattern | null = null;

/** Diagonal red stripes for the slow band, built once. */
function redHatchPattern(ctx: CanvasRenderingContext2D): CanvasPattern {
  if (redHatch) return redHatch;
  const tile = document.createElement('canvas');
  tile.width = 6;
  tile.height = 6;
  const tctx = tile.getContext('2d');
  if (!tctx) throw new Error('Canvas 2D is unavailable for the dial hatch');
  tctx.strokeStyle = BAND_COLOURS.red;
  tctx.lineWidth = 2.6;
  for (const k of [0, 6, 12]) {
    tctx.beginPath();
    tctx.moveTo(k - 6, 6);
    tctx.lineTo(k, 0);
    tctx.stroke();
  }
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) throw new Error('Dial hatch pattern could not be created');
  redHatch = pattern;
  return pattern;
}

function drawDial(ctx: CanvasRenderingContext2D, t: Theme, needle: number | null, cx: number, cy: number): void {
  const bandSweep = DIAL_SWEEP / 3;
  const bands: [ResponseTimeBand, number, number][] = [
    ['green', DIAL_START, DIAL_START + bandSweep - BAND_HALF_GAP],
    ['yellow', DIAL_START + bandSweep + BAND_HALF_GAP, DIAL_START + 2 * bandSweep - BAND_HALF_GAP],
    ['red', DIAL_START + 2 * bandSweep + BAND_HALF_GAP, DIAL_START + DIAL_SWEEP],
  ];
  ctx.lineWidth = DIAL.ringWidth;
  ctx.lineCap = 'butt';
  for (const [band, from, to] of bands) {
    ctx.strokeStyle = band === 'red' ? redHatchPattern(ctx) : BAND_COLOURS[band];
    ctx.beginPath();
    ctx.arc(cx, cy, DIAL.radius, from, to);
    ctx.stroke();
  }
  if (needle === null) return;

  const angle = DIAL_START + DIAL_SWEEP * needle;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const tailX = cx - dx * DIAL.needleTail;
  const tailY = cy - dy * DIAL.needleTail;
  const tipX = cx + dx * DIAL.needleLength;
  const tipY = cy + dy * DIAL.needleLength;
  ctx.lineCap = 'round';
  // Dark underlay keeps the needle readable over the bands.
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = t.bg;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(tailX, tailY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = NEEDLE_COLOUR;
  ctx.lineWidth = 2.5;
  ctx.shadowColor = NEEDLE_COLOUR;
  ctx.shadowBlur = 3;
  ctx.beginPath();
  ctx.moveTo(tailX, tailY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = NEEDLE_COLOUR;
  ctx.strokeStyle = t.bg;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, DIAL.hubRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawAccuracy(ctx: CanvasRenderingContext2D, t: Theme, accuracy: string, x: number, y: number): void {
  plateOutline(ctx, t.edge, x, y);
  label(ctx, t, 'ACCURACY', x + PLATE_PADDING, y);
  glowingValue(ctx, t, accuracy, t.gold, x + PLATE_PADDING, y);
}

function drawResponseTime(
  ctx: CanvasRenderingContext2D, t: Theme, response: PlayfieldStatus['responseTime'], x: number, y: number, clock: number, reducedMotion: boolean,
): void {
  if (response.band === 'red') {
    const pulse = reducedMotion ? RED_STEADY_BLUR : RED_PULSE_PEAK_BLUR * (0.5 - 0.5 * Math.cos((clock * 2 * Math.PI) / RED_PULSE_SECONDS));
    ctx.shadowColor = RED_GLOW;
    ctx.shadowBlur = pulse;
    plateOutline(ctx, BAND_COLOURS.red, x, y);
    ctx.shadowBlur = 0;
  } else {
    plateOutline(ctx, t.edge, x, y);
  }
  drawDial(ctx, t, response.needle, x + DIAL.x, y + DIAL.y);
  label(ctx, t, 'TIME TO RESPOND', x + RESPONSE_TEXT_X, y);
  glowingValue(ctx, t, response.text, response.band === null ? t.dim : BAND_COLOURS[response.band], x + RESPONSE_TEXT_X, y);
}

function drawNextLetter(ctx: CanvasRenderingContext2D, t: Theme, bar: { fill: number; close: boolean }, x: number, y: number, clock: number): void {
  plateOutline(ctx, t.edge, x, y);
  label(ctx, t, 'NEXT LETTER', x + PLATE_PADDING, y);
  const colour = bar.close ? t.gold : t.mode;
  glowingValue(ctx, t, `${Math.floor(bar.fill * 100)}%`, colour, x + PLATE_PADDING, y);

  // The bar starts after the widest percent so it does not move as the number grows.
  ctx.font = `bold ${VALUE_PX}px ${FONT}`;
  const barX = x + PLATE_PADDING + ctx.measureText('100%').width + 12;
  const barWidth = x + PLATE_WIDTH - PLATE_PADDING - barX;
  const barY = y + VALUE_Y + (VALUE_PX - BAR_HEIGHT) / 2;
  ctx.fillStyle = colour;
  ctx.globalAlpha = 0.25;
  ctx.fillRect(barX, barY, barWidth, BAR_HEIGHT);
  ctx.globalAlpha = bar.close ? 0.7 + 0.3 * Math.cos((clock * 2 * Math.PI) / PULSE_SECONDS) : 1;
  if (bar.close) {
    ctx.shadowColor = t.gold;
    ctx.shadowBlur = 12 * Math.max(0.5, t.glow);
  }
  ctx.fillRect(barX, barY, barWidth * bar.fill, BAR_HEIGHT);
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
}

/**
 * Paints the plates in world coordinates, unaffected by screen shake. `clock` drives the pulses;
 * `reducedMotion` holds the red TIME TO RESPOND glow steady.
 */
export function drawPlayfieldStatus(
  ctx: CanvasRenderingContext2D, t: Theme, status: PlayfieldStatus, W: number, clock: number, reducedMotion: boolean,
): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.textBaseline = 'top';
  drawAccuracy(ctx, t, status.accuracy, MARGIN, MARGIN);
  drawResponseTime(ctx, t, status.responseTime, MARGIN + PLATE_WIDTH + PLATE_GAP, MARGIN, clock, reducedMotion);
  if (status.nextLetter !== null) drawNextLetter(ctx, t, status.nextLetter, W - MARGIN - PLATE_WIDTH, MARGIN, clock);
  ctx.restore();
}
