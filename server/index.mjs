import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = resolve(process.env.DB_PATH ?? './data/scores.db');
mkdirSync(dirname(dbPath), { recursive: true });

const server = createApp({
  dbPath,
  distDir: resolve(process.env.DIST_DIR ?? `${root}/dist`),
  trustProxy: process.env.TRUST_PROXY === '1',
});
const port = Number(process.env.PORT ?? 8080);
server.listen(port, process.env.HOST ?? '0.0.0.0', () => console.log(`dit-dahsteroids listening on :${port}, db ${dbPath}`));

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)));
