import { describe, expect, it } from 'vitest';
import { DIFFICULTY_CHOICES } from '../src/ui/difficulty';

describe('difficulty choices', () => {
  it('lists the four levels in order with their subtitles', () => {
    expect(DIFFICULTY_CHOICES).toEqual([
      { level: 'easy', label: 'Easy', subtitle: "I'm just learning, go easy." },
      { level: 'medium', label: 'Medium', subtitle: 'I know some Morse. Keep it steady.' },
      { level: 'hard', label: 'Hard', subtitle: 'Bring on the asteroid storm.' },
      { level: 'custom', label: 'Custom', subtitle: 'I want to tailor my own settings.' },
    ]);
  });
});
