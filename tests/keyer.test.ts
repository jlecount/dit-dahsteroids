import { describe, expect, it } from 'vitest';
import { Keyer, type IambicMode } from '../src/input/keyer';

// 20 WPM → 60 ms dit.
const U = 60;

function rig(mode: IambicMode = 'b') {
  const out: string[] = [];
  const tones: Array<[string, number]> = [];
  let t = 0;
  const k = new Keyer(
    {
      toneOn: (kind) => tones.push([kind, t]),
      toneOff: () => {},
      character: (c, p) => out.push(c ?? `?${p}`),
    },
    { wpm: 20, mode },
  );
  return {
    k, out, tones,
    at(ms: number) { t = ms; k.advance(ms); },
    press(p: 'dit' | 'dah', ms: number) { t = ms; k.press(p, ms); },
    release(p: 'dit' | 'dah', ms: number) { t = ms; k.release(p, ms); },
  };
}

describe('Keyer', () => {
  it('sends a single dit then commits the character after the letter gap', () => {
    const r = rig();
    r.press('dit', 0);
    r.release('dit', 20);
    r.at(2 * U);
    expect(r.out).toEqual([]);
    r.at(4 * U - 1);
    expect(r.out).toEqual([]);
    r.at(4 * U); // tone 1u + 3u silence
    expect(r.out).toEqual(['E']);
  });

  it('holding dah repeats dahs', () => {
    const r = rig();
    r.press('dah', 0);
    r.at(10 * U); // 3u tone + 1u gap = 4u per dah
    r.release('dah', 10 * U);
    r.at(30 * U);
    expect(r.out).toEqual(['O']); // dah at 0, 4u, 8u → "---"
  });

  it('squeeze alternates; only iambic B owes the extra element after release', () => {
    for (const [mode, want] of [['b', 'K'], ['a', 'N']] as const) {
      const r = rig(mode);
      r.press('dah', 0);
      r.press('dit', 10);
      r.at(4 * U); // dah and its gap done; the squeezed dit starts
      r.release('dit', 4 * U + 10);
      r.release('dah', 4 * U + 12);
      r.at(40 * U);
      expect(r.out, mode).toEqual([want]); // B: -.-  A: -.
    }
  });

  it('remembers a dit tapped during a dah', () => {
    const r = rig();
    r.press('dah', 0);
    r.press('dit', 30);
    r.release('dit', 50);
    r.release('dah', 100);
    r.at(30 * U);
    expect(r.out).toEqual(['N']); // -.
  });

  it('flushes unknown patterns as unmatched', () => {
    const r = rig();
    r.press('dit', 0);
    r.release('dit', 10);
    r.press('dit', 2 * U); r.release('dit', 2 * U + 10);
    r.press('dit', 4 * U); r.release('dit', 4 * U + 10);
    r.press('dit', 6 * U); r.release('dit', 6 * U + 10);
    r.press('dit', 8 * U); r.release('dit', 8 * U + 10);
    r.press('dit', 10 * U); r.release('dit', 10 * U + 10);
    r.press('dit', 12 * U); r.release('dit', 12 * U + 10);
    r.at(40 * U);
    expect(r.out).toEqual(['?.......']);
  });

  it('reset drops a partial character', () => {
    const r = rig();
    r.press('dit', 0);
    r.k.reset();
    r.at(40 * U);
    expect(r.out).toEqual([]);
  });
});

describe('Keyer single-paddle mode', () => {
  it('a squeeze repeats the current element instead of alternating', () => {
    const r = rig('single');
    r.press('dah', 0);
    r.press('dit', 10);
    r.at(4 * U); // dah done; both held → dah again, not dit
    r.release('dit', 4 * U + 10);
    r.release('dah', 4 * U + 12);
    r.at(40 * U);
    expect(r.out).toEqual(['M']); // --
  });
});
