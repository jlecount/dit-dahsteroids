import { describe, expect, it } from 'vitest';
import {
  MAX_PART_ATTEMPTS,
  MAX_PART_BYTES,
  PlayerApi,
  splitSession,
  type Fetch,
  type TrainingSessionPart,
  type TrainingSessionUpload,
} from '../src/training/playerApi';
import type { StoredAttempt } from '../src/training/history';

interface Call {
  url: string;
  init: RequestInit | undefined;
}

/** A fetch stub that replies with the given response, or rejects when given an Error, and records each call. */
function fakeFetch(reply: Response | Error) {
  const calls: Call[] = [];
  const fetchFn: Fetch = async (url, init) => {
    calls.push({ url, init });
    if (reply instanceof Error) throw reply;
    return reply.clone();
  };
  return { fetchFn, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('PlayerApi.readSettings', () => {
  it('requests the callsign with its slash encoded', async () => {
    const { fetchFn, calls } = fakeFetch(new Response(null, { status: 404 }));

    await new PlayerApi(fetchFn).readSettings('K1ABC/P');

    expect(calls[0]!.url).toBe('./api/players/K1ABC%2FP/settings');
  });

  it('answers none on 404', async () => {
    const { fetchFn } = fakeFetch(new Response(null, { status: 404 }));

    expect(await new PlayerApi(fetchFn).readSettings('K1ABC')).toEqual({ kind: 'none' });
  });

  it('answers offline when the request fails', async () => {
    const { fetchFn } = fakeFetch(new TypeError('Failed to fetch'));

    expect(await new PlayerApi(fetchFn).readSettings('K1ABC')).toEqual({ kind: 'offline' });
  });

  it('answers offline on 503', async () => {
    const { fetchFn } = fakeFetch(new Response(null, { status: 503 }));

    expect(await new PlayerApi(fetchFn).readSettings('K1ABC')).toEqual({ kind: 'offline' });
  });

  it('answers found with the stored record on 200', async () => {
    const { fetchFn } = fakeFetch(json({ config: { wpm: 20 }, themeId: null, updatedAt: 1 }));

    expect(await new PlayerApi(fetchFn).readSettings('K1ABC')).toEqual({
      kind: 'found',
      record: { config: { wpm: 20 }, themeId: null },
    });
  });

  it('throws when a 200 body has no config object', async () => {
    const { fetchFn } = fakeFetch(json({ themeId: null, updatedAt: 1 }));

    await expect(new PlayerApi(fetchFn).readSettings('K1ABC')).rejects.toThrow();
  });

  it('throws on any other status', async () => {
    const { fetchFn } = fakeFetch(new Response(null, { status: 500 }));

    await expect(new PlayerApi(fetchFn).readSettings('K1ABC')).rejects.toThrow('settings read: HTTP 500');
  });
});

describe('PlayerApi.readProgress', () => {
  it('returns the attempts from a 200 body', async () => {
    const { fetchFn } = fakeFetch(json({ attempts: [{ expected: 'K' }] }));

    expect(await new PlayerApi(fetchFn).readProgress('K1ABC')).toHaveLength(1);
  });

  it('throws on 500', async () => {
    const { fetchFn } = fakeFetch(new Response(null, { status: 500 }));

    await expect(new PlayerApi(fetchFn).readProgress('K1ABC')).rejects.toThrow();
  });

  it('throws when attempts is not an array', async () => {
    const { fetchFn } = fakeFetch(json({ attempts: 'none' }));

    await expect(new PlayerApi(fetchFn).readProgress('K1ABC')).rejects.toThrow();
  });
});

describe('PlayerApi.readPersonalBests', () => {
  it('maps playedAt to at', async () => {
    const { fetchFn } = fakeFetch(
      json({ scores: [{ score: 900, playedAt: 5, wpm: 20, hints: 0, name: 'K1ABC' }] }),
    );

    expect(await new PlayerApi(fetchFn).readPersonalBests('K1ABC')).toEqual([
      { score: 900, at: 5, wpm: 20, hints: 0, name: 'K1ABC' },
    ]);
  });

  it('answers null when the request fails', async () => {
    const { fetchFn } = fakeFetch(new TypeError('Failed to fetch'));

    expect(await new PlayerApi(fetchFn).readPersonalBests('K1ABC')).toBeNull();
  });

  it('answers null on a non-200 status', async () => {
    const { fetchFn } = fakeFetch(new Response(null, { status: 500 }));

    expect(await new PlayerApi(fetchFn).readPersonalBests('K1ABC')).toBeNull();
  });
});

describe('PlayerApi writes', () => {
  it('putSettings sends the record as a JSON PUT', async () => {
    const { fetchFn, calls } = fakeFetch(new Response(null, { status: 204 }));
    const record = { config: { wpm: 20 }, themeId: 'amber' };

    const result = await new PlayerApi(fetchFn).putSettings('K1ABC', record);

    expect(result.status).toBe(204);
    expect(calls[0]!.url).toBe('./api/players/K1ABC/settings');
    expect(calls[0]!.init!.method).toBe('PUT');
    expect((calls[0]!.init!.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(calls[0]!.init!.body).toBe(JSON.stringify(record));
  });

  it('postTrainingSession sends the part as a JSON POST and reports its status', async () => {
    const { fetchFn, calls } = fakeFetch(new Response('{"ok":true}', { status: 201 }));
    const part: TrainingSessionPart = {
      meta: { id: 's1', startedAt: 1, mode: 'receive', playback: 'once', wpm: 20, sidetone: 600, pool: ['K'], targeting: 'keyboard' },
      part: 0,
      attempts: [],
    };

    const result = await new PlayerApi(fetchFn).postTrainingSession('K1ABC', part);

    expect(result.status).toBe(201);
    expect(await result.text()).toBe('{"ok":true}');
    expect(calls[0]!.url).toBe('./api/players/K1ABC/training-sessions');
    expect(calls[0]!.init!.method).toBe('POST');
    expect(calls[0]!.init!.body).toBe(JSON.stringify(part));
  });

  it('putSettings rejects when the request fails', async () => {
    const { fetchFn } = fakeFetch(new TypeError('Failed to fetch'));

    await expect(new PlayerApi(fetchFn).putSettings('K1ABC', { config: {}, themeId: null })).rejects.toThrow();
  });

  it('deleteTrainingSessions resolves on 204', async () => {
    const { fetchFn, calls } = fakeFetch(new Response(null, { status: 204 }));

    await new PlayerApi(fetchFn).deleteTrainingSessions('K1ABC');

    expect(calls[0]!.init!.method).toBe('DELETE');
    expect(calls[0]!.url).toBe('./api/players/K1ABC/training-sessions');
  });

  it('deleteTrainingSessions rejects on 500', async () => {
    const { fetchFn } = fakeFetch(new Response(null, { status: 500 }));

    await expect(new PlayerApi(fetchFn).deleteTrainingSessions('K1ABC')).rejects.toThrow();
  });
});

describe('splitSession', () => {
  const meta = { id: 's1', startedAt: 1, mode: 'receive' as const, playback: 'once' as const, wpm: 20, sidetone: 600, pool: ['K'], targeting: 'keyboard' as const };
  const attempt = (typed: string): StoredAttempt => ({
    sessionId: 's1', at: 1, mode: 'receive', wpm: 20,
    time: 5, asteroidId: 1, expected: 'K', typed, correct: true, latency: 1, early: false, heard: 1, hinted: false,
  });
  const upload = (attempts: StoredAttempt[]): TrainingSessionUpload => ({ meta, attempts });

  it('splits 2500 small attempts into parts of 1000, 1000 and 500, numbered from 0', () => {
    const parts = splitSession(upload(Array.from({ length: 2500 }, () => attempt('K'))));

    expect(parts.map((p) => p.part)).toEqual([0, 1, 2]);
    expect(parts.map((p) => p.attempts.length)).toEqual([1000, 1000, 500]);
    expect(parts.every((p) => p.meta.id === 's1')).toBe(true);
  });

  it('keeps every part within the byte limit and keeps the attempts in order', () => {
    const big = 'K'.repeat(100 * 1024);
    const attempts = [attempt(`${big}1`), attempt(`${big}2`), attempt(`${big}3`)];

    const parts = splitSession(upload(attempts));

    for (const p of parts) expect(JSON.stringify(p).length).toBeLessThanOrEqual(MAX_PART_BYTES);
    expect(parts.flatMap((p) => p.attempts)).toEqual(attempts);
  });

  it('keeps every part within the attempt limit', () => {
    const parts = splitSession(upload(Array.from({ length: MAX_PART_ATTEMPTS + 1 }, () => attempt('K'))));

    expect(parts.every((p) => p.attempts.length <= MAX_PART_ATTEMPTS)).toBe(true);
    expect(parts).toHaveLength(2);
  });

  it('returns one part with no attempts for a session without attempts', () => {
    expect(splitSession(upload([]))).toEqual([{ meta, part: 0, attempts: [] }]);
  });

  it('throws when one attempt cannot fit a part on its own', () => {
    expect(() => splitSession(upload([attempt('K'.repeat(MAX_PART_BYTES))]))).toThrow();
  });
});
