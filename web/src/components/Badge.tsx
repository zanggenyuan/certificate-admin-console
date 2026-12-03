import type { CertificateStatus } from "../api/types";

export function StatusBadge({ status }: { status: CertificateStatus }) {
  return <span className={`badge badge-${status.toLowerCase()}`}>{status}</span>;
}
