import fs from 'node:fs';
import path from 'node:path';
import { buildApp } from './app.ts';
import { repoRoot } from './lib/paths.ts';
import { migrate, openDatabase } from './db/index.ts';
import { isSeeded, seedDemoData } from './db/seed.ts';
import { resolveDbPath } from './lib/paths.ts';

const PORT = Number(process.env.PORT ?? 3000);
const dbPath = resolveDbPath();

// One-command startup: the database is created, migrated and seeded with the demo dataset if absent.
const db = openDatabase(dbPath);
migrate(db);
if (!isSeeded(db)) {
  seedDemoData(db);
  console.log(`Seeded demo data into ${dbPath}`);
}

const webDist = path.join(repoRoot, 'web', 'dist');
const serveWeb = fs.existsSync(path.join(webDist, 'index.html'));

const app = await buildApp({ db, logger: true, staticRoot: serveWeb ? webDist : undefined });
if (!serveWeb) app.log.warn('web/dist not found: run "npm run build" (or npm start) to serve the UI; API only.');
const address = await app.listen({ port: PORT, host: '0.0.0.0' });
app.log.info(`Certificate Admin Console listening on ${address} (db: ${dbPath})`);
