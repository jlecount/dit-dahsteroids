// Owns the difficulty choices (labels, subtitles) and the picker element shared by
// the Settings panel and first-run setup. The picker reports the chosen level and
// shows the caller-supplied Custom pane only when Custom is selected. It does not
// read or write config.

import type { Level } from '../../shared/scoring/scoring.js';

export interface DifficultyChoice {
  level: Level;
  label: string;
  subtitle: string;
}

export const DIFFICULTY_CHOICES: readonly DifficultyChoice[] = [
  { level: 'easy', label: 'Easy', subtitle: "I'm just learning, go easy." },
  { level: 'medium', label: 'Medium', subtitle: 'I know some Morse. Keep it steady.' },
  { level: 'hard', label: 'Hard', subtitle: 'Bring on the asteroid storm.' },
  { level: 'custom', label: 'Custom', subtitle: 'I want to tailor my own settings.' },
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
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'difficulty';

  const legend = document.createElement('legend');
  legend.textContent = 'Difficulty';
  fieldset.append(legend);

  customPane.classList.add('diff-pane');
  customPane.hidden = level !== 'custom';

  for (const choice of DIFFICULTY_CHOICES) {
    const row = document.createElement('label');
    row.className = 'diff-choice';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = name;
    radio.value = choice.level;
    radio.checked = choice.level === level;
    radio.addEventListener('change', () => {
      const selected = radio.value as Level;
      customPane.hidden = selected !== 'custom';
      onLevel(selected);
    });

    const label = document.createElement('b');
    label.textContent = choice.label;

    const subtitle = document.createElement('span');
    subtitle.className = 'diff-sub';
    subtitle.textContent = choice.subtitle;

    row.append(radio, label, subtitle);
    fieldset.append(row);
    if (choice.level === 'custom') fieldset.append(customPane);
  }

  return fieldset;
}
