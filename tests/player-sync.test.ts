import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../src/config';
import { MemoryHistoryStore, toStored, type SessionMeta } from '../src/training/history';
import type { Attempt } from '../src/training/log';
import type { SettingsRead } from '../src/training/playerApi';
import { MemoryPlayerOutboxStore, PlayerOutbox } from '../src/training/playerOutbox';
import {
  PlayerSettingsSync,
  clearTrainingHistory,
  migrateLocalHistory,
  settingsAfterCallsignSwitch,
  type MigrationMarker,
} from '../src/training/playerSync';

/** A local history holding one session per id, each with one attempt. */
async function historyWithSessions(ids: string[]): Promise<MemoryHistoryStore> {
  const history = new MemoryHistoryStore();
  for (const id of ids) {
    const meta: SessionMeta = {
      id, startedAt: 1_000, mode: 'receive', playback: 'once', wpm: 20, sidetone: 600, pool: ['K'], targeting: 'keyboard',
    };
    const attempt: Attempt = {
      time: 5, asteroidId: 1, expected: 'K', typed: 'K', correct: true, latency: 1, early: false, heard: 1, hinted: false,
    };
    await history.saveSession(meta, toStored(meta, [attempt]));
  }
  return history;
}

function memoryMarker(): MigrationMarker & { isDone(): boolean } {
  let done = false;
  return { isDone: () => done, markDone: () => { done = true; } };
}

/** An outbox whose sends never settle, so every queued settings write stays queued. */
function stalledOutbox() {
  const api = {
    putSettings: () => new Promise<never>(() => {}),
    postTrainingSession: () => new Promise<never>(() => {}),
  };
  return new PlayerOutbox(new MemoryPlayerOutboxStore(), api, () => '', () => {}, () => 1);
}

/** An outbox whose sends are accepted at once, so nothing stays queued. */
function acceptingOutbox() {
  const api = {
    putSettings: async () => ({ status: 204, text: async () => '' }),
    postTrainingSession: async () => ({ status: 201, text: async () => '' }),
  };
  return new PlayerOutbox(new MemoryPlayerOutboxStore(), api, () => '', () => {}, () => 1);
}

const readsAs = (read: SettingsRead) => ({
  readSettings: vi.fn(async (_callsign: string) => read),
});

describe('PlayerSettingsSync.refresh', () => {
  it('applies a stored record through normalizeConfig, keeping defaults for missing fields', async () => {
    const api = readsAs({ kind: 'found', record: { config: { wpm: 31 }, themeId: 'amber' } });
    const sync = new PlayerSettingsSync(api, acceptingOutbox());

    const result = await sync.refresh('K1ABC');

    expect(result.kind).toBe('applied');
    if (result.kind !== 'applied') throw new Error('expected applied');
    expect(result.config.wpm).toBe(31);
    expect(result.themeId).toBe('amber');
    const { wpm: _storedWpm, ...restOfConfig } = result.config;
    const { wpm: _defaultWpm, ...defaultRest } = DEFAULT_CONFIG;
    expect(restOfConfig).toEqual(defaultRest);
  });

  it('passes none through', async () => {
    const sync = new PlayerSettingsSync(readsAs({ kind: 'none' }), acceptingOutbox());

    expect(await sync.refresh('K1ABC')).toEqual({ kind: 'none' });
  });

  it('passes offline through', async () => {
    const sync = new PlayerSettingsSync(readsAs({ kind: 'offline' }), acceptingOutbox());

    expect(await sync.refresh('K1ABC')).toEqual({ kind: 'offline' });
  });

  it('answers pending without reading while a settings write is queued', async () => {
    const api = readsAs({ kind: 'none' });
    const sync = new PlayerSettingsSync(api, stalledOutbox());
    await sync.record('K1ABC', DEFAULT_CONFIG, 'amber');

    expect(await sync.refresh('K1ABC')).toEqual({ kind: 'pending' });
    expect(api.readSettings).not.toHaveBeenCalled();
  });

  it('answers pending when a write is queued while the read is in flight', async () => {
    const outbox = stalledOutbox();
    let sync: PlayerSettingsSync;
    const api = {
      readSettings: vi.fn(async (): Promise<SettingsRead> => {
        await sync.record('K1ABC', DEFAULT_CONFIG, 'amber');
        return { kind: 'found', record: { config: { wpm: 12 }, themeId: null } };
      }),
    };
    sync = new PlayerSettingsSync(api, outbox);

    expect(await sync.refresh('K1ABC')).toEqual({ kind: 'pending' });
  });
});

