import { useRef, useState } from "react";
import { api, ApiError, errorLabel } from "../api/client";
import type { BulkIssueResponse, BulkOutcome, Course, Eligibility, IssuancePreview, OutcomeType } from "../api/types";
import { useFetch, type FetchState } from "../hooks/useFetch";
import { ErrorBox, Spinner } from "./Spinner";

interface Props {
  onCompleted: () => void;
}

type Phase =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; result: BulkIssueResponse }
  | { kind: "failed"; message: string; retryable: boolean };

const REASON_LABEL: Record<string, string> = {
  not_completed: "Course not completed",
  already_certified: "Already certified",
};

/**
 * One idempotency key per user intent. The key is minted when the main button
 * is clicked and REUSED for "Retry" after a network/5xx failure; a fresh click
 * on the main button after a completed/failed operation mints a new key.
 */
export function BulkIssuePanel({ onCompleted }: Props) {
  const coursesQ = useFetch(() => api.courses(), []);
  const [courseId, setCourseId] = useState("");
  // Shown as soon as a course is picked: who would be issued / skipped, before confirming.
  const previewQ = useFetch(courseId ? () => api.issuancePreview(Number(courseId)) : null, [courseId]);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeType | "all">("all");
  const keyRef = useRef<string | null>(null);
  const inFlight = useRef(false);

  const run = async (course: number, key: string) => {
    inFlight.current = true;
    setPhase({ kind: "running" });
    try {
      const result = await api.bulkIssue(course, key);
      setPhase({ kind: "done", result });
      keyRef.current = null;
      onCompleted();
      previewQ.reload(); // eligibility changed: refresh the preview for the next run
    } catch (err) {
      const retryable =
        err instanceof ApiError && (err.kind === "network" || err.status >= 500 || err.status === 408);
      setPhase({ kind: "failed", message: errorLabel(err), retryable });
      if (!retryable) keyRef.current = null;
    } finally {
      inFlight.current = false;
    }
  };

  const onMainClick = () => {
    if (inFlight.current || !courseId) return;
    keyRef.current = crypto.randomUUID(); // new intent → new key
    void run(Number(courseId), keyRef.current);
  };

  const onRetry = () => {
    if (inFlight.current || !courseId || !keyRef.current) return;
    void run(Number(courseId), keyRef.current); // same intent → same key
  };

  const running = phase.kind === "running";
  const busy = running || inFlight.current;

  return (
    <section className="panel" aria-label="Bulk issue">
      <div className="panel-head">
        <h2>Bulk issue certificates</h2>
        {phase.kind === "running" && <Spinner label="Issuing…" />}
        {phase.kind === "done" && !running && (
          <span className="status-ok" role="status">
            Completed — issued {phase.result.summary.issued}, skipped {phase.result.summary.skipped}, failed{" "}
            {phase.result.summary.failed}
            {phase.result.operation.replayed && " (replayed earlier operation)"}
          </span>
        )}
      </div>

      <div className="bulk-row">
        <label>
          <span>Course</span>
          <select value={courseId} onChange={(e) => setCourseId(e.target.value)} disabled={busy}>
            <option value="">Select a course…</option>
            {coursesQ.data?.items.map((c: Course) => {
              const ec = c.enrollmentCounts;
              return (
                <option key={c.id} value={c.id}>
                  {c.title} — completed {ec.completed}, in progress {ec.inProgress}, certified {ec.activeCertified}
                </option>
              );
            })}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onMainClick}
          disabled={busy || !courseId || coursesQ.loading}
          aria-busy={running}
        >
          {running ? "Issuing…" : "Issue certificates"}
        </button>
        {phase.kind === "failed" && (
          <button type="button" className="btn btn-secondary" onClick={onRetry} disabled={busy || !phase.retryable}>
            Retry
          </button>
        )}
      </div>

      {coursesQ.error !== null && <ErrorBox message={errorLabel(coursesQ.error)} onRetry={coursesQ.reload} />}
      {phase.kind === "failed" && (
        <ErrorBox
          message={`${phase.message}${phase.retryable ? " — retry safely re-uses the same idempotency key." : ""}`}
        />
      )}

      {courseId !== "" && phase.kind !== "done" && (
        <PreviewTable preview={previewQ} courseId={Number(courseId)} />
      )}

      {phase.kind === "done" && (
        <OutcomeTable outcomes={phase.result.outcomes} filter={outcomeFilter} onFilter={setOutcomeFilter} />
      )}
    </section>
  );
}

