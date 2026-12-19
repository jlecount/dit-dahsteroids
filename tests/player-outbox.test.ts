import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerSettingsRecord, SendResult, TrainingSessionUpload } from '../src/training/playerApi';
import {
  MemoryPlayerOutboxStore,
  PLAYER_FLUSH_BATCH,
  PlayerOutbox,
  sessionKey,
  settingsKey,
} from '../src/training/playerOutbox';

type Reply = { status: number; body?: string } | 'network';

interface SentWrite {
  kind: 'settings' | 'session';
  callsign: string;
  payload: PlayerSettingsRecord | TrainingSessionUpload;
}

/** An api stub that answers each write with the next scripted reply and records every write it receives. */
function scriptedApi(replies: Reply[]) {
  const sent: SentWrite[] = [];
  const answer = async (): Promise<SendResult> => {
    const reply = replies.shift();
    if (reply === undefined) throw new Error('no scripted reply left');
    if (reply === 'network') throw new TypeError('Failed to fetch');
    return { status: reply.status, text: async () => reply.body ?? '' };
  };
  return {
    sent,
    api: {
      putSettings: async (callsign: string, record: PlayerSettingsRecord) => {
        sent.push({ kind: 'settings', callsign, payload: record });
        return answer();
      },
      postTrainingSession: async (callsign: string, upload: TrainingSessionUpload) => {
        sent.push({ kind: 'session', callsign, payload: upload });
        return answer();
      },
    },
  };
}

/** Each call returns a later time than the last, so queue order follows call order. */
const counterClock = () => {
  let t = 0;
  return () => ++t;
};

const record = (wpm: number): PlayerSettingsRecord => ({ config: { wpm }, themeId: null });