describe('PlayerSettingsSync.record', () => {
  it('queues the record for the callsign and resolves without waiting for the send', async () => {
    const outbox = stalledOutbox();
    const sync = new PlayerSettingsSync(readsAs({ kind: 'none' }), outbox);

    await sync.record('K1ABC', DEFAULT_CONFIG, 'amber');

    expect(await outbox.hasPendingSettings('K1ABC')).toBe(true);
  });
});

describe('migrateLocalHistory', () => {
  it('queues every local session once and marks the migration done', async () => {
    const history = await historyWithSessions(['s1', 's2']);
    const outbox = stalledOutbox();
    const queued = vi.spyOn(outbox, 'queueSession');
    const marker = memoryMarker();

    await migrateLocalHistory('K1ABC', history, outbox, marker);

    expect(queued).toHaveBeenCalledTimes(2);
    expect(await outbox.hasPendingSettings('K1ABC')).toBe(false);
    expect(marker.isDone()).toBe(true);

    await migrateLocalHistory('K1ABC', history, outbox, marker);
    expect(queued).toHaveBeenCalledTimes(2);
  });
});

describe('clearTrainingHistory', () => {
  it('leaves local history and the marker untouched when the server delete rejects', async () => {
    const history = await historyWithSessions(['s1', 's2']);
    const marker = memoryMarker();
    const api = { deleteTrainingSessions: vi.fn(async () => { throw new Error('HTTP 500'); }) };

    await expect(clearTrainingHistory('K1ABC', api, stalledOutbox(), history, marker)).rejects.toThrow('HTTP 500');

    expect(await history.loadAttempts()).toHaveLength(2);
    expect(marker.isDone()).toBe(false);
  });

  it('clears local history and marks the migration done once the server delete succeeds', async () => {
    const history = await historyWithSessions(['s1', 's2']);
    const marker = memoryMarker();
    const api = { deleteTrainingSessions: vi.fn(async () => {}) };

    await clearTrainingHistory('K1ABC', api, stalledOutbox(), history, marker);

    expect(api.deleteTrainingSessions).toHaveBeenCalledWith('K1ABC');
    expect(await history.loadAttempts()).toEqual([]);
    expect(marker.isDone()).toBe(true);
  });
});

describe('settingsAfterCallsignSwitch', () => {
  const local = { config: { ...DEFAULT_CONFIG, wpm: 18 }, themeId: 'green' };
  const applied = { kind: 'applied' as const, config: { ...DEFAULT_CONFIG, wpm: 31, sidetone: 700 }, themeId: 'amber' };

  it('takes the stored record and keeps the fields edited in the same Apply', () => {
    const result = settingsAfterCallsignSwitch(local, applied, { wpm: 22 }, null);
    expect(result.config.wpm).toBe(22);
    expect(result.config.sidetone).toBe(700);
    expect(result.themeId).toBe('amber');
    expect(result.changed).toBe(true);
  });

  it('uses the edited theme over the stored one', () => {
    const result = settingsAfterCallsignSwitch(local, applied, {}, 'blue');
    expect(result.themeId).toBe('blue');
    expect(result.changed).toBe(true);
  });

  it('reports no change when nothing was edited', () => {
    const result = settingsAfterCallsignSwitch(local, applied, {}, null);
    expect(result.config).toEqual(applied.config);
    expect(result.changed).toBe(false);
  });

  it('keeps the local theme when the stored record has none', () => {
    const result = settingsAfterCallsignSwitch(local, { ...applied, themeId: null }, {}, null);
    expect(result.themeId).toBe('green');
  });

  it.each([{ kind: 'none' }, { kind: 'offline' }, { kind: 'pending' }] as const)(
    'starts from the local settings on $kind',
    (refresh) => {
      const result = settingsAfterCallsignSwitch(local, refresh, { sidetone: 650 }, null);
      expect(result.config).toEqual({ ...local.config, sidetone: 650 });
      expect(result.themeId).toBe('green');
      expect(result.changed).toBe(true);
    },
  );
});
