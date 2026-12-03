import { useEffect, useRef, useState } from "react";
import { Actor, loadSelectedActor, saveSelectedActor } from "./actors";
import { api, setActor } from "./api/client";
import type { ListQuery, MeResponse } from "./api/types";
import { AppHeader } from "./components/AppHeader";
import { CertificateList } from "./components/CertificateList";
import { BulkIssuePanel } from "./components/BulkIssuePanel";
import { CertificateDetail } from "./components/CertificateDetail";

export type ListFilters = Omit<ListQuery, "page" | "pageSize">;

export function App() {
  const [actor, setActorState] = useState<Actor>(() => loadSelectedActor());
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meError, setMeError] = useState<unknown>(null);
  const [listVersion, setListVersion] = useState(0);
  const [openId, setOpenId] = useState<number | null>(null);
  // Shared current search/filter/sort state (written by the list, read by export).
  const filtersRef = useRef<ListFilters>({ search: "", courseId: "", status: "", sortBy: "issueDate", order: "desc" });

  useEffect(() => {
    setActor(actor);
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
    setActorState(next);
  };

  const refreshList = () => setListVersion((v) => v + 1);

  return (
    <div className="app">
      <AppHeader actor={actor} onChange={changeActor} me={me} meError={meError} />
      <main>
        <BulkIssuePanel key={actor.email} onCompleted={refreshList} />
        <CertificateList key={`list-${actor.email}`} version={listVersion} queryRef={filtersRef} onOpen={setOpenId} />
        {openId !== null && (
          <CertificateDetail id={openId} onClose={() => setOpenId(null)} onChanged={refreshList} />
        )}
      </main>
    </div>
  );
}
