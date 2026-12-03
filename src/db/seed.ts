import type { Db } from './index.ts';
import { createCertificate, recordAudit } from './records.ts';
import { transaction } from './index.ts';

/** True when the demo dataset has already been written. */
export function isSeeded(db: Db): boolean {
  const row = db.prepare('SELECT COUNT(*) AS n FROM tenants').get() as { n: number };
  return row.n > 0;
}

const LEARNER_NAMES = [
  'Alex Lee',
  'Priya Nair',
  'Chen Wei',
  'Maria Garcia',
  "Sam O'Connor",
  'Fatima Al-Sayed',
  'Tom Becker',
  'Grace Liu',
  'Omar Haddad',
  'Nina Petrova',
];

export interface SeedOptions {
  /** Overrides "now" so the default dataset is fully deterministic. */
  now?: Date;
}

/**
 * Deterministic demo data required by the assessment brief:
 *  - Tenant East (Australia/Sydney) with admin alice@east.test, Tenant West (Australia/Perth) with bob@west.test.
 *  - Both tenants: course "Safety 101", learner "Alex Lee", completed / incomplete / already-certified enrollments.
 *  - One certificate per tenant issued at 2026-01-10T13:30:00Z (the DST / local-date scenario).
 */
export function seedDemoData(db: Db, options: SeedOptions = {}): void {
  if (isSeeded(db)) return;
  const now = options.now ?? new Date('2026-02-01T06:00:00.000Z');
  const utc = (iso: string) => new Date(iso);

  const tenants = [
    {
      id: 'east', name: 'East', timezone: 'Australia/Sydney',
      admin: { email: 'alice@east.test', displayName: 'Alice', token: 'alice-demo-token' },
    },
    {
      id: 'west', name: 'West', timezone: 'Australia/Perth',
      admin: { email: 'bob@west.test', displayName: 'Bob', token: 'bob-demo-token' },
    },
  ];

  transaction(db, () => {
    for (const tenant of tenants) {
      db.prepare('INSERT INTO tenants (id, name, timezone, cert_seq) VALUES (?, ?, ?, 0)').run(
        tenant.id, tenant.name, tenant.timezone,
      );
      const adminId = Number(db.prepare(
        'INSERT INTO admins (email, display_name, tenant_id, token) VALUES (?, ?, ?, ?) RETURNING id',
      ).get(tenant.admin.email, tenant.admin.displayName, tenant.id, tenant.admin.token)?.id);

      const insertCourse = db.prepare('INSERT INTO courses (tenant_id, title) VALUES (?, ?) RETURNING id');
      const safety = Number(insertCourse.get(tenant.id, 'Safety 101')?.id);
      const forklift = Number(insertCourse.get(tenant.id, 'Forklift Operations')?.id);

      const insertLearner = db.prepare('INSERT INTO learners (tenant_id, name) VALUES (?, ?) RETURNING id');
      const learnerIds = new Map<string, number>();
      for (const name of LEARNER_NAMES) {
        learnerIds.set(name, Number(insertLearner.get(tenant.id, name)?.id));
      }
      const learner = (name: string) => {
        const id = learnerIds.get(name);
        if (id === undefined) throw new Error(`Unknown learner ${name}`);
        return id;
      };

      const insertEnrollment = db.prepare(
        'INSERT INTO enrollments (tenant_id, course_id, learner_id, status) VALUES (?, ?, ?, ?)',
      );
      const enroll = (courseId: number, name: string, status: 'COMPLETED' | 'IN_PROGRESS') =>
        insertEnrollment.run(tenant.id, courseId, learner(name), status);

      // Safety 101: completed (eligible), incomplete, already certified, revoked-then-completed.
      enroll(safety, 'Alex Lee', 'COMPLETED');
      enroll(safety, 'Priya Nair', 'COMPLETED');
      enroll(safety, 'Chen Wei', 'COMPLETED');
      enroll(safety, 'Maria Garcia', 'COMPLETED');
      enroll(safety, 'Tom Becker', 'COMPLETED');
      enroll(safety, 'Grace Liu', 'COMPLETED');
      enroll(safety, "Sam O'Connor", 'IN_PROGRESS');
      enroll(safety, 'Fatima Al-Sayed', 'IN_PROGRESS');
      // Forklift Operations: a second course for filters / bulk issue on another course.
      enroll(forklift, 'Alex Lee', 'COMPLETED');
      enroll(forklift, 'Nina Petrova', 'COMPLETED');
      enroll(forklift, 'Omar Haddad', 'IN_PROGRESS');

      const issue = (courseId: number, name: string, issuedAt: Date) =>
        createCertificate(db, {
          tenantId: tenant.id, tenantTimezone: tenant.timezone, courseId,
          learnerId: learner(name), issuedAt, issuedByAdminId: adminId,
        });
      const auditedIssue = (courseId: number, name: string, issuedAt: Date) => {
        const cert = issue(courseId, name, issuedAt);
        recordAudit(db, {
          tenantId: tenant.id, certificateId: cert.id, action: 'ISSUED',
          occurredAt: issuedAt, actorAdminId: adminId, details: { source: 'demo-seed' },
        });
        return cert;
      };

      // A5 fixtures: same UTC instant in both tenants -> different tenant-local calendar dates.
      auditedIssue(safety, 'Tom Becker', utc('2026-01-10T12:59:00Z')); // East 2026-01-10 23:59 | West 2026-01-10 20:59
      auditedIssue(safety, 'Alex Lee', utc('2026-01-10T13:30:00Z'));   // East 2026-01-11 00:30 | West 2026-01-10 21:30
      auditedIssue(forklift, 'Maria Garcia', utc('2026-01-10T14:30:00Z')); // East 2026-01-11 01:30 | West 2026-01-10 22:30
      auditedIssue(forklift, 'Alex Lee', utc('2026-01-12T01:15:00Z'));

      const revoked = auditedIssue(safety, 'Grace Liu', utc('2025-12-20T02:00:00Z'));
      db.prepare(
        `UPDATE certificates SET status = 'REVOKED', revoked_at_utc = ?, revoked_by_admin_id = ?, revoke_reason = ?
         WHERE id = ?`,
      ).run(utc('2026-01-02T22:10:00Z').toISOString(), adminId, 'Issued in error', revoked.id);
      recordAudit(db, {
        tenantId: tenant.id, certificateId: revoked.id, action: 'REVOKED',
        occurredAt: utc('2026-01-02T22:10:00Z'), actorAdminId: adminId, details: { reason: 'Issued in error' },
      });
    }
    // Touch `now` so the signature stays meaningful for callers that pass it (kept for determinism docs).
    void now;
  });
}
