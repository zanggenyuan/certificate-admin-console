import { useEffect, useMemo, useState } from "react";
import { api, errorLabel } from "../api/client";
import type { Certificate, CertificateStatus, Course, ListQuery, SortBy, SortOrder } from "../api/types";
import { useFetch } from "../hooks/useFetch";
import { StatusBadge } from "./Badge";
import { ErrorBox, Spinner } from "./Spinner";

const PAGE_SIZES = [5, 10, 20, 50];
const SORTABLE: { key: SortBy; label: string }[] = [
  { key: "serialNumber", label: "Serial number" },
  { key: "courseTitle", label: "Course" },
  { key: "learnerName", label: "Learner" },
  { key: "issueDate", label: "Issue date" },
];

interface Props {
  version: number;
  onExport: () => void;
  exporting: boolean;
  exportError: string | null;
  onOpen: (id: number) => void;
  queryRef: React.MutableRefObject<Omit<ListQuery, "page" | "pageSize">>;
}

export function CertificateList({ version, onOpen, queryRef, onExport, exporting, exportError }: Props) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [courseId, setCourseId] = useState("");
  const [status, setStatus] = useState<"" | CertificateStatus>("");
  const [sortBy, setSortBy] = useState<SortBy>("issueDate");
  const [order, setOrder] = useState<SortOrder>("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Debounce search ~300ms; clears properly because an empty value is also committed.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const coursesQ = useFetch(() => api.courses(), []);

  const listQ = useFetch(
    () => api.certificates({ search, courseId, status, sortBy, order, page, pageSize }),
    [search, courseId, status, sortBy, order, page, pageSize, version],
  );

  // Expose current search/filter/sort so the export uses the same state.
  const filters = useMemo(() => ({ search, courseId, status, sortBy, order }), [search, courseId, status, sortBy, order]);
  useEffect(() => {
    queryRef.current = filters;
  }, [filters, queryRef]);

  const toggleSort = (key: SortBy) => {
    if (sortBy === key) setOrder((o) => (o === "asc" ? "desc" : "asc"));
    else {
      setSortBy(key);
      setOrder(key === "issueDate" ? "desc" : "asc");
    }
    setPage(1);
  };

  const data = listQ.data;
  const hasFilters = !!(search || courseId || status);

  return (
    <section className="panel" aria-label="Certificates">
      <div className="panel-head">
        <h2>Certificates</h2>
        {data && (
          <span className="muted">
            {data.totalItems.toLocaleString()} total · page {data.page} of {Math.max(data.totalPages, 1)}
          </span>
        )}
      </div>

      <div className="toolbar">
        <label>
          <span>Search</span>
          <input
            type="text"
            placeholder="Learner name or serial number"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </label>
        <label>
          <span>Course</span>
          <select value={courseId} onChange={(e) => { setCourseId(e.target.value); setPage(1); }}>
            <option value="">All courses</option>
            {coursesQ.data?.items.map((c: Course) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Status</span>
          <select value={status} onChange={(e) => { setStatus(e.target.value as "" | CertificateStatus); setPage(1); }}>
            <option value="">All</option>
            <option value="ACTIVE">Active</option>
            <option value="REVOKED">Revoked</option>
          </select>
        </label>
        <button
          type="button"
          className="btn"
          onClick={onExport}
          disabled={exporting}
          title="Export all rows matching the current search, filters and sort as CSV"
        >
          {exporting ? "Exporting…" : "Export CSV"}
        </button>
        {searchInput !== search && <Spinner label="Searching…" />}
      </div>
      {exportError && <ErrorBox message={`Export failed: ${exportError}`} />}

      {listQ.error ? (
        <ErrorBox message={errorLabel(listQ.error)} onRetry={listQ.reload} />
      ) : (
        <div className="table-wrap">
          <table className="data-table" aria-busy={listQ.loading}>
            <thead>
              <tr>
                {SORTABLE.map((col) => (
                  <th key={col.key} aria-sort={sortBy === col.key ? (order === "asc" ? "ascending" : "descending") : "none"}>
                    <button type="button" className="th-sort" onClick={() => toggleSort(col.key)}>
                      {col.label}
                      <span className="sort-ind">{sortBy === col.key ? (order === "asc" ? "▲" : "▼") : "↕"}</span>
                    </button>
                  </th>
                ))}
                <th>Status</th>
              </tr>
            </thead>
            {listQ.loading && !data ? (
              <tbody>
                {[0, 1, 2, 3, 4].map((i) => (
                  <tr key={i} className="skeleton-row">
                    <td colSpan={5}><span className="skeleton" /></td>
                  </tr>
                ))}
              </tbody>
            ) : data && data.items.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={5}>
                    <div className="empty-box">
                      <strong>No certificates match{hasFilters ? " your filters" : ""}.</strong>
                      {hasFilters ? "Try clearing the search or choosing a different course or status." : "Certificates appear here after a bulk issue completes."}
                      {hasFilters && (
                        <div>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setSearchInput(""); setCourseId(""); setStatus(""); setPage(1); }}>
                            Clear filters
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              </tbody>
            ) : data ? (
              <tbody className={listQ.loading ? "is-refreshing" : ""}>
                {data.items.map((cert: Certificate) => (
                  <tr key={cert.id} className="row-click" onClick={() => onOpen(cert.id)}>
                    <td className="mono">
                      <button
                        type="button"
                        className="linklike"
                        onClick={(e) => { e.stopPropagation(); onOpen(cert.id); }}
                        aria-label={`Open certificate ${cert.serialNumber} for ${cert.learner.name}`}
                      >
                        {cert.serialNumber}
                      </button>
                    </td>
                    <td>{cert.course.title}</td>
                    <td>{cert.learner.name}</td>
                    <td>{cert.issuedLocalDateTime}</td>
                    <td><StatusBadge status={cert.status} /></td>
                  </tr>
                ))}
              </tbody>
            ) : null}
          </table>
          {listQ.loading && data && (
            <div className="refreshing"><Spinner label="Updating…" /></div>
          )}
        </div>
      )}

      {data && (
        <div className="pager">
          <label>
            <span>Rows per page</span>
            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
              {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <button type="button" className="btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            ‹ Prev
          </button>
          <span>
            Page {data.page} of {Math.max(data.totalPages, 1)}
          </span>
          <button type="button" className="btn" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>
            Next ›
          </button>
        </div>
      )}
    </section>
  );
}
