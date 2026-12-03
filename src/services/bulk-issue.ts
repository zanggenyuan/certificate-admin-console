import { createHash } from 'node:crypto';
import type { ActorContext, Db } from '../types/fastify.d.ts';
import { many, one, transaction } from '../db/index.ts';
import { createCertificate, recordAudit } from '../db/records.ts';

export interface BulkIssueRequest {
  courseId: number;
}

export type SkipReason = 'not_completed' | 'already_certified';

export interface LearnerOutcome {
  learnerId: number;
  learnerName: string;
  outcome: 'issued' | 'skipped' | 'failed';
  reason?: SkipReason;
  certificateId?: number;
  serialNumber?: string;
  error?: string;
}

export interface OperationRow {
  id: number;
  tenant_id: string;
  idempotency_key: string;
  request_hash: string;
  course_id: number;
  status: 'COMPLETED' | 'FAILED';
  request_json: string;
  result_json: string | null;
  created_by_admin_id: number | null;
  created_at_utc: string;
  completed_at_utc: string | null;
}

export interface BulkIssueResponse {
  operation: {
    id: number;
    idempotencyKey: string;
    courseId: number;
    status: 'COMPLETED' | 'FAILED';
    replayed: boolean;
    createdAt: string;
    completedAt: string | null;
  };
  summary: { issued: number; skipped: number; failed: number; total: number };
  outcomes: LearnerOutcome[];
}

export type BulkIssueResult =
  | { status: 409 | 404; body: { error: string; message: string } }
  | { status: 201 | 200; body: BulkIssueResponse };

/** Hash of the canonical request payload: the same key with a different payload is a conflict (A3). */
export function requestHash(payload: BulkIssueRequest): string {
  return createHash('sha256').update(JSON.stringify({ courseId: payload.courseId })).digest('hex');
}

interface EnrollmentRow {
  learner_id: number;
  learner_name: string;
  status: string;
  active_cert_id: number | null;
  active_serial: string | null;
}

export type Eligibility = 'eligible' | 'already_certified' | 'not_completed';

/** The single eligibility rule shared by the dry-run preview and the real bulk issue. */
export function eligibilityOf(enrollment: Pick<EnrollmentRow, 'status' | 'active_cert_id'>): Eligibility {
  if (enrollment.status !== 'COMPLETED') return 'not_completed';
  if (enrollment.active_cert_id !== null) return 'already_certified';
  return 'eligible';
}

// Every enrollment of the course with the learner's ACTIVE certificate for that course (if any).
const ENROLLMENTS_SQL = `
  SELECT l.id AS learner_id, l.name AS learner_name, e.status,
         c.id AS active_cert_id, c.serial_number AS active_serial
    FROM enrollments e
    JOIN learners l ON l.id = e.learner_id AND l.tenant_id = e.tenant_id
    LEFT JOIN certificates c ON c.tenant_id = e.tenant_id AND c.learner_id = e.learner_id
                            AND c.course_id = e.course_id AND c.status = 'ACTIVE'
   WHERE e.tenant_id = ? AND e.course_id = ?
   ORDER BY l.name COLLATE NOCASE, l.id`;

function toResponse(operation: OperationRow, replayed: boolean): BulkIssueResponse {
  const result = operation.result_json
    ? (JSON.parse(operation.result_json) as { summary: BulkIssueResponse['summary']; outcomes: LearnerOutcome[] })
    : { summary: { issued: 0, skipped: 0, failed: 0, total: 0 }, outcomes: [] };
  return {
    operation: {
      id: operation.id,
      idempotencyKey: operation.idempotency_key,
      courseId: operation.course_id,
      status: operation.status,
      replayed,
      createdAt: operation.created_at_utc,
      completedAt: operation.completed_at_utc,
    },
    summary: result.summary,
    outcomes: result.outcomes,
  };
}

/**
 * Bulk issue for one course, idempotent per (tenant, idempotency key).
 *
 * Everything happens inside ONE BEGIN IMMEDIATE transaction:
 *  - key known + same payload  -> return the stored outcome (200, replayed)   [A2]
 *  - key known + other payload -> 409, nothing executed, first result kept   [A3]
 *  - course not in tenant      -> 404, no certificates, no audit events      [A1]
 *  - otherwise                 -> issue + audit per eligible learner, store the outcome (201)
 * Because the check-then-execute is atomic and writers serialize on the write lock, sequential and
 * concurrent retries of the same key all observe the single logical operation.
 */
