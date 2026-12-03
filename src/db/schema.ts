/** DDL. Everything is idempotent (IF NOT EXISTS) so `migrate` is safe to run on every boot. */
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS tenants (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  timezone   TEXT NOT NULL,
  cert_seq   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS admins (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  email        TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id),
  token        TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS courses (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  title     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_courses_tenant_title ON courses(tenant_id, title);

CREATE TABLE IF NOT EXISTS learners (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  name      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_learners_tenant_name ON learners(tenant_id, name);

CREATE TABLE IF NOT EXISTS enrollments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id  TEXT NOT NULL REFERENCES tenants(id),
  course_id  INTEGER NOT NULL REFERENCES courses(id),
  learner_id INTEGER NOT NULL REFERENCES learners(id),
  status     TEXT NOT NULL CHECK (status IN ('COMPLETED', 'IN_PROGRESS')),
  UNIQUE (course_id, learner_id)
);
CREATE INDEX IF NOT EXISTS idx_enrollments_course ON enrollments(tenant_id, course_id, status);

CREATE TABLE IF NOT EXISTS bulk_operations (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id          TEXT NOT NULL REFERENCES tenants(id),
  idempotency_key    TEXT NOT NULL,
  request_hash       TEXT NOT NULL,
  course_id          INTEGER NOT NULL REFERENCES courses(id),
  status             TEXT NOT NULL CHECK (status IN ('COMPLETED', 'FAILED')),
  request_json       TEXT NOT NULL,
  result_json        TEXT,
  created_by_admin_id INTEGER REFERENCES admins(id),
  created_at_utc     TEXT NOT NULL,
  completed_at_utc   TEXT,
  UNIQUE (tenant_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS certificates (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id           TEXT NOT NULL REFERENCES tenants(id),
  serial_number       TEXT NOT NULL,
  course_id           INTEGER NOT NULL REFERENCES courses(id),
  learner_id          INTEGER NOT NULL REFERENCES learners(id),
  status              TEXT NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED')),
  issued_at_utc       TEXT NOT NULL,
  issued_tz           TEXT NOT NULL,
  issued_local_date   TEXT NOT NULL,
  issued_local_dt     TEXT NOT NULL,
  issued_by_admin_id  INTEGER REFERENCES admins(id),
  bulk_operation_id   INTEGER REFERENCES bulk_operations(id),
  revoked_at_utc      TEXT,
  revoked_by_admin_id INTEGER REFERENCES admins(id),
  revoke_reason       TEXT,
  UNIQUE (tenant_id, serial_number)
);
-- At most one ACTIVE certificate per learner per course inside a tenant (guards A2/A4 at the DB level).
CREATE UNIQUE INDEX IF NOT EXISTS uq_certificates_active_per_enrollment
  ON certificates(tenant_id, learner_id, course_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_certificates_sort_issue
  ON certificates(tenant_id, issued_local_date, issued_local_dt, id);
CREATE INDEX IF NOT EXISTS idx_certificates_learner ON certificates(tenant_id, learner_id, course_id, status);
CREATE INDEX IF NOT EXISTS idx_certificates_serial ON certificates(tenant_id, serial_number);

CREATE TABLE IF NOT EXISTS audit_events (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id       TEXT NOT NULL REFERENCES tenants(id),
  certificate_id  INTEGER NOT NULL REFERENCES certificates(id),
  action          TEXT NOT NULL CHECK (action IN ('ISSUED', 'REVOKED')),
  occurred_at_utc TEXT NOT NULL,
  actor_admin_id  INTEGER REFERENCES admins(id),
  details         TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_events_cert ON audit_events(certificate_id, id);
CREATE INDEX IF NOT EXISTS idx_audit_events_tenant_time ON audit_events(tenant_id, occurred_at_utc, id);
`;

export const SCHEMA_VERSION = 1;
