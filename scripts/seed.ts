/**
 * Creates (or with --reset re-creates) the SQLite database and loads the demo dataset.
 *   npm run seed            # create + seed if the database does not exist yet
 *   npm run db:reset        # delete the database file and seed again
 *   DB_PATH=data/other.db npm run db:reset
 */
import fs from 'node:fs';
import { migrate, openDatabase } from '../src/db/index.ts';
import { isSeeded, seedDemoData } from '../src/db/seed.ts';
import { resolveDbPath } from '../src/lib/paths.ts';

const reset = process.argv.includes('--reset');
const dbPath = resolveDbPath();

if (reset && fs.existsSync(dbPath)) {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = dbPath + suffix;
    if (fs.existsSync(file)) fs.rmSync(file);
  }
  console.log(`Removed existing database ${dbPath}`);
}

const db = openDatabase(dbPath);
migrate(db);
const alreadySeeded = isSeeded(db);
seedDemoData(db);

const counts = db
  .prepare(
    `SELECT (SELECT COUNT(*) FROM tenants) AS tenants, (SELECT COUNT(*) FROM admins) AS admins,
            (SELECT COUNT(*) FROM courses) AS courses, (SELECT COUNT(*) FROM learners) AS learners,
            (SELECT COUNT(*) FROM enrollments) AS enrollments, (SELECT COUNT(*) FROM certificates) AS certificates,
            (SELECT COUNT(*) FROM audit_events) AS audit_events`,
  )
  .get() as Record<string, number>;

console.log(`${alreadySeeded ? 'Demo data already present' : 'Seeded demo data'} in ${dbPath}`);
for (const [table, count] of Object.entries(counts)) console.log(`  ${table.padEnd(13)} ${count}`);
db.close();
