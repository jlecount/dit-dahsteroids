import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StraightKeyer } from '../src/input/straightKeyer';
import { PaddleInput } from '../src/input/paddle';

// 20 WPM → 60 ms dit.
const U = 60;

function rig() {
  const out: string[] = [];
  const tones: string[] = [];
  const k = new StraightKeyer(
    {
      toneOn: () => tones.push('on'),
      toneOff: () => tones.push('off'),
      character: (c, p) => out.push(c ?? `?${p}`),
    },
    { wpm: 20 },
  );
  return {
    k, out, tones,
    at(ms: number) { k.advance(ms); },
    /** Key down at `from` for `len` ms. */
    key(from: number, len: number) { k.press('dit', from); k.release('dit', from + len); },
  };
}

describe('StraightKeyer', () => {
  it('a press shorter than two dits is a dit; the letter ends after three dits of silence', () => {
    const r = rig();
    r.key(0, U);
    r.at(U + 3 * U - 1);
    expect(r.out).toEqual([]);
    r.at(U + 3 * U);
    expect(r.out).toEqual(['E']);
  });

  it('a press of two dits or longer is a dah', () => {
    const r = rig();
    r.key(0, 3 * U);
    r.at(20 * U);
    expect(r.out).toEqual(['T']);
  });

  it('a long-held key is still one dah, not repeated elements', () => {
    const r = rig();
    r.key(0, 12 * U);
    r.at(30 * U);
    expect(r.out).toEqual(['T']);
  });

  it('times elements by how long the key is held, not by the set speed', () => {
    const r = rig();
    // A slower hand: 1.5u dits, 4u dahs, 1.5u spaces → -.-.
    let t = 0;
    for (const len of [4, 1.5, 4, 1.5]) { r.key(t * U, len * U); t += len + 1.5; }
    r.at(t * U + 5 * U);
    expect(r.out).toEqual(['C']);
  });

  it('a pause of three dits splits two letters', () => {
    const r = rig();
    r.key(0, 3 * U);
    r.key(6 * U, U);
    r.at(20 * U);
    expect(r.out).toEqual(['T', 'E']);
  });

  it('the sidetone follows the key', () => {
    const r = rig();
    r.k.press('dit', 0);
    expect(r.tones).toEqual(['on']);
    r.k.release('dit', U);
    expect(r.tones).toEqual(['on', 'off']);
  });

  it('either contact keys it; the tone stays on until both are up', () => {
    const r = rig();
    r.k.press('dit', 0);
    r.k.press('dah', 10);
    r.k.release('dit', 20);
    expect(r.tones).toEqual(['on']);
    r.k.release('dah', U);
    expect(r.tones).toEqual(['on', 'off']);
    r.at(20 * U);
    expect(r.out).toEqual(['E']);
  });

  it('reports a pattern that matches nothing as undefined', () => {
    const r = rig();
    for (let i = 0; i < 8; i++) r.key(i * 2 * U, U); // ........
    r.at(40 * U);
    expect(r.out).toEqual(['?........']);
  });

  it('has no deadline while the key is down, and the letter gap as deadline once it is up', () => {
    const r = rig();
    r.k.press('dit', 0);
    expect(r.k.nextDeadline).toBeNull();
    r.k.release('dit', U);
    expect(r.k.nextDeadline).toBe(4 * U);
  });

  it('reset drops the letter in progress and silences the tone', () => {
    const r = rig();
    r.k.press('dit', 0);
    r.k.reset();
    expect(r.tones).toEqual(['on', 'off']);
    r.at(20 * U);
    expect(r.out).toEqual([]);
    expect(r.k.nextDeadline).toBeNull();
  });
});

describe('PaddleInput straight-key mode', () => {
  let now = 0;
  beforeEach(() => { vi.useFakeTimers(); now = 0; });
  afterEach(() => { vi.useRealTimers(); });

  function input(device: 'both' | 'keys' | 'mouse' = 'both') {
    const out: string[] = [];
    const p = new PaddleInput(
      { toneOn: () => {}, toneOff: () => {}, character: (c) => out.push(c) },
      { wpm: 20, mode: 'straight', reverse: false, device },
      () => now,
    );
    return { p, out };
  }
  const kev = (code: string) => ({ code, repeat: false }) as KeyboardEvent;
  const advance = (ms: number) => { now += ms; vi.advanceTimersByTime(ms); };

  for (const code of ['ControlLeft', 'ControlRight', 'BracketLeft', 'BracketRight']) {
    it(`a long press on ${code} decodes as T`, () => {
      const { p, out } = input();
      p.key(kev(code), true);
      advance(3 * U);
      p.key(kev(code), false);
      advance(10 * U);
      expect(out).toEqual(['T']);
    });
  }

  for (const button of [0, 2]) {
    it(`a long press on mouse button ${button} decodes as T`, () => {
      const { p, out } = input();
      p.mouse(button, true);
      advance(3 * U);
      p.mouse(button, false);
      advance(10 * U);
      expect(out).toEqual(['T']);
    });
  }

  it('switching from an iambic mode to straight takes effect', () => {
    const { p, out } = input();
    p.setOptions({ wpm: 20, mode: 'b', reverse: false, device: 'both' });
    p.setOptions({ wpm: 20, mode: 'straight', reverse: false, device: 'both' });
    p.key(kev('ControlLeft'), true);
    advance(6 * U);
    p.key(kev('ControlLeft'), false);
    advance(10 * U);
    expect(out).toEqual(['T']); // an iambic keyer would send repeated dits
  });
});
