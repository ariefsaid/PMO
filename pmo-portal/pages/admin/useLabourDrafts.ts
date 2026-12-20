import { useTranslation } from 'react-i18next';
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
  interval?: { kind: 'rate' | 'assignment'; subject: string; from: string; to: string | null };
  archivesClass?: string;
  requiresClass?: string;
  nextEnabled?: boolean;
  current: (source: Source) => boolean;
  write: () => Promise<unknown>;
  describeError?: (error: unknown) => string;
  error?: string;
  stale?: boolean;
}

export function useLabourDrafts(source: Source, allowed: boolean, busy: boolean, refusals: Record<string, string>, refresh: () => Promise<Source>) {
  const { t } = useTranslation('administration');
  const verifyError = t('labourVerifyFailed', 'Could not verify this change. Retry loading the settings before saving.');
  const staleError = t('listChange.stale', 'This row changed. Undo your edit and check the latest value.');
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
  const overlap = pending.some(([, a], index) => a.interval && pending.slice(index + 1).some(([, b]) => {
    const x = a.interval; const y = b.interval;
    return x && y && x.kind === y.kind && x.subject === y.subject &&
      (!x.to || y.from <= x.to) && (!y.to || x.from <= y.to);
  }));
  const shared = useSettingsSaveEntry(drafts.size ? {
    dirty: true, count: drafts.size, busy,
    invalid: conflict || overlap || !allowed || pending.some(([, change]) => change.stale || !change.current(source)),
    reset: () => setDrafts(new Map()),
    save: async () => {
      if (conflict || overlap || !latest.current.allowed) throw new Error('Labour settings unavailable');
      let fresh: Source;
      try {
        fresh = await refresh();
      } catch (error) {
        for (const [key, change] of pending) stage(key, { ...change, error: verifyError });
        throw error;
      }
      const outdated = pending.filter(([, change]) => !change.current(fresh));
      if (outdated.length) {
        for (const [key, change] of outdated) stage(key, { ...change, error: staleError });
        throw new Error('Labour settings changed');
      }
      let failed = false;
      for (const [key, change] of pending) {
        if (!latest.current.allowed || !change.current(latest.current.source)) {
          stage(key, { ...change, error: latest.current.allowed ? staleError : verifyError });
          throw new Error('Labour settings changed');
        }
        try {
          await change.write();
          remove(key);
        } catch (error) {
          if (error && typeof error === 'object' && 'code' in error && error.code === '40001') {
            stage(key, { ...change, stale: true, error: staleError });
            try { await refresh(); } catch { /* The query exposes a retry and keeps this draft stale. */ }
            failed = true;
            continue;
          }
          const message = change.describeError?.(error) ?? classifyMutationError(error, refusals).headline;
          stage(key, { ...change, error: message });
          failed = true;
        }
      }
      if (failed) throw new Error('Labour settings save failed');
    },
  } : null);
  return { shared, conflict, overlap, saving, stage, remove, pending, drafts };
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

export function rateSubject(row: { subjectKind: string; personId?: string | null; roleKey?: string | null; classId: string }) {
  return JSON.stringify([row.subjectKind, row.subjectKind === 'person' ? row.personId : row.subjectKind === 'role' ? row.roleKey : row.classId]);
}
