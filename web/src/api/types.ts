export type CertificateStatus = "ACTIVE" | "REVOKED";

export interface Certificate {
  id: number;
  serialNumber: string;
  status: CertificateStatus;
  /** ISO-8601 UTC */
  issuedAtUtc: string;
  /** "YYYY-MM-DD" in the tenant timezone */
  issuedLocalDate: string;
  /** "HH:mm" in the tenant timezone */
  issuedLocalTime: string;
  /** "YYYY-MM-DD HH:mm" in the tenant timezone */
  issuedLocalDateTime: string;
  /** IANA zone of the tenant */
  timezone: string;
  course: { id: number; title: string };
  learner: { id: number; name: string };
  revokedAtUtc: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

export interface AuditEvent {
  id: number;
  action: "ISSUED" | "REVOKED";
  occurredAtUtc: string;
  occurredLocalDateTime: string;
  actorEmail: string | null;
  details: Record<string, unknown> | null;
}

export interface CertificateDetail extends Certificate {
  auditEvents: AuditEvent[];
}

export interface TenantInfo {
  id: number;
  name: string;
  timezone: string;
}

export interface MeResponse {
  actor: { id: number; email: string; displayName: string };
  tenant: TenantInfo;
}

export interface Course {
  id: number;
  title: string;
  enrollmentCounts: { completed: number; inProgress: number; activeCertified: number };
}

export type SortBy = "issueDate" | "learnerName" | "serialNumber" | "courseTitle";
export type SortOrder = "asc" | "desc";

export interface ListQuery {
  search: string;
  courseId: string;
  status: "" | CertificateStatus;
  sortBy: SortBy;
  order: SortOrder;
  page: number;
  pageSize: number;
}

export interface ListResponse {
  items: Certificate[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  tenant: TenantInfo;
}

export type OutcomeType = "issued" | "skipped" | "failed";

export interface BulkOutcome {
  learnerId: number;
  learnerName: string;
  outcome: OutcomeType;
  reason?: "not_completed" | "already_certified";
  certificateId?: number;
  serialNumber?: string;
  error?: string;
}

export interface BulkIssueResponse {
  operation: {
    id: number;
    idempotencyKey: string;
    courseId: number;
    status: "COMPLETED";
    replayed: boolean;
    createdAt: string;
    completedAt: string;
  };
  summary: { issued: number; skipped: number; failed: number; total: number };
  outcomes: BulkOutcome[];
}
