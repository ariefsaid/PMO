import { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsSaveContext, useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { listConflict, saveListItem, type ListUpdate } from './settingsListConflict';

type Row = { id: string; label: string; archived_at: string | null };
type Change =
  | { key: string; type: 'add'; label: string; error?: string }
  | { key: string; type: 'rename'; id: string; label: string; error?: string }
  | { key: string; type: 'archive'; id: string; archived: boolean; error?: string };

interface Options {
  query: { data: readonly Row[] | undefined; isError: boolean; refetch: () => Promise<{ data?: readonly Row[]; isError: boolean }> };
  canManage: boolean;
  add: (label: string) => Promise<unknown>;
  updateItem: (value: ListUpdate) => Promise<Row>;
  /** The sentence shown for a refused write. */
  message: (err: unknown) => string;
  loadError: string;
  onSaved: () => void;
  /** Report every change to the page, not one per list, for the "unsaved changes will be lost" sentence. */
  countChanges: boolean;
}

/**
 * The draft of a kept list whose rows are saved one by one (#2989): add, rename, archive and restore. One rule for
 * unsaved changes: a refetch never discards an edit. The list as it stood at the first edit is the baseline. When the
 * saved list moves away from it, the edits stay and `blocked` holds the save until the person resets them.
 */
export function useKeptListDraft({ query, canManage, add, updateItem, message, loadError, onSaved, countChanges }: Options) {
  const { t } = useTranslation();
  const [newLabel, setNewLabel] = useState('');
  const [editing, setEditing] = useState<{ id: string; label: string; original?: string } | null>(null);
  const [error, setError] = useState<string>();
  const shared = useContext(SettingsSaveContext) !== null;
  const busy = useSettingsSaveBusy();
  const [changes, setChanges] = useState<Change[]>([]);
  const [applied, setApplied] = useState<Change[]>([]);
  const permission = useRef(canManage);
  permission.current = canManage;

  const stage = (change: Change) => {
    const normalized = change.type !== 'archive' ? { ...change, label: change.label.trim() } : change;
    setChanges((old) => [...old.filter((item) => item.key !== normalized.key), normalized]);
  };
  const update = (change: Extract<Change, { type: 'rename' | 'archive' }>) =>
    saveListItem(baseline.current ?? query.data, change, updateItem, query.refetch);
  const saveDraft = async () => {
    if (blocked) throw new Error('List is unavailable or changed');
    const fresh = await query.refetch();
    if (!permission.current || fresh.isError || !fresh.data || !baseline.current || listConflict(baseline.current, fresh.data, applied)) {
      if (fresh.data && !fresh.isError && baseline.current && listConflict(baseline.current, fresh.data, applied)) setApplied([]);
      setError(fresh.isError ? loadError : t('crews:stale', 'Someone changed this since you opened it. Reload and try again.'));
      throw new Error('List is unavailable or changed');
    }
    if (!permission.current) throw new Error('Permission changed');
    let pending = changes;
    if (editing) {
      const added = pending.find((change) => change.type === 'add' && change.key === editing.id);
      const rename: Change = added?.type === 'add'
        ? { ...added, label: editing.label.trim(), error: undefined }
        : { key: `rename-${editing.id}`, type: 'rename', id: editing.id, label: editing.label.trim() };
      pending = [...pending.filter((change) => change.key !== rename.key), rename];
    }
    if (newLabel) pending = [...pending, { key: `add-${crypto.randomUUID()}`, type: 'add', label: newLabel.trim() }];
    setChanges(pending);
    setEditing(null);
    setNewLabel('');
    let failed = false;
    for (const change of pending) {
      if (!permission.current) throw new Error('Permission changed');
      try {
        if (change.type === 'add') await add(change.label);
        else {
          const saved = await update(change);
          if (query.data) {
            if (confirmedCache.current?.data !== query.data) confirmedCache.current = { data: query.data, rows: new Map() };
            confirmedCache.current.rows.set(saved.id, saved);
          }
          baseline.current = baseline.current?.map((row) => row.id === saved.id ? { ...row, ...saved } : row);
        }
        setChanges((old) => old.filter((item) => item.key !== change.key));
        setApplied((old) => [...old.filter((item) => item.key !== change.key), change]);
      } catch (err) {
        failed = true;
        setChanges((old) => old.map((item) => item.key === change.key ? { ...item, error: message(err) } : item));
        break;
      }
    }
    if (failed) throw new Error('List save failed');
  };
  const count = changes.length + Number(Boolean(newLabel)) + Number(Boolean(editing && !changes.some((c) => c.key === editing.id || c.key === `rename-${editing.id}`)));
  const baseline = useRef<readonly Row[] | undefined>(undefined);
  if (!count) baseline.current = undefined;
  else if (!baseline.current && query.data && !query.isError) baseline.current = query.data.map((row) => ({ ...row }));
  const confirmedCache = useRef<{ data: readonly Row[]; rows: Map<string, Row> } | null>(null);
  if (!count) confirmedCache.current = null;
  const cachedRows = query.data && confirmedCache.current?.data === query.data
    ? query.data.map((row) => confirmedCache.current?.rows.get(row.id) ?? row) : query.data;
  const blocked = !canManage || query.isError || !cachedRows || !baseline.current || listConflict(baseline.current, cachedRows, applied);
  useSettingsSaveEntry(shared ? { dirty: count > 0, ...(countChanges ? { count } : {}), invalid: blocked || Boolean((newLabel && !newLabel.trim()) || (editing && !editing.label.trim())), save: saveDraft, reset: () => { setChanges([]); setNewLabel(''); setEditing(null); setError(undefined); } } : null);

  const lastRows = useRef(query.data);
  if (query.data) lastRows.current = query.data;
  useEffect(() => {
    if (!query.data || query.isError) return;
    const data = query.data;
    if (baseline.current) {
      const known = new Set(baseline.current.map((row) => row.id));
      const confirmed = data.filter((row) => !known.has(row.id) && applied.some((change) => change.type === 'add' && change.label === row.label));
      if (confirmed.length) baseline.current = [...baseline.current, ...confirmed.map((row) => ({ ...row }))];
    }
    setApplied((old) => {
      const remaining = old.filter((change) => {
        if (change.type === 'add') return !data.some((row) => row.label === change.label);
        const row = data.find((item) => item.id === change.id);
        if (!row) return true;
        return change.type === 'rename' ? row.label !== change.label : Boolean(row.archived_at) !== change.archived;
      });
      return remaining.length === old.length ? old : remaining;
    });
  }, [query.data, query.isError, applied, count]);

  // Successful writes remain visible if a refetch fails or returns an older snapshot.
  const overlays = [...applied, ...changes];
  const rows = (lastRows.current ?? []).map((item) => {
    const rename = overlays.filter((c): c is Extract<Change, { type: 'rename' }> => c.type === 'rename' && c.id === item.id).at(-1);
    const archive = overlays.filter((c): c is Extract<Change, { type: 'archive' }> => c.type === 'archive' && c.id === item.id).at(-1);
    return { ...item, label: rename?.label ?? item.label, archived_at: archive ? (archive.archived ? 'draft' : null) : item.archived_at };
  });
  const additions = overlays.filter((c): c is Extract<Change, { type: 'add' }> => c.type === 'add' && (changes.some((pending) => pending.key === c.key) || !rows.some((row) => row.label === c.label)));

  const run = async (work: () => Promise<unknown>, after?: () => void) => {
    setError(undefined);
    if (!canManage || query.isError || !query.data) { setError(loadError); return; }
    try { await work(); after?.(); onSaved(); }
    catch (err) {
      setError(message(err));
    }
  };

  return {
    shared, busy, error, blocked, count, rows, changes, additions, run, stage, update,
    /** The list was read at least once. */
    loaded: Boolean(lastRows.current),
    newLabel, setNewLabel, editing, setEditing,
    dropChange: (key: string) => setChanges((old) => old.filter((item) => item.key !== key)),
  };
}
