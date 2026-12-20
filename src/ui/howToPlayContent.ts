// Copy for the How To Play screen.

export interface HowToPlayTerm { term: string; text: string; keys?: boolean; points?: boolean }

export type HowToPlayBlock =
  | { kind: 'terms'; rows: HowToPlayTerm[] }
  | { kind: 'text'; text: string; note?: boolean }
  | { kind: 'list'; items: string[] };

export interface HowToPlaySection { id: string; title: string; where?: string; blocks: HowToPlayBlock[] }

export const HOW_TO_PLAY_INTRO: readonly string[] = [
  'Your ship has lost navigational control in the middle of an asteroid field.',
  'Your job is simple: use your brain and CW key to survive it.',
  'Each asteroid carries a character. Answer it to blast it. You have 3 ships.',
];

export const HOW_TO_PLAY_SECTIONS: readonly HowToPlaySection[] = [
  {
    id: 'modes',
    title: 'GAME MODES',
    where: 'Settings › Mode',
    blocks: [
      {
        kind: 'terms',
        rows: [
          { term: 'RECEIVE', text: 'Hear the Morse. Type the character.' },
          { term: 'LEARNING', text: 'See and hear the character. Type it.' },
          { term: 'SEND', text: 'See the character. Send it with your paddle.' },
        ],
      },
    ],
  },
  {
    id: 'controls',
    title: 'CONTROLS',
    blocks: [
      {
        kind: 'terms',
        rows: [
          { term: 'Tab', text: 'Next asteroid', keys: true },
          { term: 'Space', text: 'Replay Morse', keys: true },
          { term: 'Enter', text: 'Thrust', keys: true },
          { term: 'Shift+Enter', text: 'Reverse thrust', keys: true },
          { term: '~', text: 'Show hint (Receive mode only)', keys: true },
          { term: 'Esc', text: 'Pause / Settings', keys: true },
          { term: 'F3', text: 'Progress (title / game over)', keys: true },
        ],
      },
    ],
  },
  {
    id: 'bonuses',
    title: 'BONUSES',
    blocks: [
      { kind: 'text', text: 'Bonuses fly overhead and beep a letter.' },
      { kind: 'text', text: 'Type it to collect.' },
    ],
  },
  {
    id: 'scoring',
    title: 'SCORING',
    blocks: [
      {
        kind: 'terms',
        rows: [
          { term: 'ASTEROID', text: '100', points: true },
          { term: 'BONUS', text: '100 – 1300', points: true },
        ],
      },
      { kind: 'text', text: 'More points for:', note: true },
      {
        kind: 'list',
        items: ['more characters', 'faster CW', 'harder difficulty', 'success streaks pay extra, up to 5x'],
      },
      { kind: 'text', text: 'Misses and hints break the streak.', note: true },
    ],
  },
  {
    id: 'difficulty',
    title: 'DIFFICULTY',
    blocks: [
      {
        kind: 'terms',
        rows: [
          { term: 'EASY / MEDIUM / HARD', text: 'Preset' },
          { term: 'CUSTOM', text: 'Set your own' },
          { term: 'PROGRESSIVE', text: 'Harder every minute' },
        ],
      },
    ],
  },
  {
    id: 'progress',
    title: 'PROGRESS',
    where: 'F3 on the title or game over screen',
    blocks: [
      {
        kind: 'terms',
        rows: [
          { term: 'BY DAY', text: 'Answers, accuracy and speed for each day' },
          { term: 'BY CHARACTER', text: "Each character's accuracy over time" },
          { term: 'MOST MISSED', text: 'Your toughest characters, and what you typed instead' },
          { term: '← →', text: 'Switch views', keys: true },
        ],
      },
    ],
  },
  {
    id: 'config',
    title: 'CONFIGURATION',
    where: 'Esc › Settings',
    blocks: [
      {
        kind: 'terms',
        rows: [
          { term: 'CHARACTERS', text: 'Koch course, letters, numbers, or type your own' },
          { term: 'KOCH COURSE', text: 'Starts with 2 characters. Adds one as you learn them.' },
          { term: 'CW SPEED', text: 'Words per minute' },
          { term: 'TONE', text: 'Pitch and volume' },
          { term: 'PLAYBACK', text: 'Play once, or repeat' },
          { term: 'HINTS', text: 'Turn the ~ key on or off' },
          { term: 'PADDLE', text: 'Keyer type, levers, connection' },
          { term: 'CALLSIGN', text: 'Your name on the high scores' },
          { term: 'THEME', text: 'Look of the game' },
        ],
      },
    ],
  },
  {
    id: 'registering-your-callsign',
    title: 'REGISTERING YOUR CALLSIGN',
    where: 'Setup · Title screen · Game over',
    blocks: [
      { kind: 'text', text: 'A registered callsign belongs to you alone.' },
      { kind: 'text', text: 'Scores, settings and Koch progress follow it to any computer you sign in on.' },
      { kind: 'text', text: 'Register with either:' },
      { kind: 'list', items: ['a password and an email address', 'a Google account'] },
      { kind: 'text', text: 'Register during setup, from Sign in / Register on the title screen, or from CLAIM IT on the game over screen.' },
      { kind: 'text', text: 'On another computer, choose Sign in / Register on the title screen and sign in.' },
    ],
  },
];