function OutcomeTable({ outcomes, filter, onFilter }: {
  outcomes: BulkOutcome[];
  filter: OutcomeType | "all";
  onFilter: (f: OutcomeType | "all") => void;
}) {
  const counts = { issued: 0, skipped: 0, failed: 0 };
  for (const o of outcomes) counts[o.outcome]++;
  const rows = filter === "all" ? outcomes : outcomes.filter((o) => o.outcome === filter);

  return (
    <div className="outcomes">
      <div className="outcome-tabs" role="tablist" aria-label="Filter outcomes">
        {(["all", "issued", "skipped", "failed"] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            className={`tab ${filter === f ? "tab-active" : ""}`}
            onClick={() => onFilter(f)}
          >
            {f === "all" ? "All" : f[0].toUpperCase() + f.slice(1)} ({f === "all" ? outcomes.length : counts[f]})
          </button>
        ))}
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr><th>Learner</th><th>Outcome</th><th>Details</th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={3} className="muted">No {filter} learners.</td></tr>
            )}
            {rows.map((o) => (
              <tr key={o.learnerId}>
                <td>{o.learnerName}</td>
                <td><span className={`badge badge-${o.outcome}`}>{o.outcome}</span></td>
                <td>
                  {o.reason && (REASON_LABEL[o.reason] ?? o.reason)}
                  {o.serialNumber && <span className="mono">{o.serialNumber}</span>}
                  {o.error && <span className="error-inline">{o.error}</span>}
                  {!o.reason && !o.serialNumber && !o.error && "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const ELIGIBILITY_LABEL: Record<Eligibility, string> = {
  eligible: "Will be issued",
  already_certified: "Skipped — already certified",
  not_completed: "Skipped — course not completed",
};

/** Learners of the selected course and what bulk issue would do to each of them. */
function PreviewTable({ preview, courseId }: { preview: FetchState<IssuancePreview>; courseId: number }) {
  // Data of a previously selected course may still be in state while the new one loads.
  const data = preview.data && preview.data.course.id === courseId ? preview.data : null;
  if (preview.error !== null && !data) return <ErrorBox message={errorLabel(preview.error)} onRetry={preview.reload} />;
  if (!data) return <Spinner label="Checking learners…" />;
  const { summary, learners } = data;
  return (
    <div className="outcomes">
      <p className="muted" role="status">
        {summary.eligible} eligible to issue · {summary.alreadyCertified} already certified · {summary.notCompleted} not
        completed
        {summary.eligible === 0 && " — issuing now would only report skips."}
      </p>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Learner</th>
              <th>Enrollment</th>
              <th>On issue</th>
              <th>Active certificate</th>
            </tr>
          </thead>
          <tbody>
            {learners.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">This course has no enrollments.</td>
              </tr>
            )}
            {learners.map((l) => (
              <tr key={l.learnerId}>
                <td>{l.learnerName}</td>
                <td>{l.enrollmentStatus === "COMPLETED" ? "Completed" : "In progress"}</td>
                <td>
                  <span className={`badge ${l.eligibility === "eligible" ? "badge-issued" : "badge-skipped"}`}>
                    {ELIGIBILITY_LABEL[l.eligibility]}
                  </span>
                </td>
                <td>{l.activeSerialNumber ? <span className="mono">{l.activeSerialNumber}</span> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
