import { useEffect, useRef, useState } from "react";
import { Actor, loadSelectedActor, saveSelectedActor } from "./actors";
import { api, errorLabel, setActor } from "./api/client";
import type { ListQuery, MeResponse } from "./api/types";
import { AppHeader } from "./components/AppHeader";
import { CertificateList } from "./components/CertificateList";
import { BulkIssuePanel } from "./components/BulkIssuePanel";
import { CertificateDetail } from "./components/CertificateDetail";

export type ListFilters = Omit<ListQuery, "page" | "pageSize">;

export function App() {
  // Set the module-level actor BEFORE first render: child effects (list/courses
  // fetches) run before this component's effects, so they must already see the token.
  const [actor, setActorState] = useState<Actor>(() => {
    const initial = loadSelectedActor();
    setActor(initial);
    return initial;
  });
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meError, setMeError] = useState<unknown>(null);
  const [listVersion, setListVersion] = useState(0);
  const [openId, setOpenId] = useState<number | null>(null);
  // Shared current search/filter/sort state (written by the list, read by export).
  const filtersRef = useRef<ListFilters>({ search: "", courseId: "", status: "", sortBy: "issueDate", order: "desc" });

  useEffect(() => {
    setMe(null);
    setMeError(null);
    let cancelled = false;
    api
      .me()
      .then((res) => !cancelled && setMe(res))
      .catch((err: unknown) => !cancelled && setMeError(err));
    return () => {
      cancelled = true;
    };
  }, [actor]);

  const changeActor = (next: Actor) => {
    saveSelectedActor(next);
    setActor(next); // synchronously, so the refetches triggered by re-render carry the new token
    setActorState(next);
  };

  const refreshList = () => setListVersion((v) => v + 1);

  // CSV export: fetch → blob → object URL (custom auth header rules out a plain link).
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportInFlight = useRef(false);
  const exportCsv = async () => {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    setExporting(true);
    setExportError(null);
    try {
      const blob = await api.exportCsv(filtersRef.current);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      a.download = `certificates-${actor.tenant.toLowerCase()}-${stamp}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setExportError(errorLabel(err));
    } finally {
      exportInFlight.current = false;
      setExporting(false);
    }
  };

  return (
    <div className="app">
      <AppHeader actor={actor} onChange={changeActor} me={me} meError={meError} />
      <main>
        <BulkIssuePanel key={actor.email} onCompleted={refreshList} />
        <CertificateList key={`list-${actor.email}`} version={listVersion} queryRef={filtersRef} onOpen={setOpenId} onExport={exportCsv} exporting={exporting} exportError={exportError} />
        {openId !== null && (
          <CertificateDetail id={openId} onClose={() => setOpenId(null)} onChanged={refreshList} />
        )}
      </main>
    </div>
  );
}
