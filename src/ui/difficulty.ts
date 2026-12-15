// Owns the difficulty choices (labels, subtitles) and the picker element shared by
// the Settings panel and first-run setup. The picker reports the chosen level and
// shows the caller-supplied Custom pane only when Custom is selected. It does not
// read or write config.

import type { Level } from '../../shared/scoring/scoring.js';
import { choicePicker, type PickerChoice } from './choicePicker';

export const DIFFICULTY_CHOICES: readonly PickerChoice<Level>[] = [
  { value: 'easy', label: 'Easy', subtitle: "I'm just learning, go easy." },
  { value: 'medium', label: 'Medium', subtitle: 'I know some Morse. Keep it steady.' },
  { value: 'hard', label: 'Hard', subtitle: 'Bring on the asteroid storm.' },
  { value: 'custom', label: 'Custom', subtitle: 'I want to tailor my own settings.' },
];

/**
 * Builds the difficulty fieldset. Each radio is named `name`; `customPane` is placed
 * directly after the Custom choice and is visible only while Custom is selected.
 * `onLevel` is called with the newly selected level after the pane visibility is updated.
 */
export function difficultyPicker(
  name: string,
  level: Level,
  customPane: HTMLElement,
  onLevel: (level: Level) => void,
): HTMLElement {
  return choicePicker({
    name,
    legend: 'Difficulty',
    choices: DIFFICULTY_CHOICES,
    selected: level,
    customPane,
    onSelect: onLevel,
  });
}
