import { createContext, useCallback, useMemo, useState } from 'react';

interface ProjectTreeState { openIds: ReadonlySet<string>; toggle: (id: string) => void }

/** The projects a person opened in the list (QA PMO-013). The table caches its cells, so they read this from context. */
export const ProjectTreeContext = createContext<ProjectTreeState>({ openIds: new Set(), toggle: () => {} });

export function useProjectTree(): ProjectTreeState {
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = useCallback((id: string) => setOpenIds((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  return useMemo(() => ({ openIds, toggle }), [openIds, toggle]);
}
