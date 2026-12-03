import type { Db } from './index.ts';
import { toTenantLocal } from '../lib/tz.ts';

export type CertificateStatus = 'ACTIVE' | 'REVOKED';

export interface CreateCertificateInput {
  tenantId: string;
  tenantTimezone: string;
  courseId: number;
  learnerId: number;
  issuedAt: Date;
  issuedByAdminId: number | null;
  bulkOperationId?: number | null;
}

export interface CertificateRow {
  id: number;
  tenant_id: string;
  serial_number: string;
  course_id: number;
  learner_id: number;
  status: CertificateStatus;
  issued_at_utc: string;
  issued_tz: string;
  issued_local_date: string;
  issued_local_dt: string;
  issued_by_admin_id: number | null;
  bulk_operation_id: number | null;
  revoked_at_utc: string | null;
  revoked_by_admin_id: number | null;
  revoke_reason: string | null;
}

/**
 * Inserts one ACTIVE certificate with a per-tenant sequential serial number and the
 * tenant-local issue date derived from the UTC instant. Must be called inside a transaction
 * (the serial counter and the row are updated atomically).
 */
export function createCertificate(db: Db, input: CreateCertificateInput): CertificateRow {
  const local = toTenantLocal(input.issuedAt, input.tenantTimezone);
  const seq = db
    .prepare('UPDATE tenants SET cert_seq = cert_seq + 1 WHERE id = ? RETURNING cert_seq')
    .get(input.tenantId) as { cert_seq: number } | undefined;
  if (!seq) throw new Error(`Unknown tenant: ${input.tenantId}`);
  const code = input.tenantId.toUpperCase();
  const serialNumber = `${code}-${String(seq.cert_seq).padStart(6, '0')}`;
  const issuedAtUtc = input.issuedAt.toISOString();
  const inserted = db
    .prepare(
      `INSERT INTO certificates
         (tenant_id, serial_number, course_id, learner_id, status, issued_at_utc, issued_tz,
          issued_local_date, issued_local_dt, issued_by_admin_id, bulk_operation_id)
       VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?)
       RETURNING *`,
    )
    .get(
      input.tenantId,
      serialNumber,
      input.courseId,
      input.learnerId,
      issuedAtUtc,
      input.tenantTimezone,
      local.date,
      local.dateTime,
      input.issuedByAdminId,
      input.bulkOperationId ?? null,
    ) as unknown as CertificateRow;
  return inserted;
}

export interface AuditInput {
  tenantId: string;
  certificateId: number;
  action: 'ISSUED' | 'REVOKED';
  occurredAt: Date;
  actorAdminId: number | null;
  details?: Record<string, unknown> | null;
}

/** Appends one audit event. Must be called in the same transaction as the state change it records. */
export function recordAudit(db: Db, input: AuditInput): void {
  db.prepare(
    `INSERT INTO audit_events (tenant_id, certificate_id, action, occurred_at_utc, actor_admin_id, details)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    input.tenantId,
    input.certificateId,
    input.action,
    input.occurredAt.toISOString(),
    input.actorAdminId,
    input.details ? JSON.stringify(input.details) : null,
  );
}
