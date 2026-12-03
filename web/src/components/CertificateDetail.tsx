import { useState } from "react";
import { api, errorLabel } from "../api/client";
import type { CertificateDetail } from "../api/types";
import { useFetch } from "../hooks/useFetch";
import { StatusBadge } from "./Badge";
import { Modal } from "./Modal";
import { ErrorBox, Spinner } from "./Spinner";

interface Props {
  id: number | null;
  onClose: () => void;
  /** Called after a successful revoke so the list can refresh. */
  onChanged: () => void;
}

export function CertificateDetail({ id, onClose, onChanged }: Props) {
  const q = useFetch(id === null ? null : () => api.certificate(id), [id]);
  const [confirming, setConfirming] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  if (id === null) return null;

  const doRevoke = async (reason: string) => {
    setRevoking(true);
    setRevokeError(null);
    try {
      await api.revoke(id, reason);
      setConfirming(false);
      q.reload();
      onChanged();
    } catch (err) {
      setRevokeError(errorLabel(err));
    } finally {
      setRevoking(false);
    }
  };

  const cert: CertificateDetail | undefined = q.data?.certificate;

  return (
    <Modal
      title="Certificate detail"
      onClose={onClose}
      wide
      footer={
        cert && (
          <button
            type="button"
            className="btn btn-danger"
            disabled={cert.status !== "ACTIVE"}
            title={cert.status === "REVOKED" ? "This certificate is already revoked" : "Revoke this certificate"}
            onClick={() => setConfirming(true)}
          >
            Revoke certificate
          </button>
        )
      }
    >
      {q.error ? (
        <ErrorBox message={errorLabel(q.error)} onRetry={q.reload} />
      ) : q.loading && !cert ? (
        <Spinner label="Loading certificate…" />
      ) : cert ? (
        <div className={q.loading ? "is-refreshing" : ""}>
          <dl className="detail-grid">
            <dt>Serial number</dt>
            <dd className="mono">{cert.serialNumber}</dd>
            <dt>Course</dt>
            <dd>{cert.course.title}</dd>
            <dt>Learner</dt>
            <dd>{cert.learner.name}</dd>
            <dt>Status</dt>
            <dd><StatusBadge status={cert.status} /></dd>
            <dt>Issued</dt>
            <dd>
              {cert.issuedLocalDateTime} <span className="muted">({cert.timezone})</span>
            </dd>
            {cert.status === "REVOKED" && (
              <>
                <dt>Revocation</dt>
                <dd>
                  <strong>Revoked</strong>
                  {cert.revokedBy && <> by {cert.revokedBy}</>}
                  {cert.revokeReason && <> — “{cert.revokeReason}”</>}
                </dd>
              </>
            )}
          </dl>

          <h3>Audit history</h3>
          {cert.auditEvents.length === 0 ? (
            <p className="muted">No audit events.</p>
          ) : (
            <table className="data-table audit-table">
              <thead>
                <tr><th>Action</th><th>When (tenant-local)</th><th>Actor</th></tr>
              </thead>
              <tbody>
                {cert.auditEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td><span className={`badge badge-${ev.action === "ISSUED" ? "issued" : "revoked"}`}>{ev.action}</span></td>
                    <td>{ev.occurredLocalDateTime}</td>
                    <td>{ev.actorEmail ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : null}

      {confirming && (
        <RevokeConfirmDialog
          serial={cert?.serialNumber ?? ""}
          busy={revoking}
          error={revokeError}
          onCancel={() => { if (!revoking) setConfirming(false); }}
          onConfirm={doRevoke}
        />
      )}
    </Modal>
  );
}

function RevokeConfirmDialog({ serial, busy, error, onCancel, onConfirm }: {
  serial: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Modal
      title="Revoke certificate?"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="btn btn-danger" onClick={() => onConfirm(reason.trim())} disabled={busy}>
            {busy ? "Revoking…" : "Confirm revoke"}
          </button>
        </>
      }
    >
      <p>
        This will revoke certificate <span className="mono">{serial}</span>. The learner will no longer be
        considered certified, and the revocation is recorded in the audit history.
      </p>
      <label className="stack">
        <span>Reason (optional)</span>
        <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} disabled={busy} />
      </label>
      {error && <ErrorBox message={error} />}
    </Modal>
  );
}
