import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createMailBudget } from '../server/mailBudget.mjs';

const DAY_MS = 86_400_000;
const CAPS = { perAddress: { confirmation: 5, reset: 5, email_change_notice: 3 }, perClient: 20 };

const budgetAt = (start = Date.parse('2026-12-19T12:00:00Z')) => {
  const db = new DatabaseSync(':memory:');
  let now = start;
  const budget = createMailBudget(db, CAPS, () => now);
  return { budget, advance: (ms) => { now += ms; } };
};

describe('createMailBudget per-address caps', () => {
  it('allows five reset mails to one address and refuses the sixth', () => {
    const { budget } = budgetAt();
    const results = Array.from({ length: 6 }, () => budget.tryRecord('reset', 'a@x', '1.1.1.1'));
    expect(results).toEqual([true, true, true, true, true, false]);
  });

  it('counts each kind separately, so confirmations still go out after resets reach their cap', () => {
    const { budget } = budgetAt();
    for (let i = 0; i < 5; i += 1) budget.tryRecord('reset', 'a@x', '1.1.1.1');
    expect(budget.tryRecord('confirmation', 'a@x', '1.1.1.1')).toBe(true);
  });

  it('allows three change notices to one address and refuses the fourth', () => {
    const { budget } = budgetAt();
    const results = Array.from({ length: 4 }, () => budget.tryRecord('email_change_notice', 'a@x', '1.1.1.1'));
    expect(results).toEqual([true, true, true, false]);
  });

  it('counts addresses separately', () => {
    const { budget } = budgetAt();
    for (let i = 0; i < 5; i += 1) budget.tryRecord('reset', 'a@x', '1.1.1.1');
    expect(budget.tryRecord('reset', 'b@x', '1.1.1.1')).toBe(true);
  });
});

describe('createMailBudget per-client cap', () => {
  it('allows twenty mails of any kind from one client address and refuses the twenty-first', () => {
    const { budget } = budgetAt();
    const kinds = ['confirmation', 'reset', 'email_change_notice'];
    const results = Array.from({ length: 21 }, (_, i) => budget.tryRecord(kinds[i % 3], `user${i}@x`, '1.2.3.4'));
    expect(results.slice(0, 20).every(Boolean)).toBe(true);
    expect(results[20]).toBe(false);
  });

  it('counts other client addresses separately', () => {
    const { budget } = budgetAt();
    for (let i = 0; i < 20; i += 1) budget.tryRecord('reset', `user${i}@x`, '1.2.3.4');
    expect(budget.tryRecord('reset', 'fresh@x', '5.6.7.8')).toBe(true);
  });
});

describe('createMailBudget refusals and window', () => {
  it('records nothing for a refused mail, so the refusal does not use up the other cap', () => {
    const { budget } = budgetAt();
    for (let i = 0; i < 3; i += 1) budget.tryRecord('email_change_notice', 'a@x', '9.9.9.9');
    expect(budget.tryRecord('email_change_notice', 'a@x', '9.9.9.9')).toBe(false);
    // Three recorded notices plus seventeen resets reach the client cap of twenty only if the refused notice recorded nothing.
    for (let i = 0; i < 17; i += 1) expect(budget.tryRecord('reset', `user${i}@x`, '9.9.9.9')).toBe(true);
    expect(budget.tryRecord('reset', 'user17@x', '9.9.9.9')).toBe(false);
  });

  it('stops counting a mail once it is 24 hours plus 1 ms old', () => {
    const { budget, advance } = budgetAt();
    for (let i = 0; i < 5; i += 1) budget.tryRecord('reset', 'a@x', '1.1.1.1');
    expect(budget.tryRecord('reset', 'a@x', '1.1.1.1')).toBe(false);
    advance(DAY_MS + 1);
    expect(budget.tryRecord('reset', 'a@x', '1.1.1.1')).toBe(true);
  });

  it('still counts a mail that is exactly 24 hours old', () => {
    const { budget, advance } = budgetAt();
    for (let i = 0; i < 5; i += 1) budget.tryRecord('reset', 'a@x', '1.1.1.1');
    advance(DAY_MS);
    expect(budget.tryRecord('reset', 'a@x', '1.1.1.1')).toBe(false);
  });

  it('throws for a mail kind without a cap', () => {
    const { budget } = budgetAt();
    expect(() => budget.tryRecord('welcome', 'a@x', '1.1.1.1')).toThrow('unknown mail kind: welcome');
  });
});
