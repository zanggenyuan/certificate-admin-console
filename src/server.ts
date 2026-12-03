import { buildApp } from './app.ts';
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

const app = buildApp({ db, logger: true });
app.listen({ port: PORT, host: '0.0.0.0' }).then((address) => {
  app.log.info(`API listening on ${address} (db: ${dbPath})`);
});
