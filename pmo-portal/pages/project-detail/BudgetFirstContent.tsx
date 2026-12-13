import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BudgetFirstContentContext } from './BudgetFirstContentContext';

/** A route-local gate: navigating from a loaded page must still let Budget paint its own lines first. */
export function BudgetFirstContentProvider({ budget, projectId, children }: { budget: boolean; projectId: string; children: React.ReactNode }) {
  const [paintedProject, setPaintedProject] = useState<string | null>(null);
  useEffect(() => { if (!budget) setPaintedProject(null); }, [budget]);
  const markReady = useCallback(() => setPaintedProject(projectId), [projectId]);
  const value = useMemo(() => ({ ready: !budget || paintedProject === projectId, markReady }), [budget, paintedProject, projectId, markReady]);
  return <BudgetFirstContentContext.Provider value={value}>{children}</BudgetFirstContentContext.Provider>;
}

