import React from 'react';

export const ListFilterCountContext = React.createContext<((id: string, count: number | null) => void) | null>(null);

/** A filter builder reports active rules to the narrow toolbar without duplicating its state. */
export function useListFilterCount(count: number) {
  const report = React.useContext(ListFilterCountContext);
  const id = React.useId();
  React.useEffect(() => {
    if (!report) return;
    report(id, count);
    return () => report(id, null);
  }, [report, id, count]);
}