const upload = (id: string, callsign = 'K1ABC'): { callsign: string; upload: TrainingSessionUpload } => ({
  callsign,
  upload: {
    meta: { id, startedAt: 1, mode: 'receive', playback: 'once', wpm: 20, sidetone: 600, pool: ['K'], targeting: 'keyboard' },
    attempts: [],
  },
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('player outbox', () => {
  it('keeps one settings item per callsign and sends the latest record', async () => {
    const store = new MemoryPlayerOutboxStore();
    const { api, sent } = scriptedApi([{ status: 204 }]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());

    await outbox.queueSettings('K1ABC', record(20));
    await outbox.queueSettings('K1ABC', record(31));
    await outbox.flush();

    expect(sent).toEqual([{ kind: 'settings', callsign: 'K1ABC', payload: record(31) }]);
  });

  it('reports a pending settings write until the server accepts it', async () => {
    const store = new MemoryPlayerOutboxStore();
    const { api } = scriptedApi([{ status: 204 }]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());

    await outbox.queueSettings('K1ABC', record(20));
    expect(await outbox.hasPendingSettings('K1ABC')).toBe(true);

    await outbox.flush();
    expect(await outbox.hasPendingSettings('K1ABC')).toBe(false);
  });

  it('keeps the item and ends the flush on 429', async () => {
    const store = new MemoryPlayerOutboxStore();
    const first = upload('s1');
    const second = upload('s2');
    const { api, sent } = scriptedApi([{ status: 429 }]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());
    await outbox.queueSession(first.callsign, first.upload);
    await outbox.queueSession(second.callsign, second.upload);

    await outbox.flush();

    expect(sent).toHaveLength(1);
    expect(await store.has(sessionKey('s1', 0))).toBe(true);
    expect(await store.has(sessionKey('s2', 0))).toBe(true);
  });

  it('removes an item the server rejects with 400 and sends the next one', async () => {
    const store = new MemoryPlayerOutboxStore();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = upload('rejected');
    const second = upload('accepted');
    const { api, sent } = scriptedApi([{ status: 400, body: '{"error":"bad session"}' }, { status: 201 }]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());
    await outbox.queueSession(first.callsign, first.upload);
    await outbox.queueSession(second.callsign, second.upload);

    await outbox.flush();

    expect(sent.map((s) => (s.payload as TrainingSessionUpload).meta.id)).toEqual(['rejected', 'accepted']);
    expect(await store.oldest(10)).toEqual([]);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0]![0])).toContain('bad session');
  });

  it('keeps the item when the network fails and logs a warning', async () => {
    const store = new MemoryPlayerOutboxStore();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const only = upload('s1');
    const { api } = scriptedApi(['network']);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());
    await outbox.queueSession(only.callsign, only.upload);

    await outbox.flush();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(await store.has(sessionKey('s1', 0))).toBe(true);
  });

  it('continues with another pass after a full batch and stops at a kept item', async () => {
    const store = new MemoryPlayerOutboxStore();
    const { api, sent } = scriptedApi([
      ...Array.from({ length: PLAYER_FLUSH_BATCH }, () => ({ status: 201 })),
      { status: 503 },
    ]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());
    for (let i = 0; i <= PLAYER_FLUSH_BATCH; i++) {
      const next = upload(`s${i}`);
      await outbox.queueSession(next.callsign, next.upload);
    }

    await outbox.flush();

    expect(sent).toHaveLength(PLAYER_FLUSH_BATCH + 1);
    expect(await store.has(sessionKey(`s${PLAYER_FLUSH_BATCH}`, 0))).toBe(true);
    expect(await store.has(sessionKey('s0', 0))).toBe(false);
  });

  it('sends a settings write queued while its predecessor was in flight, and not before the predecessor is answered', async () => {
    const store = new MemoryPlayerOutboxStore();
    let release: (reply: SendResult) => void = () => {};
    const sent: PlayerSettingsRecord[] = [];
    const api = {
      putSettings: async (_callsign: string, body: PlayerSettingsRecord) => {
        sent.push(body);
        if (sent.length > 1) return { status: 204, text: async () => '' };
        return new Promise<SendResult>((resolve) => {
          release = resolve;
        });
      },
      postTrainingSession: async () => ({ status: 201, text: async () => '' }),
    };
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());
    await outbox.queueSettings('K1ABC', record(20));

    const flushing = outbox.flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await outbox.queueSettings('K1ABC', record(31));
    expect(sent).toEqual([record(20)]);
    release({ status: 204, text: async () => '' });
    await flushing;

    expect(sent).toEqual([record(20), record(31)]);
    expect(await outbox.hasPendingSettings('K1ABC')).toBe(false);
  });

  it('queues one item per part of a long session, each under its own key', async () => {
    const store = new MemoryPlayerOutboxStore();
    const { api } = scriptedApi([]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());
    const attempts = Array.from({ length: 2500 }, () => ({
      sessionId: 'long', at: 1, mode: 'receive', wpm: 20,
      time: 5, asteroidId: 1, expected: 'K', typed: 'K', correct: true, latency: 1, early: false, heard: 1, hinted: false,
    }));

    await outbox.queueSession('K1ABC', { meta: upload('long').upload.meta, attempts });

    const queued = await store.oldest(10);
    expect(queued.map((item) => item.key)).toEqual([sessionKey('long', 0), sessionKey('long', 1), sessionKey('long', 2)]);
  });

  it('discards only the callsign’s sessions and keeps its settings and other callsigns', async () => {
    const store = new MemoryPlayerOutboxStore();
    const { api } = scriptedApi([]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());
    const mine = upload('s1', 'K1ABC');
    const theirs = upload('s2', 'W1AW');
    await outbox.queueSession(mine.callsign, mine.upload);
    await outbox.queueSession(theirs.callsign, theirs.upload);
    await outbox.queueSettings('K1ABC', record(20));

    await outbox.discardSessionsFor('K1ABC');

    expect(await store.has(sessionKey('s1', 0))).toBe(false);
    expect(await store.has(sessionKey('s2', 0))).toBe(true);
    expect(await store.has(settingsKey('K1ABC'))).toBe(true);
  });

  it('keeps a settings item queued after a send started even when both were queued in the same millisecond', async () => {
    const store = new MemoryPlayerOutboxStore();
    const sent: PlayerSettingsRecord[] = [];
    let releaseFirst!: (r: SendResult) => void;
    const firstReply = new Promise<SendResult>((resolve) => (releaseFirst = resolve));
    const api = {
      putSettings: async (_callsign: string, rec: PlayerSettingsRecord): Promise<SendResult> => {
        sent.push(rec);
        if (sent.length === 1) return firstReply;
        return { status: 503, text: async () => '' };
      },
      postTrainingSession: async (): Promise<SendResult> => ({ status: 204, text: async () => '' }),
    };
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, () => 1000);

    await outbox.queueSettings('K1ABC', record(20));
    const firstFlush = outbox.flush();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await outbox.queueSettings('K1ABC', record(31));
    releaseFirst({ status: 204, text: async () => '' });
    await firstFlush;

    expect(await outbox.hasPendingSettings('K1ABC')).toBe(true);
    await outbox.flush();
    expect(sent).toContainEqual(record(31));
  });

  it('sends a write queued during a flush in the same flush', async () => {
    const store = new MemoryPlayerOutboxStore();
    const sent: PlayerSettingsRecord[] = [];
    let releaseFirst!: (r: SendResult) => void;
    const firstReply = new Promise<SendResult>((resolve) => (releaseFirst = resolve));
    const api = {
      putSettings: async (_callsign: string, rec: PlayerSettingsRecord): Promise<SendResult> => {
        sent.push(rec);
        return sent.length === 1 ? firstReply : { status: 204, text: async () => '' };
      },
      postTrainingSession: async (): Promise<SendResult> => ({ status: 204, text: async () => '' }),
    };
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());

    await outbox.queueSettings('K1ABC', record(20));
    const flush = outbox.flush();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await outbox.queueSession('K1ABC', upload('s1').upload);
    releaseFirst({ status: 204, text: async () => '' });
    await flush;

    expect(sent).toEqual([record(20)]);
    expect(await store.has(sessionKey('s1', 0))).toBe(false);
  });

  it('keeps a session refused with not_signed_in for the account callsign and calls onSignedOut', async () => {
    const store = new MemoryPlayerOutboxStore();
    const first = upload('s1');
    const second = upload('s2');
    const onSignedOut = vi.fn();
    const { api, sent } = scriptedApi([{ status: 403, body: '{"error":"not_signed_in"}' }]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', onSignedOut, counterClock());
    await outbox.queueSession(first.callsign, first.upload);
    await outbox.queueSession(second.callsign, second.upload);

    await outbox.flush();

    expect(sent).toHaveLength(1);
    expect(await store.has(sessionKey('s1', 0))).toBe(true);
    expect(await store.has(sessionKey('s2', 0))).toBe(true);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it('skips kept items of the account callsign and sends another callsign\'s item, even past a full batch of kept items', async () => {
    const store = new MemoryPlayerOutboxStore();
    const onSignedOut = vi.fn();
    const { api, sent } = scriptedApi([{ status: 403, body: '{"error":"not_signed_in"}' }, { status: 201 }]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', onSignedOut, counterClock());
    for (let i = 0; i <= PLAYER_FLUSH_BATCH; i += 1) await outbox.queueSession('K1ABC', upload(`kept-${i}`).upload);
    await outbox.queueSession('W2XYZ', upload('open', 'W2XYZ').upload);

    await outbox.flush();

    expect(sent.map((s) => [s.callsign, (s.payload as TrainingSessionUpload).meta.id])).toEqual([['K1ABC', 'kept-0'], ['W2XYZ', 'open']]);
    expect(await store.has(sessionKey('open', 0))).toBe(false);
    expect(await store.has(sessionKey('kept-1', 0))).toBe(true);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it('drops a session refused with registered_to_another_user', async () => {
    const store = new MemoryPlayerOutboxStore();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = upload('rejected');
    const second = upload('accepted');
    const onSignedOut = vi.fn();
    const { api, sent } = scriptedApi([{ status: 403, body: '{"error":"registered_to_another_user"}' }, { status: 201 }]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', onSignedOut, counterClock());
    await outbox.queueSession(first.callsign, first.upload);
    await outbox.queueSession(second.callsign, second.upload);

    await outbox.flush();

    expect(sent.map((s) => (s.payload as TrainingSessionUpload).meta.id)).toEqual(['rejected', 'accepted']);
    expect(await store.oldest(10)).toEqual([]);
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalledTimes(1);
  });

  it('does not run another pass after a pass that kept an item', async () => {
    const store = new MemoryPlayerOutboxStore();
    const { api, sent } = scriptedApi([{ status: 503 }]);
    const outbox = new PlayerOutbox(store, api, () => 'K1ABC', () => {}, counterClock());

    await outbox.queueSettings('K1ABC', record(20));
    await outbox.flush();

    expect(sent).toHaveLength(1);
    expect(await outbox.hasPendingSettings('K1ABC')).toBe(true);
  });
});
