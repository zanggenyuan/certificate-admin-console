/**
 * Generates a large certificate dataset for one tenant (default: 100,000 East certificates).
 *
 *   npm run generate:large                                  # 100,000 rows for tenant "east" in the default DB
 *   npm run generate:large -- --tenant west --count 50000
 *   npm run generate:large -- --db data/large.db            # keep the quick-start dataset untouched
 *   DB_PATH=data/large.db npm start                         # serve the large dataset
 *
 * Demo rows are never modified: the script only appends learners, certificates and audit events,
 * so `npm run db:reset` (or a separate --db file) restores the default quick-start dataset.
 * Rows deliberately share sort keys: the issue instants cycle through 365 days x 4 times of day and
 * the learners through a pool of 400 names, so thousands of rows tie on issueDate and learnerName.
 * Each generated learner is a distinct row (one ACTIVE certificate per learner/course is enforced).
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { many, migrate, one, openDatabase, transaction } from '../src/db/index.ts';
import { isSeeded, seedDemoData } from '../src/db/seed.ts';
import { resolveDbPath } from '../src/lib/paths.ts';
import { toTenantLocal } from '../src/lib/tz.ts';

const { values } = parseArgs({
  options: {
    tenant: { type: 'string', default: 'east' },
    count: { type: 'string', default: '100000' },
    db: { type: 'string' },
  },
});

const count = Number(values.count);
if (!Number.isInteger(count) || count < 1 || count > 5_000_000) {
  throw new Error(`--count must be an integer between 1 and 5000000, got "${values.count}"`);
}
const tenantId = values.tenant ?? 'east';
const LEARNER_NAME_POOL = 400;
const DISTINCT_DAYS = 365;
const SLOTS_PER_DAY = 4;

const dbPath = values.db ? path.resolve(process.cwd(), values.db) : resolveDbPath();
const db = openDatabase(dbPath);
migrate(db);
if (!isSeeded(db)) seedDemoData(db);

const tenant = one<{ id: string; timezone: string }>(db.prepare('SELECT id, timezone FROM tenants WHERE id = ?').get(tenantId));
if (!tenant) {
  const available = many<{ id: string }>(db.prepare('SELECT id FROM tenants ORDER BY id').all()).map((t) => t.id);
  throw new Error(`Unknown tenant "${tenantId}" (available: ${available.join(', ')})`);
}
const admin = one<{ id: number }>(db.prepare('SELECT id FROM admins WHERE tenant_id = ? ORDER BY id LIMIT 1').get(tenant.id));
const courses = many<{ id: number }>(db.prepare('SELECT id FROM courses WHERE tenant_id = ? ORDER BY id').all(tenant.id));
if (!admin || courses.length === 0) throw new Error(`Tenant ${tenantId} has no admin or no courses`);

const started = performance.now();
transaction(db, () => {
  const findLearner = db.prepare('SELECT id FROM learners WHERE tenant_id = ? AND name = ?');
  const insertLearner = db.prepare('INSERT INTO learners (tenant_id, name) VALUES (?, ?) RETURNING id');
  // Distinct learner rows sharing a pool of names: ties on learnerName, one certificate each.
  const learnerIds: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const name = `Bulk Learner ${String((i % LEARNER_NAME_POOL) + 1).padStart(3, '0')}`;
    learnerIds.push(Number(insertLearner.get(tenant.id, name)?.id));
  }
  void findLearner;

  // Reserve the serial range atomically (the script can be run repeatedly without collisions).
  const lastSeq = one<{ cert_seq: number }>(
    db.prepare('UPDATE tenants SET cert_seq = cert_seq + ? WHERE id = ? RETURNING cert_seq').get(count, tenant.id),
  )!.cert_seq;
  const firstSeq = lastSeq - count + 1;
  const serialOf = (seq: number) => `${tenant.id.toUpperCase()}-${String(seq).padStart(6, '0')}`;

  const insertCertificate = db.prepare(
    `INSERT INTO certificates (tenant_id, serial_number, course_id, learner_id, status, issued_at_utc, issued_tz,
                                issued_local_date, issued_local_dt, issued_by_admin_id, bulk_operation_id)
     VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, NULL)`,
  );
  const insertAudit = db.prepare(
    `INSERT INTO audit_events (tenant_id, certificate_id, action, occurred_at_utc, actor_admin_id, details)
     VALUES (?, ?, 'ISSUED', ?, ?, ?)`,
  );

  const base = Date.UTC(2025, 0, 1, 0, 0, 0);
  const localCache = new Map<string, { date: string; dateTime: string }>();
  for (let i = 0; i < count; i += 1) {
    const day = Math.floor(i / SLOTS_PER_DAY) % DISTINCT_DAYS;
    const slot = i % SLOTS_PER_DAY;
    const instant = new Date(base + day * 86_400_000 + slot * 3_600_000);
    const iso = instant.toISOString();
    let local = localCache.get(iso);
    if (!local) {
      local = toTenantLocal(instant, tenant.timezone);
      localCache.set(iso, local);
    }
    const certificateId = Number(
      insertCertificate.run(
        tenant.id, serialOf(firstSeq + i), courses[i % courses.length]!.id, learnerIds[i]!,
        iso, tenant.timezone, local.date, local.dateTime, admin.id,
      ).lastInsertRowid,
    );
    insertAudit.run(tenant.id, certificateId, iso, admin.id, JSON.stringify({ source: 'generate-large' }));
  }
});

const totals = one<{ certificates: number; audit_events: number }>(
  db.prepare(`SELECT (SELECT COUNT(*) FROM certificates WHERE tenant_id = ?) AS certificates,
                     (SELECT COUNT(*) FROM audit_events WHERE tenant_id = ?) AS audit_events`).get(tenant.id, tenant.id),
)!;
console.log(
  `Added ${count.toLocaleString('en-US')} certificates (+ audit events) for tenant "${tenant.id}" in ${((performance.now() - started) / 1000).toFixed(1)}s`,
);
console.log(`Tenant now has ${totals.certificates.toLocaleString('en-US')} certificates and ${totals.audit_events.toLocaleString('en-US')} audit events in ${dbPath}`);
db.close();
