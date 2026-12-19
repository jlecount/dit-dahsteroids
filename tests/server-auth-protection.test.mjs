import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { accessDecision } from '../server/playerState.mjs';
import { fakeAuth } from './fixtures/authOptions.mjs';
import { chunksFor, postChunkAt, readRows, startServer, stopServer, tempDbPath } from './fixtures/serverHarness.mjs';
import { sampleGameRecord } from './fixtures/gameRecord.ts';

const JSON_TYPE = { 'Content-Type': 'application/json' };
const EARLY_MS = 1000;
const cookieOf = (res) => res.headers.get('set-cookie').split(';')[0];

describe('accessDecision', () => {
  const owned = { registeredAt: EARLY_MS, callsign: 'K1ABC' };
  it('allows an unregistered callsign with or without a session', () => {
    expect(accessDecision({ registeredAt: null, sessionUsername: null, callsign: 'K1ABC' })).toBe('allow');
    expect(accessDecision({ registeredAt: null, sessionUsername: 'W1AW', callsign: 'K1ABC' })).toBe('allow');
  });
  it('allows the owner of a registered callsign', () => {
    expect(accessDecision({ ...owned, sessionUsername: 'K1ABC' })).toBe('allow');
  });
  it('refuses a registered callsign without a session as not_signed_in', () => {
    expect(accessDecision({ ...owned, sessionUsername: null })).toBe('not_signed_in');
  });
  it('refuses a registered callsign to another user', () => {
    expect(accessDecision({ ...owned, sessionUsername: 'W1AW' })).toBe('registered_to_another_user');
  });
});

