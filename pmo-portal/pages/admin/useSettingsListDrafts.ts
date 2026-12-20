import { useContext, useRef, useState } from 'react';
import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

type Item = { id: string; name: string; code: string; description?: string | null };
type Target<Row> = { mode: 'create' } | { mode: 'edit'; row: Row };
type Change<Row, Input> = { kind: 'archive'; row: Row } | { kind: 'create' | 'edit'; row: Row; input: Input };

/** Keep edits keyed by row, so a failed save never replays a successful create or archive. */
export function useSettingsListDrafts<Row extends Item, Input extends { name: string; code: string }>(
  rows: Row[],
  options: {
    canCreate: boolean; canEdit: boolean; canArchive: boolean;
    loading: boolean;
    refusals: Record<string, string>;
    makeRow: (id: string, input: Input) => Row;
    write: (value: { target: Target<Row>; input: Input }) => Promise<unknown>;
    archive: (id: string) => Promise<unknown>;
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
  const allowed = (change: Draft) => change.kind === 'archive' ? options.canArchive
    : change.kind === 'create' ? options.canCreate : options.canEdit;
  useSettingsSaveEntry(pending.length ? {
    dirty: true,
    invalid: options.loading || !pending.every(allowed),
    reset: () => setChanges(new Map()),
    save: async () => {
      let failed = false;
      for (const change of pending) {
        try {
          if (change.kind === 'archive') await options.archive(change.row.id);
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
    rows: [...rows.map(row => changes.get(row.id)?.row ?? row), ...pending.filter(change => change.kind === 'create').map(change => change.row)],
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
      stage({ kind: changes.get(row.id)?.kind === 'create' ? 'create' : 'edit', row, input });
    },
    archive(row: Row) {
      if (changes.get(row.id)?.kind === 'create') remove(row.id);
      else stage({ kind: 'archive', row });
    },
  };
}
