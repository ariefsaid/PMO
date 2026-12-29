import { useCallback, useEffect, useRef } from 'react';

export type LatestRead<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error' };

/**
 * Reads the current record and reports only the newest read: an answer or a failure of an earlier record, page or
 * search text is dropped, whatever the order of arrival. The returned reload always reads the CURRENT record, so a
 * save that ends after the person moved on does not bring the old record back.
 *
 * `read` must keep its identity between renders (`useCallback`): a new identity starts a new read, and `null` reads
 * nothing. A change of `again` reads the same record once more.
 */
export function useLatestRead<T>(read: (() => Promise<T>) | null, apply: (answer: LatestRead<T>) => void, again?: unknown): () => Promise<void> {
  const newest = useRef(0);
  const current = useRef({ read, apply });
  // Declared before the effect that reads, so that one uses the functions of the same render.
  useEffect(() => { current.current = { read, apply }; });
  const reload = useCallback(async () => {
    const mine = ++newest.current;
    const start = current.current.read;
    if (!start) return;
    current.current.apply({ status: 'loading' });
    let answer: LatestRead<T>;
    try { answer = { status: 'ready', data: await start() }; } catch { answer = { status: 'error' }; }
    if (mine === newest.current) current.current.apply(answer);
  }, []);
  useEffect(() => { void reload(); }, [reload, read, again]);
  useEffect(() => () => { newest.current += 1; current.current = { ...current.current, read: null }; }, []);
  return reload;
}
