import { describe, expect, it } from 'vitest';
import { AnswerFactsTracker } from '../src/game/answer-facts';

const manualClock = () => ({ t: 0, now() { return this.t; } });
const rock = { kind: 'asteroid' as const, id: 1 };

describe('AnswerFactsTracker', () => {
  it('collects the facts of one answered asteroid, timed from first heard', () => {
    const clock = manualClock();
    const facts = new AnswerFactsTracker(clock);
    clock.t = 1; facts.selected(rock);
    facts.heard(rock, 1.2);
    facts.heard(rock, 2.5); // a repeat: counted, but first heard stays 1.2
    clock.t = 2.8; facts.replayed(rock);
    clock.t = 3; facts.lookedUp(rock, 'k');
    clock.t = 3.5; facts.wrong(rock, 'm');
    clock.t = 4;
    expect(facts.answer(rock, 'receive')).toEqual({
      firstSelectedAt: 1, firstHeardAt: 1.2, answeredAt: 4, answerSeconds: 2.8, answerFrom: 'first_heard',
      presentationsHeard: 2, replays: 1,
      lookups: [{ char: 'K', at: 3 }], wrongAttempts: [{ char: 'M', at: 3.5 }],
    });
  });

  it('keeps the first selection time when the object is selected again', () => {
    const clock = manualClock();
    const facts = new AnswerFactsTracker(clock);
    clock.t = 1; facts.selected(rock);
    clock.t = 2; facts.selected(rock);
    facts.heard(rock, 2.2);
    clock.t = 3;
    expect(facts.answer(rock, 'receive').firstSelectedAt).toBe(1);
  });

  it('in Send mode, times the answer from first selected', () => {
    const clock = manualClock();
    const facts = new AnswerFactsTracker(clock);
    clock.t = 1; facts.selected(rock);
    clock.t = 2.5;
    expect(facts.answer(rock, 'send')).toMatchObject({ firstHeardAt: null, answerSeconds: 1.5, answerFrom: 'first_selected' });
  });

  it('gives no answer time when answered before the Morse sounded', () => {
    const clock = manualClock();
    const facts = new AnswerFactsTracker(clock);
    clock.t = 1; facts.selected(rock);
    clock.t = 1.1;
    expect(facts.answer(rock, 'receive')).toMatchObject({ firstHeardAt: null, answerSeconds: null, answerFrom: null });
  });

  it('keeps asteroids and bonuses with the same id apart', () => {
    const clock = manualClock();
    const facts = new AnswerFactsTracker(clock);
    facts.heard({ kind: 'bonus', id: 1 }, 0.5);
    clock.t = 1;
    expect(facts.answer(rock, 'receive').presentationsHeard).toBe(0);
    expect(facts.answer({ kind: 'bonus', id: 1 }, 'receive').presentationsHeard).toBe(1);
  });

  it('answers an object it has never seen without throwing', () => {
    const clock = manualClock();
    clock.t = 7;
    expect(new AnswerFactsTracker(clock).answer({ kind: 'asteroid', id: 99 }, 'receive')).toEqual({
      firstSelectedAt: null, firstHeardAt: null, answeredAt: 7, answerSeconds: null, answerFrom: null,
      presentationsHeard: 0, replays: 0, lookups: [], wrongAttempts: [],
    });
  });

  it('rounds times to milliseconds, and the answer time equals answered minus start', () => {
    const clock = manualClock();
    const facts = new AnswerFactsTracker(clock);
    facts.heard(rock, 1.23456);
    clock.t = 2.00049;
    expect(facts.answer(rock, 'receive')).toMatchObject({ firstHeardAt: 1.235, answeredAt: 2, answerSeconds: 0.765 });
  });

  it('forget drops an object\'s open facts, so a later answer starts fresh', () => {
    const clock = manualClock();
    const facts = new AnswerFactsTracker(clock);
    clock.t = 1; facts.selected(rock);
    clock.t = 1.5; facts.wrong(rock, 'm');
    facts.forget(rock);
    facts.forget({ kind: 'bonus', id: 42 }); // never seen: no-op
    clock.t = 5; facts.selected(rock);
    clock.t = 6;
    expect(facts.answer(rock, 'receive')).toMatchObject({ firstSelectedAt: 5, wrongAttempts: [] });
  });
});
