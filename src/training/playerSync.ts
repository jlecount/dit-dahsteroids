import { applyConfigPatch, normalizeConfig, type Config } from '../config';
import type { HistoryStore } from './history';
import type { PlayerApi } from './playerApi';
import type { PlayerOutbox } from './playerOutbox';

/**
 * Rules for reading and writing a callsign's player state: when the server's settings may replace the local ones,
 * and when a local change is queued for upload. The fetch and the queue belong to playerApi.ts and playerOutbox.ts.
 */

export type SettingsRefresh =
  | { kind: 'applied'; config: Config; themeId: string | null }
  | { kind: 'none' }
  | { kind: 'pending' }
  | { kind: 'offline' };

export class PlayerSettingsSync {
  private readonly api: Pick<PlayerApi, 'readSettings'>;
  private readonly outbox: Pick<PlayerOutbox, 'hasPendingSettings' | 'queueSettings' | 'flush'>;

  constructor(
    api: Pick<PlayerApi, 'readSettings'>,
    outbox: Pick<PlayerOutbox, 'hasPendingSettings' | 'queueSettings' | 'flush'>,
  ) {
    this.api = api;
    this.outbox = outbox;
  }

  /**
   * Reads the callsign's stored settings. A settings write queued for the callsign, before or during the read, makes
   * the read `pending`: the local config is then kept and the server's record is ignored.
   */
  async refresh(callsign: string): Promise<SettingsRefresh> {
    if (await this.outbox.hasPendingSettings(callsign)) return { kind: 'pending' };
    const read = await this.api.readSettings(callsign);
    if (await this.outbox.hasPendingSettings(callsign)) return { kind: 'pending' };
    if (read.kind === 'none' || read.kind === 'offline') return read;
    return {
      kind: 'applied',
      config: normalizeConfig(read.record.config),
      themeId: read.record.themeId,
    };
  }

  /** Queues the settings for upload and starts a flush. A failed flush is logged, not thrown. */
  async record(callsign: string, config: Config, themeId: string): Promise<void> {
    await this.outbox.queueSettings(callsign, { config, themeId });
    this.outbox.flush().catch((err: unknown) => console.error('player sync: settings flush failed', err));
  }
}

/**
 * The settings in force after switching to another callsign in Settings. They start from the callsign's stored
 * record when the read applied, else from the local settings. The fields edited in the same Apply (`edits`) and the
 * edited theme (`editedThemeId`, null when the theme was not changed) are applied on top. `changed` is true when
 * anything was edited, which is when the result must be written to the server.
 */
export function settingsAfterCallsignSwitch(
  local: { config: Config; themeId: string },
  refresh: SettingsRefresh,
  edits: Partial<Config>,
  editedThemeId: string | null,
): { config: Config; themeId: string; changed: boolean } {
  const base = refresh.kind === 'applied'
    ? { config: refresh.config, themeId: refresh.themeId ?? local.themeId }
    : local;
  return {
    config: applyConfigPatch(base.config, edits),
    themeId: editedThemeId ?? base.themeId,
    changed: Object.keys(edits).length > 0 || editedThemeId !== null,
  };
}

/** Records whether the local history has been uploaded. */
export interface MigrationMarker {
  isDone(): boolean;
  markDone(): void;
}

const HISTORY_MIGRATED_KEY = 'dit-dahsteroids.history-migrated.v1';

/** The marker kept in localStorage. One marker covers the device, not a callsign. */
export function localStorageMigrationMarker(): MigrationMarker {
  return {
    isDone: () => localStorage.getItem(HISTORY_MIGRATED_KEY) !== null,
    markDone: () => localStorage.setItem(HISTORY_MIGRATED_KEY, '1'),
  };
}

/**
 * Queues every local training session for the callsign, once per marker. The marker is set after the sessions are
 * queued and before the flush starts. A failed flush is logged, not thrown.
 */
export async function migrateLocalHistory(
  callsign: string,
  history: HistoryStore,
  outbox: Pick<PlayerOutbox, 'queueSession' | 'flush'>,
  marker: MigrationMarker,
): Promise<void> {
  if (marker.isDone()) return;
  for (const session of await history.loadSessions()) {
    await outbox.queueSession(callsign, session);
  }
  marker.markDone();
  outbox.flush().catch((err: unknown) => console.error('player sync: history flush failed', err));
}

/**
 * Deletes the callsign's training history on the server, then locally. A rejected server delete propagates and
 * leaves the local history and the marker untouched. The marker is set so a later migration does not re-upload.
 */
export async function clearTrainingHistory(
  callsign: string,
  api: Pick<PlayerApi, 'deleteTrainingSessions'>,
  outbox: Pick<PlayerOutbox, 'discardSessionsFor'>,
  history: HistoryStore,
  marker: MigrationMarker,
): Promise<void> {
  await outbox.discardSessionsFor(callsign);
  await api.deleteTrainingSessions(callsign);
  await history.clear();
  marker.markDone();
}
