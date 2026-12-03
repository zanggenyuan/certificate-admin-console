import { useCallback, useEffect, useRef, useState } from "react";

export interface FetchState<T> {
  data: T | null;
  loading: boolean;
  error: unknown;
  reload: () => void;
}

/**
 * Runs `fn` whenever its serialized arguments change. Ignores responses from
 * stale requests (by sequence counter) so rapid filter changes never race.
 */
export function useFetch<T>(fn: (() => Promise<T>) | null, deps: unknown[]): FetchState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!fn) return; // nothing to fetch yet (e.g. no selected row)
    const mySeq = ++seq.current;
    setLoading(true);
    setError(null);
    fn()
      .then((result) => {
        if (seq.current !== mySeq) return;
        setData(result);
      })
      .catch((err: unknown) => {
        if (seq.current !== mySeq) return;
        setError(err);
      })
      .finally(() => {
        if (seq.current !== mySeq) return;
        setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading: fn ? loading : false, error, reload };
}
