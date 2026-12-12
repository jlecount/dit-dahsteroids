import { patternFor } from './alphabet';

export interface TimingOptions {
  wpm: number;
  /** Extra inter-character spacing, in dit units, added on top of the standard 3. */
  extraCharUnits?: number;
}

export interface ToneSegment {
  /** Seconds from the start of the transmission. */
  start: number;
  duration: number;
}

export interface Rendering {
  tones: ToneSegment[];
  /** Seconds from start until the final tone ends. */
  duration: number;
}

/** Standard dit length: 1200 / WPM milliseconds, returned in seconds. */
export function ditSeconds(wpm: number): number {
  return 1.2 / wpm;
}

/**
 * Lay out the tones for a string. Spaces are word gaps (7 units); consecutive
 * characters are separated by 3 units plus any configured extra spacing.
 * Unsupported characters are skipped.
 */
export function render(text: string, opts: TimingOptions): Rendering {
  const unit = ditSeconds(opts.wpm);
  const extra = opts.extraCharUnits ?? 0;
  const tones: ToneSegment[] = [];
  let t = 0;
  let pendingGap = 0; // units owed before the next tone

  for (const ch of text) {
    if (ch === ' ') {
      pendingGap = Math.max(pendingGap, 7);
      continue;
    }
    const pattern = patternFor(ch);
    if (!pattern) continue;
    if (tones.length > 0) t += Math.max(pendingGap, 3 + extra) * unit;
    pendingGap = 0;
    for (let i = 0; i < pattern.length; i++) {
      if (i > 0) t += unit; // intra-character gap
      const len = (pattern[i] === '-' ? 3 : 1) * unit;
      tones.push({ start: t, duration: len });
      t += len;
    }
  }
  return { tones, duration: t };
}
