import React, { useCallback, useMemo, useState } from 'react';
import { PlanFiguresContext, type Group } from './PlanFiguresContext';

/** A local presentation registry: each already-gated section reports its existing read. */
export const PlanFiguresProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [groups, setGroups] = useState<Record<string, Group>>({});
  const setGroup = useCallback((owner: string, group: Group | null) => setGroups((old) => {
    if (group) return { ...old, [owner]: group };
    if (!old[owner]) return old;
    const next = { ...old }; delete next[owner]; return next;
  }), []);
  const [todaySlot, setTodaySlot] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ groups, setGroup, todaySlot, setTodaySlot }), [groups, setGroup, todaySlot]);
  return <PlanFiguresContext.Provider value={value}>{children}</PlanFiguresContext.Provider>;
};
