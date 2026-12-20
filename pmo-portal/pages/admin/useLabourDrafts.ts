import { useLayoutEffect, useRef, useState } from 'react';
import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { LabourClass, LabourRate, LabourClassAssignment } from '@/src/lib/db/labourCost';

interface Source {
  enabled: boolean;
  classes: LabourClass[];
  rates: LabourRate[];
  assignments: LabourClassAssignment[];
}
interface Change {
  label: string;
  archivesClass?: string;
  requiresClass?: string;
  nextEnabled?: boolean;
  current: (source: Source) => boolean;
  write: () => Promise<unknown>;
  describeError?: (error: unknown) => string;
  error?: string;
}

export function useLabourDrafts(source: Source, allowed: boolean, busy: boolean, refusals: Record<string, string>, refresh: () => Promise<Source>) {
  const [drafts, setDrafts] = useState(new Map<string, Change>());
  const latest = useRef({ source, allowed });
  useLayoutEffect(() => { latest.current = { source, allowed }; });
  const saving = useSettingsSaveBusy();
  const remove = (key: string) => setDrafts(previous => {
    const next = new Map(previous);
    next.delete(key);
    return next;
  });
  const stage = (key: string, change: Change) => setDrafts(previous => new Map(previous).set(key, change));
  const pending = [...drafts];
  const conflict = pending.some(([, change]) => change.requiresClass &&
    drafts.get('class:' + change.requiresClass)?.archivesClass === change.requiresClass);
  const shared = useSettingsSaveEntry(drafts.size ? {
    dirty: true, count: drafts.size, busy,
    invalid: conflict || !allowed || pending.some(([,change]) => !change.current(source)),
    reset: () => setDrafts(new Map()),
    save: async () => {
      if (conflict || !latest.current.allowed) throw new Error('Labour settings unavailable');
      const fresh = await refresh();
      if (pending.some(([, change]) => !change.current(fresh))) throw new Error('Labour settings changed');
      let failed = false;
      for (const [key, change] of pending) {
        if (!latest.current.allowed || !change.current(latest.current.source)) throw new Error('Labour settings changed');
        try {
          await change.write();
          remove(key);
        } catch (error) {
          const message = change.describeError?.(error) ?? classifyMutationError(error, refusals).headline;
          stage(key, { ...change, error: message });
          failed = true;
        }
      }
      if (failed) throw new Error('Labour settings save failed');
    },
  } : null);
  return { shared, conflict, saving, stage, remove, pending, drafts };
}

export type LabourDrafts = ReturnType<typeof useLabourDrafts>;

type Window = { id: string; effectiveFrom: string; effectiveTo: string | null };

export function sameIntervals<T extends Window>(before: T[], after: T[],
  input: { effectiveFrom: string; effectiveTo?: string | null }, matches: (row: T) => boolean) {
  const relevant = (rows: T[]) => rows.filter(row => matches(row) &&
    (!input.effectiveTo || row.effectiveFrom <= input.effectiveTo) &&
    (!row.effectiveTo || row.effectiveTo >= input.effectiveFrom)).sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify(relevant(before)) === JSON.stringify(relevant(after));
}