describe('server: write and read protection', () => {
  let dbPath, server, base, clock, ipCounter;

  beforeEach(async () => {
    dbPath = tempDbPath();
    clock = { nowMs: EARLY_MS };
    ipCounter = 0;
    ({ server, base } = await startServer(dbPath, { auth: fakeAuth({ now: () => clock.nowMs }) }));
  });
  afterEach(() => stopServer(server));

  // Each request uses its own client address so the per-address chunk and write limits never apply.
  const nextIp = () => {
    ipCounter += 1;
    return `10.1.${Math.floor(ipCounter / 256)}.${ipCounter % 256}`;
  };
  const register = (callsign, email) => fetch(`${base}/api/auth/register`, {
    method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ callsign, password: 'correct horse', email }),
  });
  const registerCookie = async (callsign, email) => cookieOf(await register(callsign, email));
  const withCookie = (cookie) => (cookie ? { cookie } : {});

  const putSettings = (callsign, cookie) => fetch(`${base}/api/players/${callsign}/settings`, {
    method: 'PUT', headers: { ...JSON_TYPE, ...withCookie(cookie) }, body: JSON.stringify({ config: { wpm: 20 }, themeId: null }),
  });
  const getSettings = (callsign, cookie) => fetch(`${base}/api/players/${callsign}/settings`, { headers: withCookie(cookie) });
  const postSession = (callsign, cookie) => fetch(`${base}/api/players/${callsign}/training-sessions`, {
    method: 'POST', headers: { ...JSON_TYPE, ...withCookie(cookie) },
    body: JSON.stringify({ meta: { id: 's1', startedAt: 1000 }, part: 0, attempts: [{ expected: 'K' }] }),
  });
  const deleteSessions = (callsign, cookie) => fetch(`${base}/api/players/${callsign}/training-sessions`, {
    method: 'DELETE', headers: withCookie(cookie),
  });
  const getProgress = (callsign, cookie) => fetch(`${base}/api/players/${callsign}/progress`, { headers: withCookie(cookie) });
  const getPersonalBests = (callsign) => fetch(`${base}/api/players/${callsign}/personal-bests`);

  const postChunk = (chunk, cookie) => postChunkAt(base, nextIp(), chunk, Date.now(), withCookie(cookie));
  const gameRows = () => readRows(dbPath, 'SELECT game_id FROM game_chunks');

  describe('player settings and training sessions for a registered callsign', () => {
    beforeEach(async () => {
      await registerCookie('K1ABC', 'op@example.com');
    });

    it('answers 403 not_signed_in to a settings PUT without a cookie', async () => {
      const res = await putSettings('K1ABC');
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'not_signed_in' });
    });

    it('answers 403 registered_to_another_user to a settings PUT with another user\u2019s cookie', async () => {
      const otherCookie = await registerCookie('W1AW', 'other@example.com');
      const res = await putSettings('K1ABC', otherCookie);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'registered_to_another_user' });
    });

    it('answers 204 to a settings PUT with the owner\u2019s cookie', async () => {
      const ownerCookie = await signInCookie('K1ABC');
      expect((await putSettings('K1ABC', ownerCookie)).status).toBe(204);
    });

    it('answers 403 to a training-session POST without a cookie and stores nothing', async () => {
      const res = await postSession('K1ABC');
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'not_signed_in' });
      expect(readRows(dbPath, 'SELECT COUNT(*) AS n FROM training_sessions')).toEqual([{ n: 0 }]);
    });

    it('answers 404 to settings and progress GET without the owner, and 200 to personal-bests', async () => {
      const ownerCookie = await signInCookie('K1ABC');
      await putSettings('K1ABC', ownerCookie);
      expect((await getSettings('K1ABC')).status).toBe(404);
      expect(await (await getSettings('K1ABC')).json()).toEqual({ error: 'not found' });
      expect((await getProgress('K1ABC')).status).toBe(404);
      expect(await (await getProgress('K1ABC')).json()).toEqual({ error: 'not found' });
      expect((await getSettings('K1ABC', ownerCookie)).status).toBe(200);
      expect((await getPersonalBests('K1ABC')).status).toBe(200);
    });

    it('answers 404 to settings GET with another user\u2019s cookie', async () => {
      const ownerCookie = await signInCookie('K1ABC');
      await putSettings('K1ABC', ownerCookie);
      const otherCookie = await registerCookie('W1AW', 'other@example.com');
      expect((await getSettings('K1ABC', otherCookie)).status).toBe(404);
    });
  });

  it('lets an unregistered callsign be written and cleared without a cookie', async () => {
    expect((await putSettings('K1ABC')).status).toBe(204);
    expect((await postSession('K1ABC')).status).toBe(201);
    expect((await deleteSessions('K1ABC')).status).toBe(204);
    expect((await getSettings('K1ABC')).status).toBe(200);
  });

  describe('game chunks', () => {
    it('answers 403 to a chunk for a registered callsign without a cookie and stores nothing', async () => {
      await registerCookie('K1ABC', 'op@example.com');
      const [start] = chunksFor(sampleGameRecord(), { name: 'K1ABC' });
      const res = await postChunk(start);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'not_signed_in' });
      expect(gameRows()).toEqual([]);
    });

    it('answers 403 registered_to_another_user to a chunk for another user\u2019s callsign', async () => {
      await registerCookie('K1ABC', 'op@example.com');
      const otherCookie = await registerCookie('W1AW', 'other@example.com');
      const [start] = chunksFor(sampleGameRecord(), { name: 'K1ABC' });
      const res = await postChunk(start, otherCookie);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'registered_to_another_user' });
      expect(gameRows()).toEqual([]);
    });

    it('accepts every chunk of a game for the owner\u2019s signed-in cookie', async () => {
      const ownerCookie = await registerCookie('K1ABC', 'op@example.com');
      for (const chunk of chunksFor(sampleGameRecord(), { name: 'K1ABC' })) {
        expect((await postChunk(chunk, ownerCookie)).status).toBe(201);
      }
    });

    it('lets a game started before its callsign was registered finish without a session', async () => {
      const gameChunks = chunksFor(sampleGameRecord(), { name: 'K1ABC' });
      expect((await postChunk(gameChunks[0])).status).toBe(201);
      // Registration is dated after the first chunk's receipt time, so the game was unregistered when it started.
      clock.nowMs = Date.now() + 60_000;
      await registerCookie('K1ABC', 'op@example.com');
      for (const chunk of gameChunks.slice(1)) expect((await postChunk(chunk)).status).toBe(201);
      expect(readRows(dbPath, "SELECT state FROM games WHERE name = 'K1ABC'")).toEqual([{ state: 'finished' }]);
    });

    it('keeps scores posted before registration on the board under the callsign', async () => {
      for (const chunk of chunksFor(sampleGameRecord(), { name: 'K1ABC' })) expect((await postChunk(chunk)).status).toBe(201);
      await registerCookie('K1ABC', 'op@example.com');
      const { scores } = await (await getPersonalBests('K1ABC')).json();
      expect(scores).toHaveLength(1);
      expect(scores[0].name).toBe('K1ABC');
    });
  });

  // Signs the callsign's account in with its password and returns the session cookie.
  async function signInCookie(callsign) {
    const res = await fetch(`${base}/api/auth/sign-in`, {
      method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ username: callsign, password: 'correct horse' }),
    });
    return cookieOf(res);
  }
});
