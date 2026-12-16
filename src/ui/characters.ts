// Owns the character-set choices, their pools, and the characters picker shared by the
// Settings panel and first-run setup. The Custom text box belongs to this picker. The
// picker reports the current pool and does not read or write config; callers decide what
// an empty pool means.

import { DIGITS, LETTERS, isSupported } from '../cw/alphabet';
import { choicePicker, type PickerChoice } from './choicePicker';
import { KOCH_MIN_LENGTH, KOCH_ORDER, isKochPool, kochPool } from '../training/koch';

export type CharacterSet = 'koch' | 'letters' | 'numbers' | 'lettersNumbers' | 'custom';

/** The pool and Koch length the characters picker reports. The pool and kochLength stay in step for the Koch choice. */
export interface CharacterChoice {
  pool: string[];
  kochLength: number;
}

/** Fixed presets. The Koch course is not listed here because its pool depends on the saved length. */
export const CHARACTER_POOLS: Readonly<Record<'letters' | 'numbers' | 'lettersNumbers', readonly string[]>> = {
  letters: LETTERS,
  numbers: DIGITS,
  lettersNumbers: [...LETTERS, ...DIGITS],
};

/** The choices of the characters picker. The Koch choice shows the characters of the saved length. */
export function characterChoices(kochLength: number): PickerChoice<CharacterSet>[] {
  return [
    {
      value: 'koch',
      label: 'Koch course',
      detail: kochPool(kochLength).join(' '),
      subtitle: 'Starts with two; adds one as you learn them.',
    },
    { value: 'letters', label: 'Letters', detail: 'A–Z' },
    { value: 'numbers', label: 'Numbers', detail: '0–9' },
    { value: 'lettersNumbers', label: 'Letters and numbers', detail: 'A–Z, 0–9' },
    { value: 'custom', label: 'Custom', subtitle: 'Type the characters you want.' },
  ];
}

/** The pool a preset stands for at the given Koch length. */
export function presetPool(set: Exclude<CharacterSet, 'custom'>, kochLength: number): string[] {
  return set === 'koch' ? kochPool(kochLength) : [...CHARACTER_POOLS[set]];
}

/** The preset whose pool has the same members as `pool` (order ignored), else `custom`. */
export function characterSetFor(pool: readonly string[], kochLength: number): CharacterSet {
  if (isKochPool(pool, kochLength)) return 'koch';
  const members = new Set(pool);
  for (const set of Object.keys(CHARACTER_POOLS) as (keyof typeof CHARACTER_POOLS)[]) {
    const preset = CHARACTER_POOLS[set];
    const presetMembers = new Set(preset);
    if (presetMembers.size === members.size && preset.every((ch) => members.has(ch))) return set;
  }
  return 'custom';
}

/** Uppercases `text`, drops unsupported characters and repeats, and keeps first-seen order. */
export function cleanPool(text: string): string[] {
  return [...new Set([...text.toUpperCase()].filter(isSupported))];
}

/** kochLength for a click on the Koch row at `index` (0-based); never below 2. */
export function kochLengthForIndex(index: number): number {
  return Math.max(KOCH_MIN_LENGTH, index + 1);
}

/**
 * Builds the characters fieldset. `choice` is the starting pool and Koch length. `onChange`
 * is called with the new choice whenever a radio, a Koch row button, or the Custom box
 * changes it. Picking a non-Koch choice keeps `kochLength`. The Custom box is not
 * rewritten while typing.
 */
export function charactersPicker(
  name: string,
  initial: CharacterChoice,
  onChange: (choice: CharacterChoice) => void,
): HTMLElement {
  let choice: CharacterChoice = { pool: [...initial.pool], kochLength: initial.kochLength };

  const customPane = document.createElement('div');
  const boxLabel = document.createElement('label');
  boxLabel.htmlFor = `${name}-custom`;
  boxLabel.textContent = 'Characters';

  const box = document.createElement('input');
  box.type = 'text';
  box.id = `${name}-custom`;
  box.autocomplete = 'off';
  box.spellcheck = false;
  box.style.textTransform = 'uppercase';
  box.value = choice.pool.join('');
  box.addEventListener('input', () => {
    choice = { pool: cleanPool(box.value), kochLength: choice.kochLength };
    onChange(choice);
  });

  customPane.append(boxLabel, box);

  const kochPane = document.createElement('div');
  const kochLabel = document.createElement('label');
  kochLabel.textContent = 'Start from';
  const kochButtons = document.createElement('div');
  kochButtons.className = 'koch-start';
  kochButtons.setAttribute('role', 'group');
  kochButtons.setAttribute('aria-label', 'Start from');
  const startButtons = KOCH_ORDER.map((ch, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = ch;
    button.addEventListener('click', () => {
      const kochLength = kochLengthForIndex(index);
      choice = { pool: kochPool(kochLength), kochLength };
      box.value = choice.pool.join('');
      renderKochStart();
      onChange(choice);
    });
    kochButtons.append(button);
    return button;
  });
  kochPane.append(kochLabel, kochButtons);

  // Marks the buttons within the Koch length and updates the Koch row's detail text.
  const renderKochStart = () => {
    startButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(index < choice.kochLength)));
    const kochDetail = fieldset.querySelector<HTMLElement>('[data-value="koch"] .pick-detail');
    if (!kochDetail) throw new Error('Koch start picker: no [data-value="koch"] .pick-detail element in the Characters picker');
    kochDetail.textContent = kochPool(choice.kochLength).join(' ');
  };

  const fieldset = choicePicker<CharacterSet>({
    name,
    legend: 'Characters',
    choices: characterChoices(choice.kochLength),
    selected: characterSetFor(choice.pool, choice.kochLength),
    panes: { koch: kochPane, custom: customPane },
    onSelect: (set) => {
      if (set !== 'custom') choice = { pool: presetPool(set, choice.kochLength), kochLength: choice.kochLength };
      box.value = choice.pool.join('');
      onChange(choice);
    },
  });
  renderKochStart();
  return fieldset;
}
