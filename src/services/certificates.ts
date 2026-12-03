import type { Db } from '../types/fastify.d.ts';
import { many, one } from '../db/index.ts';
import type { CertificateRow } from '../db/records.ts';
import { ValidationError, parsePositiveInt } from '../lib/http.ts';
import { toTenantLocal } from '../lib/tz.ts';

export const SORT_FIELDS = ['issueDate', 'learnerName', 'serialNumber', 'courseTitle'] as const;
export type SortField = (typeof SORT_FIELDS)[number];
export const CERTIFICATE_STATUSES = ['ACTIVE', 'REVOKED'] as const;
export type CertificateStatus = (typeof CERTIFICATE_STATUSES)[number];
export type SortOrder = 'asc' | 'desc';

export interface ListParams {
  search: string;
  courseId: number | null;
  status: CertificateStatus | null;
  sortBy: SortField;
  order: SortOrder;
  page: number;
  pageSize: number;
}

/**
 * Sort keys. `issueDate` sorts by the tenant-local calendar date stored on the row (not the UTC
 * instant), as required by acceptance scenario A5. `c.id` is always the final tie-breaker so the
 * order is total and deterministic (A6: equal sort keys keep the same relative order).
 */
const SORT_SQL: Record<SortField, readonly string[]> = {
  issueDate: ['c.issued_local_date', 'c.issued_local_dt'],
  learnerName: ['l.name COLLATE NOCASE'],
  serialNumber: ['c.serial_number'],
  courseTitle: ['co.title COLLATE NOCASE'],
};

const JOIN_SQL = `
    FROM certificates c
    JOIN learners l  ON l.id = c.learner_id AND l.tenant_id = c.tenant_id
    JOIN courses co  ON co.id = c.course_id  AND co.tenant_id = c.tenant_id
    LEFT JOIN admins ra ON ra.id = c.revoked_by_admin_id`;

export const SELECT_SQL = `
  SELECT c.*, l.name AS learner_name, co.title AS course_title, ra.email AS revoked_by_email${JOIN_SQL}`;

const COUNT_SQL = `SELECT COUNT(*) AS n${JOIN_SQL}`;

