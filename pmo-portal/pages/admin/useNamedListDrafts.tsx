import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { Button } from '@/src/components/blocks/ActionButton';
import { FieldError } from '@/src/components/blocks/form';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

type Row = { id: string; name: string; archived: boolean };
type Change = { key: string; original?: Row; name: string; archived?: boolean; error?: string };

export function useNamedListDrafts(options: {
  rows: Row[];
  ready: boolean;
  refreshing: boolean;
  editing: boolean;
  latest: () => { ready: boolean; rows: Row[] };
  reset: () => void;
  write: (input: { id: string | null; name: string }) => Promise<unknown>;
  archive: (id: string, archived: boolean) => Promise<unknown>;
}) {
  const section = useContext(SettingsSaveContext);
  const { t } = useTranslation('administration');
  const sequence = useRef(0);
  const [pending, setPending] = useState<Change[]>([]);
  const discard = (key: string) => setPending(items => items.filter(item => item.key !== key));
  const staged = (id: string) => pending.some(item => item.original?.id === id);
  const stale = (item: Change) => item.original && !options.rows.some(row =>
    row.id === item.original?.id && row.name === item.original.name && row.archived === item.original.archived);
  const count = pending.length + Number(options.editing);
  const ready = useRef(options.ready);
  useLayoutEffect(() => { ready.current = options.ready; return () => { ready.current = false; }; }, [options.ready]);
  // Block starting a save during a refresh. Within a running queue the cache
  // check below sees the settled result before React renders it.
  const invalid = !options.ready || options.refreshing || options.editing || pending.some(stale);
  useSettingsSaveEntry(count ? {
    dirty: true, count, invalid,
    reset: () => { setPending([]); options.reset(); },
    save: async () => {
      if (invalid) return;
      let failed = false;
      for (const item of pending) {
        const latest = options.latest();
        if (!ready.current || !latest.ready) throw new Error('List update interrupted');
        if (item.original && !latest.rows.some(row => row.id === item.original?.id
          && row.name === item.original.name && row.archived === item.original.archived)) {
          throw new Error('List update conflict');
        }
        try {
          if (item.original && item.archived !== undefined) await options.archive(item.original.id, item.archived);
          else await options.write({ id: item.original?.id ?? null, name: item.name });
          discard(item.key);
        } catch (error) {
          failed = true;
          const { detail, headline } = classifyMutationError(error);
          setPending(items => items.map(row => row.key === item.key ? { ...row, error: detail || headline } : row));
        }
      }
      if (failed) throw new Error('List update failed');
    },
  } : null);
  return {
    shared: Boolean(section),
    saving: Boolean(section?.saving),
    dirty: count > 0,
    staged,
    stage(name: string, original?: Row, archived?: boolean) {
      name = name.trim();
      if (!options.ready || section?.saving || !name || (original && staged(original.id))) return;
      if (original && original.name === name && archived === undefined) return;
      const key = String(++sequence.current);
      setPending(items => [...items, { key, name, original, archived }]);
    },
    changes: pending.map(item => (
      <div key={item.key} className="flex min-h-11 flex-wrap items-center gap-2 text-control">
        <span>{item.archived === true ? t('listChange.archive', 'Archive') : item.archived === false
          ? t('listChange.restore', 'Restore') : item.original ? t('listChange.rename', 'Rename {{name}} to', { name: item.original.name })
          : t('listChange.add', 'Add')}</span>
        <span className="min-w-0 flex-1 break-words">{item.name}</span>
        <SettingsChangedMark changed />
        <Button type="button" size="sm" variant="ghost" disabled={section?.saving} onClick={() => discard(item.key)}>
          {t('listChange.undo', 'Undo')}
        </Button>
        {stale(item) ? <FieldError>{t('listChange.stale', 'This row changed. Undo your edit and check the latest value.')}</FieldError>
          : item.error && <FieldError>{item.error}</FieldError>}
      </div>
    )),
  };
}
