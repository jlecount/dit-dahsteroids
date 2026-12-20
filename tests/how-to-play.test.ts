import { describe, expect, it } from 'vitest';
import { HOW_TO_PLAY_INTRO, HOW_TO_PLAY_SECTIONS } from '../src/ui/howToPlayContent';

describe('How To Play content', () => {
  it('lists the sections in order with their titles', () => {
    expect(HOW_TO_PLAY_SECTIONS.map((s) => s.id)).toEqual(['modes', 'controls', 'bonuses', 'scoring', 'difficulty', 'progress', 'config', 'registering-your-callsign']);
    expect(HOW_TO_PLAY_SECTIONS.map((s) => s.title)).toEqual(['GAME MODES', 'CONTROLS', 'BONUSES', 'SCORING', 'DIFFICULTY', 'PROGRESS', 'CONFIGURATION', 'REGISTERING YOUR CALLSIGN']);
  });

  it('gives the controls section one keyed row per key', () => {
    const controls = HOW_TO_PLAY_SECTIONS.find((s) => s.id === 'controls');
    expect(controls?.blocks).toEqual([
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
    ]);
  });

  it('explains registering a callsign without calling it a username', () => {
    const section = HOW_TO_PLAY_SECTIONS.find((s) => s.id === 'registering-your-callsign');
    const text = JSON.stringify(section?.blocks ?? []);
    expect(text).toMatch(/callsign/i);
    expect(text).not.toMatch(/username/i);
  });

  it('says where registration is offered: setup, the title screen sign-in, and game over', () => {
    const section = HOW_TO_PLAY_SECTIONS.find((s) => s.id === 'registering-your-callsign');
    const texts = (section?.blocks ?? []).flatMap((b) => (b.kind === 'text' ? [b.text] : []));
    const registrationPlaces = texts.find((t) => /setup/i.test(t));
    expect(registrationPlaces).toContain('Sign in / Register');
    expect(registrationPlaces).toContain('CLAIM IT');
    expect(registrationPlaces).toMatch(/setup/i);
    expect(registrationPlaces).toMatch(/title screen/i);
    expect(registrationPlaces).toMatch(/game over/i);
  });

  it('opens the intro with three lines, the first being the ship briefing', () => {
    expect(HOW_TO_PLAY_INTRO).toHaveLength(3);
    expect(HOW_TO_PLAY_INTRO[0]).toBe('Your ship has lost navigational control in the middle of an asteroid field.');
  });
});