export interface CertificateJoinRow extends CertificateRow {
  learner_name: string;
  course_title: string;
  revoked_by_email: string | null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** Validates the query parameters shared by the list and the CSV export. Throws ValidationError (-> 400). */
export function parseFilterQuery(query: Record<string, unknown>): Omit<ListParams, 'page' | 'pageSize'> {
  const search = asString(query.search)?.trim().slice(0, 200) ?? '';
  const courseId = parsePositiveInt(query.courseId, 'courseId');
  const rawStatus = asString(query.status);
  let status: CertificateStatus | null = null;
  if (rawStatus) {
    if (!(CERTIFICATE_STATUSES as readonly string[]).includes(rawStatus)) {
      throw new ValidationError(`status must be one of ${CERTIFICATE_STATUSES.join(', ')}`, { field: 'status' });
    }
    status = rawStatus as CertificateStatus;
  }
  const rawSort = asString(query.sortBy) ?? 'issueDate';
  if (!(SORT_FIELDS as readonly string[]).includes(rawSort)) {
    throw new ValidationError(`sortBy must be one of ${SORT_FIELDS.join(', ')}`, { field: 'sortBy' });
  }
  const rawOrder = asString(query.order) ?? 'desc';
  if (rawOrder !== 'asc' && rawOrder !== 'desc') {
    throw new ValidationError('order must be asc or desc', { field: 'order' });
  }
  return { search, courseId, status, sortBy: rawSort as SortField, order: rawOrder };
}

export function parseListQuery(query: Record<string, unknown>): ListParams {
  const filter = parseFilterQuery(query);
  const page = parsePositiveInt(query.page, 'page', { min: 1, max: 1_000_000 }) ?? 1;
  const pageSize = parsePositiveInt(query.pageSize, 'pageSize', { min: 1, max: 100 }) ?? 20;
  return { ...filter, page, pageSize };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/** Shared WHERE/ORDER for the list and the CSV export, so both always apply identical search + sort. */
export function certificateFilter(
  params: Omit<ListParams, 'page' | 'pageSize'>,
  tenantId: string,
): { whereSql: string; orderSql: string; params: (string | number)[] } {
  // The tenant predicate is always first and can never be removed by user input.
  const clauses: string[] = ['c.tenant_id = ?'];
  const values: (string | number)[] = [tenantId];
  if (params.search) {
    const like = `%${escapeLike(params.search)}%`;
    clauses.push("(l.name LIKE ? ESCAPE '\\' OR c.serial_number LIKE ? ESCAPE '\\')");
    values.push(like, like);
  }
  if (params.courseId !== null) {
    clauses.push('c.course_id = ?');
    values.push(params.courseId);
  }
  if (params.status !== null) {
    clauses.push('c.status = ?');
    values.push(params.status);
  }
  // The direction must be applied to EVERY column of a multi-column key (issueDate has two).
  const direction = params.order === 'asc' ? 'ASC' : 'DESC';
  const orderSql = [...SORT_SQL[params.sortBy].map((column) => `${column} ${direction}`), 'c.id ASC'].join(', ');
  return { whereSql: clauses.join(' AND '), orderSql, params: values };
}

export interface SerializedCertificate {
  id: number;
  serialNumber: string;
  status: CertificateStatus;
  issuedAtUtc: string;
  issuedLocalDate: string;
  issuedLocalTime: string;
  issuedLocalDateTime: string;
  timezone: string;
  course: { id: number; title: string };
  learner: { id: number; name: string };
  revokedAtUtc: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

export function serializeCertificate(row: CertificateJoinRow): SerializedCertificate {
  return {
    id: row.id,
    serialNumber: row.serial_number,
    status: row.status,
    issuedAtUtc: row.issued_at_utc,
    issuedLocalDate: row.issued_local_date,
    issuedLocalTime: row.issued_local_dt.slice(11, 16),
    issuedLocalDateTime: row.issued_local_dt,
    timezone: row.issued_tz,
    course: { id: row.course_id, title: row.course_title },
    learner: { id: row.learner_id, name: row.learner_name },
    revokedAtUtc: row.revoked_at_utc,
    revokedBy: row.revoked_by_email,
    revokeReason: row.revoke_reason,
  };
}

export function listCertificates(db: Db, tenantId: string, params: ListParams): { items: CertificateJoinRow[]; totalItems: number } {
  const { whereSql, orderSql, params: values } = certificateFilter(params, tenantId);
  const total = one<{ n: number }>(db.prepare(`${COUNT_SQL} WHERE ${whereSql}`).get(...values));
  const items = many<CertificateJoinRow>(
    db
      .prepare(`${SELECT_SQL} WHERE ${whereSql} ORDER BY ${orderSql} LIMIT ? OFFSET ?`)
      .all(...values, params.pageSize, (params.page - 1) * params.pageSize),
  );
  return { items, totalItems: total?.n ?? 0 };
}

/** Certificate by id, restricted to the actor's tenant. Undefined for unknown AND cross-tenant ids. */
export function getCertificate(db: Db, tenantId: string, id: number): CertificateJoinRow | undefined {
  return one<CertificateJoinRow>(db.prepare(`${SELECT_SQL} WHERE c.tenant_id = ? AND c.id = ?`).get(tenantId, id));
}

export interface AuditEventRow {
  id: number;
  action: 'ISSUED' | 'REVOKED';
  occurred_at_utc: string;
  actor_email: string | null;
  details: string | null;
}

export interface SerializedAuditEvent {
  id: number;
  action: 'ISSUED' | 'REVOKED';
  occurredAtUtc: string;
  occurredLocalDateTime: string;
  actorEmail: string | null;
  details: Record<string, unknown> | null;
}

/** Chronological audit trail of one certificate (tenant-scoped). */
export function listAuditEvents(db: Db, tenantId: string, certificateId: number, timezone: string): SerializedAuditEvent[] {
  const rows = many<AuditEventRow>(
    db
      .prepare(
        `SELECT e.id, e.action, e.occurred_at_utc, a.email AS actor_email, e.details
           FROM audit_events e LEFT JOIN admins a ON a.id = e.actor_admin_id
          WHERE e.tenant_id = ? AND e.certificate_id = ?
          ORDER BY e.id`,
      )
      .all(tenantId, certificateId),
  );
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    occurredAtUtc: row.occurred_at_utc,
    occurredLocalDateTime: toTenantLocal(row.occurred_at_utc, timezone).dateTime,
    actorEmail: row.actor_email,
    details: row.details ? (JSON.parse(row.details) as Record<string, unknown>) : null,
  }));
}
