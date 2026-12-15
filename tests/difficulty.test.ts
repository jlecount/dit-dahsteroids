import { describe, expect, it } from 'vitest';
import { DIFFICULTY_CHOICES } from '../src/ui/difficulty';

describe('difficulty choices', () => {
  it('lists the four difficulties in order with their subtitles', () => {
    expect(DIFFICULTY_CHOICES).toEqual([
      { value: 'easy', label: 'Easy', subtitle: "I'm just learning, go easy." },
      { value: 'medium', label: 'Medium', subtitle: 'I know some Morse. Keep it steady.' },
      { value: 'hard', label: 'Hard', subtitle: 'Bring on the asteroid storm.' },
      { value: 'custom', label: 'Custom', subtitle: 'I want to tailor my own settings.' },
    ]);
  });
});
