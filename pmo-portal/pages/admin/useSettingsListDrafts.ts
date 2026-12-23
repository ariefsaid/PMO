import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

type Item = { id: string; name: string; code: string; description?: string | null };
type Target<Row> = { mode: 'create' } | { mode: 'edit'; row: Row };
type Change<Row, Input> = { kind: 'archive'; row: Row; baseline: Row } | { kind: 'restore'; row: Row; baseline: Row } | { kind: 'create'; row: Row; input: Input } | { kind: 'edit'; row: Row; baseline: Row; input: Input };

/**
 * Keep edits keyed by row, so a failed save never replays a successful create or archive.
 * A `restore` change needs its own write (`options.restore`) and gate (`canRestore`); a caller that
 * stages a restore without either is marked unavailable, never silently skipped (MP 3.12).
 */
export function useSettingsListDrafts<Row extends Item, Input extends { name: string; code: string }>(
  rows: Row[],
  options: {
    canCreate: boolean; canEdit: boolean; canArchive: boolean; canRestore?: boolean;
    loading: boolean; refreshing?: boolean; busy: boolean; conflict: string; unavailable: string;
    refusals: Record<string, string>;
    makeRow: (id: string, input: Input) => Row;
    write: (value: { target: Target<Row>; input: Input }) => Promise<unknown>;
    archive: (id: string) => Promise<unknown>;
    restore?: (id: string) => Promise<unknown>;
  },
) {
  const section = useContext(SettingsSaveContext);
  const sequence = useRef(0);
  type Draft = Change<Row, Input> & { error?: string };
  const [changes, setChanges] = useState(new Map<string, Draft>());
  const remove = (id: string) => setChanges(previous => {
    const next = new Map(previous);
    next.delete(id);
    return next;
  });
  const stage = (change: Draft) => setChanges(previous => new Map(previous).set(change.row.id, change));
  const pending = [...changes.values()];
  const latest = useRef({ rows, options, sectionSaving: section?.saving ?? false });
  useLayoutEffect(() => { latest.current = { rows, options, sectionSaving: section?.saving ?? false }; });
  const allowed = (change: Draft, current = options) => change.kind === 'archive' ? current.canArchive
    : change.kind === 'restore' ? Boolean(current.canRestore && current.restore)
    : change.kind === 'create' ? current.canCreate : current.canEdit;
  const conflict = (change: Draft, source: Row[]) => {
    if (change.kind === 'create') return false;
    const current = source.find(row => row.id === change.row.id);
    return !current || current.code !== change.baseline.code || current.name !== change.baseline.name
      || (current.description ?? '') !== (change.baseline.description ?? '');
  };
  useSettingsSaveEntry(pending.length ? {
    dirty: true,
    // Invalidation can refresh sibling lists during the same save. A cached list
    // remains usable until an error, a missing row or a changed baseline is observed.
    invalid: options.loading || (Boolean(options.refreshing) && !section?.saving) || pending.some(change => !allowed(change) || conflict(change, rows)),
    busy: options.busy,
    reset: () => setChanges(new Map()),
    save: async () => {
      let failed = false;
      for (const change of pending) {
        const current = latest.current;
        if (current.options.loading || (current.options.busy && !current.sectionSaving) || !allowed(change, current.options) || conflict(change, current.rows)) {
          failed = true;
          stage({ ...change, error: conflict(change, current.rows) && !current.options.loading ? current.options.conflict : current.options.unavailable });
          continue;
        }
        try {
          if (change.kind === 'archive') await options.archive(change.row.id);
          else if (change.kind === 'restore') {
            if (!options.restore) { failed = true; stage({ ...change, error: options.unavailable }); continue; }
            await options.restore(change.row.id);
          }
          else await options.write({
            target: change.kind === 'create' ? { mode: 'create' } : { mode: 'edit', row: change.row },
            input: change.input,
          });
          remove(change.row.id);
        } catch (error) {
          failed = true;
          const { detail, headline } = classifyMutationError(error, options.refusals);
          stage({ ...change, error: detail || headline });
        }
      }
      if (failed) throw new Error('List update failed');
    },
  } : null);

  return {
    deferred: Boolean(section),
    saving: section?.saving ?? false,
    rows: [...rows.map(row => changes.get(row.id)?.row ?? row), ...pending.filter(change => !rows.some(row => row.id === change.row.id)).map(change => change.row)],
    conflict: (id: string) => { const change = changes.get(id); return Boolean(change && !options.loading && conflict(change, rows)); },
    changes,
    remove,
    edit(target: Target<Row>, input: Input) {
      if (target.mode === 'create') {
        stage({ kind: 'create', row: options.makeRow('draft-' + ++sequence.current, input), input });
        return;
      }
      const row = { ...target.row, ...input };
      const original = rows.find(item => item.id === row.id);
      if (original && original.code === row.code && original.name === row.name && (original.description ?? '') === (row.description ?? '')) {
        remove(row.id);
        return;
      }
      const previous = changes.get(row.id);
      if (previous?.kind === 'create') stage({ kind: 'create', row, input });
      else stage({ kind: 'edit', row, input, baseline: previous?.baseline ?? original ?? target.row });
    },
    archive(row: Row) {
      if (changes.get(row.id)?.kind === 'create') remove(row.id);
      else stage({ kind: 'archive', row, baseline: rows.find(item => item.id === row.id) ?? row });
    },
    restore(row: Row) {
      if (changes.get(row.id)?.kind === 'create') return;
      stage({ kind: 'restore', row, baseline: rows.find(item => item.id === row.id) ?? row });
    },
  };
}
