// Builds the radio-choice fieldset shared by the Difficulty and Characters pickers.
// Each choice has a label, an optional detail shown beside it, and an optional subtitle
// shown beneath it. The optional custom pane is placed after the choice whose value is
// `custom` and is visible only while that choice is selected. The picker does not read
// or write config.

export interface PickerChoice<V extends string> {
  value: V;
  label: string;
  detail?: string;
  subtitle?: string;
}

export interface ChoicePickerOptions<V extends string> {
  name: string;
  legend: string;
  choices: readonly PickerChoice<V>[];
  selected: V;
  customPane?: HTMLElement;
  onSelect: (value: V) => void;
}

/**
 * Builds the fieldset. Each radio is named `name`. `onSelect` is called with the newly
 * selected value after the custom pane visibility is updated.
 */
export function choicePicker<V extends string>(opts: ChoicePickerOptions<V>): HTMLElement {
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'picker';

  const legend = document.createElement('legend');
  legend.textContent = opts.legend;
  fieldset.append(legend);

  const pane = opts.customPane;
  if (pane) {
    pane.classList.add('pick-pane');
    pane.hidden = opts.selected !== 'custom';
  }

  for (const choice of opts.choices) {
    const row = document.createElement('label');
    row.className = 'pick-choice';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = opts.name;
    radio.value = choice.value;
    radio.checked = choice.value === opts.selected;
    radio.addEventListener('change', () => {
      const selected = radio.value as V;
      if (pane) pane.hidden = selected !== 'custom';
      opts.onSelect(selected);
    });

    const label = document.createElement('b');
    label.textContent = choice.label;
    row.append(radio, label);

    if (choice.detail !== undefined) {
      const detail = document.createElement('span');
      detail.className = 'pick-detail';
      detail.textContent = choice.detail;
      row.append(detail);
    }

    if (choice.subtitle !== undefined) {
      const subtitle = document.createElement('span');
      subtitle.className = 'pick-sub';
      subtitle.textContent = choice.subtitle;
      row.append(subtitle);
    }

    fieldset.append(row);
    if (pane && choice.value === 'custom') fieldset.append(pane);
  }

  return fieldset;
}
