import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

interface Options<Saved extends { id?: string }, Item extends { key: number }> {
  query: { data: readonly Saved[] | undefined; isError: boolean };
  max: number;
  /** The saved list as editable rows, each under a fresh key. Define it outside the component so it stays the same function. */
  toItems: (saved: readonly Saved[], nextKey: () => number) => Item[];
  /** Repairs the rows after every edit, for a rule that depends on the order. */
  normalise?: (items: Item[]) => Item[];
}

/**
 * The draft of an ordered list that is saved whole (#2750). One rule for unsaved changes: a refetch never discards an edit.
 * While the draft is clean it follows the saved list. Once edited it stays, and `changed` says the saved list moved on
 * underneath it, so the editor blocks the save until `reset` loads the new list.
 */
export function useOrderedDraft<Saved extends { id?: string }, Item extends { key: number }>({ query, max, toItems, normalise }: Options<Saved, Item>) {
  const { data, isError } = query;
  const counter = useRef(0);
  const nextKey = useCallback(() => counter.current++, []);
  const [items, setItems] = useState<Item[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [baseline, setBaseline] = useState<string>();
  // #3797: the ids the rows came from. The database refuses the save when a colleague saved the list since.
  const [openedItemIds, setOpenedItemIds] = useState<string[] | undefined>(undefined);
  const snapshot = JSON.stringify(data);

  const load = useCallback(() => {
    setItems(data ? toItems(data, nextKey) : null);
    setBaseline(snapshot);
    setOpenedItemIds(data?.every((i) => i.id) ? data.map((i) => i.id as string) : undefined);
  }, [data, snapshot, toItems, nextKey]);

  useEffect(() => {
    if (!data || isError || dirty || (items !== null && baseline === snapshot)) return;
    load();
  }, [data, isError, dirty, items, baseline, snapshot, load]);

  const latest = useRef(items);
  useLayoutEffect(() => { latest.current = items; }, [items]);

  const change = (next: (items: Item[]) => Item[]) => {
    setDirty(true);
    setItems((rows) => {
      if (rows === null) return rows;
      const edited = next(rows);
      return normalise ? normalise(edited) : edited;
    });
  };

  return {
    items,
    dirty,
    /** The saved list changed under an unsaved edit. */
    changed: dirty && !!data && baseline !== snapshot,
    openedItemIds,
    full: (items?.length ?? 0) >= max,
    change,
    add: (create: (key: number) => Item) => {
      const item = create(nextKey());
      change((rows) => (rows.length >= max ? rows : [...rows, item]));
    },
    move: (index: number, by: -1 | 1) => change((rows) => {
      const to = index + by;
      if (to < 0 || to >= rows.length) return rows;
      const next = [...rows];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    }),
    remove: (index: number) => change((rows) => rows.filter((_, i) => i !== index)),
    /** Call after a successful save with the rows that were sent. An edit made while the save ran stays unsaved. */
    saved: (sent: Item[]) => { if (latest.current === sent) setDirty(false); },
    /** Drops the edits and shows the saved list. */
    reset: () => { setDirty(false); load(); },
  };
}

export type OrderedDraft<Item extends { key: number }> = Pick<ReturnType<typeof useOrderedDraft<{ id?: string }, Item>>, 'items' | 'changed' | 'full'>;