export function bulkIssue(db: Db, actor: ActorContext, payload: BulkIssueRequest, idempotencyKey: string): BulkIssueResult {
  const hash = requestHash(payload);
  const outcome = transaction(db, () => {
    const existing = one<OperationRow>(
      db.prepare('SELECT * FROM bulk_operations WHERE tenant_id = ? AND idempotency_key = ?').get(actor.tenantId, idempotencyKey),
    );
    if (existing) {
      if (existing.request_hash !== hash) return { kind: 'conflict' } as const;
      return { kind: 'replay', operation: existing } as const;
    }
    const course = one<{ id: number; title: string }>(
      db.prepare('SELECT id, title FROM courses WHERE id = ? AND tenant_id = ?').get(payload.courseId, actor.tenantId),
    );
    if (!course) return { kind: 'not_found' } as const;

    const startedAt = new Date();
    const operationId = Number(
      db
        .prepare(
          `INSERT INTO bulk_operations (tenant_id, idempotency_key, request_hash, course_id, status, request_json, created_by_admin_id, created_at_utc)
           VALUES (?, ?, ?, ?, 'COMPLETED', ?, ?, ?) RETURNING id`,
        )
        .get(actor.tenantId, idempotencyKey, hash, course.id, JSON.stringify(payload), actor.adminId, startedAt.toISOString())?.id,
    );

    const enrollments = many<EnrollmentRow>(db.prepare(ENROLLMENTS_SQL).all(actor.tenantId, course.id));
    const outcomes: LearnerOutcome[] = [];
    for (const enrollment of enrollments) {
      const base = { learnerId: enrollment.learner_id, learnerName: enrollment.learner_name };
      const eligibility = eligibilityOf(enrollment);
      if (eligibility === 'not_completed') {
        outcomes.push({ ...base, outcome: 'skipped', reason: 'not_completed' });
        continue;
      }
      if (eligibility === 'already_certified') {
        outcomes.push({ ...base, outcome: 'skipped', reason: 'already_certified', certificateId: enrollment.active_cert_id!, serialNumber: enrollment.active_serial ?? undefined });
        continue;
      }
      try {
        // A savepoint isolates one learner's failure from the rest of the batch.
        db.exec('SAVEPOINT learner');
        const certificate = createCertificate(db, {
          tenantId: actor.tenantId, tenantTimezone: actor.tenantTimezone, courseId: course.id,
          learnerId: enrollment.learner_id, issuedAt: startedAt, issuedByAdminId: actor.adminId, bulkOperationId: operationId,
        });
        recordAudit(db, {
          tenantId: actor.tenantId, certificateId: certificate.id, action: 'ISSUED', occurredAt: startedAt,
          actorAdminId: actor.adminId, details: { source: 'bulk-issue', bulkOperationId: operationId, courseId: course.id },
        });
        db.exec('RELEASE SAVEPOINT learner');
        outcomes.push({ ...base, outcome: 'issued', certificateId: certificate.id, serialNumber: certificate.serial_number });
      } catch (error) {
        db.exec('ROLLBACK TO SAVEPOINT learner');
        db.exec('RELEASE SAVEPOINT learner');
        outcomes.push({ ...base, outcome: 'failed', error: error instanceof Error ? error.message : String(error) });
      }
    }
    const summary = {
      issued: outcomes.filter((o) => o.outcome === 'issued').length,
      skipped: outcomes.filter((o) => o.outcome === 'skipped').length,
      failed: outcomes.filter((o) => o.outcome === 'failed').length,
      total: outcomes.length,
    };
    db.prepare('UPDATE bulk_operations SET result_json = ?, completed_at_utc = ? WHERE id = ?')
      .run(JSON.stringify({ summary, outcomes }), new Date().toISOString(), operationId);
    return { kind: 'created', operation: one<OperationRow>(db.prepare('SELECT * FROM bulk_operations WHERE id = ?').get(operationId))! } as const;
  });

  if (outcome.kind === 'conflict') {
    return { status: 409, body: { error: 'idempotency_key_conflict', message: 'This Idempotency-Key was already used with a different request payload' } };
  }
  if (outcome.kind === 'not_found') {
    return { status: 404, body: { error: 'not_found', message: 'Course not found' } };
  }
  return { status: outcome.kind === 'replay' ? 200 : 201, body: toResponse(outcome.operation, outcome.kind === 'replay') };
}

export interface PreviewLearner {
  learnerId: number;
  learnerName: string;
  enrollmentStatus: 'COMPLETED' | 'IN_PROGRESS';
  eligibility: Eligibility;
  activeCertificateId: number | null;
  activeSerialNumber: string | null;
}

export interface IssuancePreview {
  course: { id: number; title: string };
  summary: { eligible: number; alreadyCertified: number; notCompleted: number; total: number };
  learners: PreviewLearner[];
}

/**
 * Dry-run of bulk issue for one course, shown to the admin before they confirm. Uses the same
 * query and the same eligibility rule as bulkIssue(), so the preview is what the operation will do
 * (unless data changes in between; the operation itself always re-evaluates).
 * Returns null when the course is unknown or belongs to another tenant.
 */
export function previewBulkIssue(db: Db, tenantId: string, courseId: number): IssuancePreview | null {
  const course = one<{ id: number; title: string }>(
    db.prepare('SELECT id, title FROM courses WHERE id = ? AND tenant_id = ?').get(courseId, tenantId),
  );
  if (!course) return null;
  const enrollments = many<EnrollmentRow>(db.prepare(ENROLLMENTS_SQL).all(tenantId, course.id));
  const learners: PreviewLearner[] = enrollments.map((enrollment) => ({
    learnerId: enrollment.learner_id,
    learnerName: enrollment.learner_name,
    enrollmentStatus: enrollment.status === 'COMPLETED' ? 'COMPLETED' : 'IN_PROGRESS',
    eligibility: eligibilityOf(enrollment),
    activeCertificateId: enrollment.active_cert_id,
    activeSerialNumber: enrollment.active_serial,
  }));
  const count = (eligibility: Eligibility) => learners.filter((learner) => learner.eligibility === eligibility).length;
  return {
    course,
    summary: {
      eligible: count('eligible'),
      alreadyCertified: count('already_certified'),
      notCompleted: count('not_completed'),
      total: learners.length,
    },
    learners,
  };
}
