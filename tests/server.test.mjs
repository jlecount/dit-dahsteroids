import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanName, createApp } from '../server/app.mjs';
import { MAX_NAME_LENGTH, cleanName as clientClean } from '../src/training/highscores.ts';

let server, base;
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dd-'));
  mkdirSync(join(dir, 'dist/assets'), { recursive: true });
  writeFileSync(join(dir, 'dist/index.html'), '<h1>hi</h1>');
  writeFileSync(join(dir, 'dist/assets/a.js'), 'x');
  writeFileSync(join(dir, 'secret.txt'), 'nope');
  server = createApp({ dbPath: join(dir, 'db.sqlite'), distDir: join(dir, 'dist'), trustProxy: true, rateLimitPerMin: 5 });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

const post = (body, ip = '1.1.1.1') => fetch(`${base}/api/scores`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'cf-connecting-ip': ip } });

describe('server', () => {
  it('cleans names exactly like the client', () => {
    expect(MAX_NAME_LENGTH).toBe(12);
    for (const s of ['k1abc/p', 'a b!c', 'x'.repeat(30), '', 'ñ-9']) expect(cleanName(s)).toBe(clientClean(s));
  });
  it('serves index, assets with immutable cache, and refuses traversal', async () => {
    expect(await (await fetch(base)).text()).toBe('<h1>hi</h1>');
    expect((await fetch(`${base}/assets/a.js`)).headers.get('cache-control')).toContain('immutable');
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    const raw = await fetch(`${base}/..%2Fsecret.txt`);
    expect(raw.status).not.toBe(200);
  });
  it('stores, validates and ranks scores', async () => {
    expect((await post({ score: 50, wpm: 15, name: 'k1abc' }, '2.2.2.2')).status).toBe(201);
    expect((await post({ score: 90, wpm: 15 }, '2.2.2.2')).status).toBe(201);
    expect((await post({ score: -1, wpm: 15 }, '5.5.5.5')).status).toBe(400);
    expect((await post({ score: 1.5, wpm: 15 }, '5.5.5.5')).status).toBe(400);
    expect((await post({ score: 10, wpm: 999 }, '5.5.5.5')).status).toBe(400);
    expect((await post('{nope', '6.6.6.6')).status).toBe(400);
    expect((await post(JSON.stringify({ score: 5, wpm: 15, pad: 'x'.repeat(2000) }), '6.6.6.6')).status).toBe(413);
    const rows = await (await fetch(`${base}/api/scores`)).json();
    expect(rows.map((r) => r.score)).toEqual([90, 50]);
    expect(rows[0].name).toBeUndefined();
    expect(rows[1].name).toBe('K1ABC');
  });
  it('rate limits per client address', async () => {
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await post({ score: 1, wpm: 15 }, '3.3.3.3')).status);
    expect(codes.slice(0, 5).every((c) => c === 201)).toBe(true);
    expect(codes[6]).toBe(429);
    expect((await post({ score: 1, wpm: 15 }, '4.4.4.4')).status).toBe(201);
  });
});
