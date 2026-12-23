import type { ListUpdate } from './settingsListConflict';
import React, { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FieldError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { SettingsSaveContext, useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { listConflict, saveListItem } from './settingsListConflict';
import { useAuth } from '@/src/auth/useAuth';

type Change =
  | { key: string; type: 'add'; label: string; error?: string }
  | { key: string; type: 'rename'; id: string; label: string; error?: string }
  | { key: string; type: 'archive'; id: string; archived: boolean; error?: string };

type Row = { id: string; label: string; archived_at: string | null };
type Write<T> = { isPending: boolean; mutateAsync: (value: T) => Promise<unknown> };
interface Props {
  query: { data: readonly Row[] | undefined; isError: boolean; refetch: () => Promise<{ data?: readonly Row[]; isError: boolean }> };
  mutations: { add: Write<string>; updateItem: { isPending: boolean; mutateAsync: (value: ListUpdate) => Promise<Row> } };
  kind: string;
  title?: string;
  addLabel: string;
  saved: string;
  duplicate: string;
  loadError: string;
  notice?: (count: number) => React.ReactNode;
  canManage?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}

export default function SettingsListEditor(props: Props) {
  const user = useAuth().currentUser;
  return <ListDraft key={JSON.stringify([user?.org_id, user?.id, props.kind])} {...props} />;
}

function ListDraft({ query, mutations: m, kind, title, addLabel, saved, duplicate, loadError, notice, canManage = true, onDirtyChange }: Props) {
  const { t } = useTranslation('administration');
  const labels = {
    add: kind === 'issue-types' ? t('admin.issueTypes.add', 'Add') : t('admin.siteReportLists.add', 'Add'),
    archive: kind === 'issue-types' ? t('admin.issueTypes.archive', 'Archive') : t('admin.siteReportLists.archive', 'Archive'),
    restore: kind === 'issue-types' ? t('admin.issueTypes.restore', 'Restore') : t('admin.siteReportLists.restore', 'Restore'),
    archived: kind === 'issue-types' ? t('admin.issueTypes.archived', 'Archived') : t('admin.siteReportLists.archived', 'Archived'),
    save: kind === 'issue-types' ? t('admin.issueTypes.save', 'Save') : t('admin.siteReportLists.save', 'Save'),
    cancel: kind === 'issue-types' ? t('admin.issueTypes.cancel', 'Cancel') : t('admin.siteReportLists.cancel', 'Cancel'),
    rename: kind === 'issue-types' ? t('admin.issueTypes.rename', 'Rename') : t('admin.siteReportLists.rename', 'Rename'),
    renameFor: (name: string) => kind === 'issue-types' ? t('admin.issueTypes.renameFor', 'Name for {{name}}', { name }) : t('admin.siteReportLists.renameFor', 'Name for {{name}}', { name }),
  };
  const { toast } = useToast();
  const [newLabel, setNewLabel] = useState('');
  const [editing, setEditing] = useState<{ id: string; label: string; original: string } | null>(null);
  const [error, setError] = useState<string>();
  const shared = useContext(SettingsSaveContext) !== null;
  const busy = useSettingsSaveBusy();
  const [changes, setChanges] = useState<Change[]>([]);
  const [applied, setApplied] = useState<Change[]>([]);
  const permission = useRef(canManage);
  permission.current = canManage;

  const message = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    return detail?.includes('duplicate') || headline.toLowerCase().includes('already') ? duplicate : (detail || headline);
  };
  const stage = (change: Change) => {
    const normalized = change.type !== 'archive' ? { ...change, label: change.label.trim() } : change;
    setChanges((old) => [...old.filter((item) => item.key !== normalized.key), normalized]);
  };
  const update = (change: Extract<Change, { type: 'rename' | 'archive' }>) =>
    saveListItem(baseline.current ?? query.data, change, m.updateItem.mutateAsync, query.refetch);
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
        if (change.type === 'add') await m.add.mutateAsync(change.label);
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
  useEffect(() => { onDirtyChange?.(count > 0); }, [count, onDirtyChange]);
  useSettingsSaveEntry(shared ? { dirty: count > 0, count, invalid: blocked || Boolean((newLabel && !newLabel.trim()) || (editing && !editing.label.trim())), save: saveDraft, reset: () => { setChanges([]); setNewLabel(''); setEditing(null); setError(undefined); } } : null);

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
    try { await work(); after?.(); toast(saved, undefined, 'success'); }
    catch (err) {
      setError(message(err));
    }
  };

  return (
    <fieldset disabled={busy || !canManage} className="min-w-0 space-y-3">
      {title && <h3 className="text-base font-semibold">{title}</h3>}
      {lastRows.current && notice?.(rows.filter((row) => !row.archived_at).length + additions.length)}
      {count > 0 && blocked && <FieldError id={`srl-blocked-${kind}`}>{!canManage ? t('common:ui.accessDenied.title') : t('crews:stale', 'Someone changed this since you opened it. Reload and try again.')}</FieldError>}
      {error && <FieldError id={`srl-error-${kind}`}>{error}</FieldError>}
      {query.isError && <ListState variant="error" title={loadError} onRetry={() => void query.refetch()} />}
      {!lastRows.current && query.isError ? null : !lastRows.current ? (
        <ListState variant="loading" rows={2} />
      ) : !notice && rows.length === 0 && additions.length === 0 ? (
        <p className="text-control text-muted-foreground">{t('admin.siteReportLists.empty', 'Nothing listed yet')}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              {editing?.id === item.id ? (
                <form className="flex flex-1 items-end gap-2" onSubmit={(e) => {
                  e.preventDefault();
                  if (shared) {
                    stage({ key: `rename-${item.id}`, type: 'rename', id: item.id, label: editing.label });
                    setEditing(null);
                  } else {
                    void run(() => update({ key: item.id, type: 'rename', id: item.id, label: editing.label }), () => setEditing(null));
                  }
                }}>
                  <TextField label={labels.renameFor(item.label)} hideLabel value={editing.label} onChange={(v) => setEditing({ id: item.id, label: v, original: editing.original })} />
                  <SettingsChangedMark changed={shared && editing.label !== editing.original} />
                  <Button type="submit" variant="primary" disabled={!editing.label.trim() || m.updateItem.isPending}>{labels.save}</Button>
                  <Button type="button" variant="outline" onClick={() => setEditing(null)}>{labels.cancel}</Button>
                </form>
              ) : (
                <>
                  <span className={item.archived_at ? 'text-muted-foreground' : 'text-foreground'}>
                    {item.label}{item.archived_at ? ` · ${labels.archived}` : ''}
                  </span>
                  <span className="flex gap-2">
                    <Button variant="outline" size="sm" aria-label={`${labels.rename} ${item.label}`} onClick={() => setEditing({ id: item.id, label: item.label, original: item.label })}>{labels.rename}</Button>
                    <Button variant="outline" size="sm" disabled={m.updateItem.isPending}
                      aria-label={`${item.archived_at ? labels.restore : labels.archive} ${item.label}`}
                      onClick={() => shared ? stage({ key: `archive-${item.id}`, type: 'archive', id: item.id, archived: !item.archived_at }) : void run(() => update({ key: item.id, type: 'archive', id: item.id, archived: !item.archived_at }))}>
                      {item.archived_at ? labels.restore : labels.archive}
                    </Button>
                  </span>
                </>
              )}
              <SettingsChangedMark changed={changes.some((change) => change.type !== 'add' && change.id === item.id)} />
              {changes.filter((change) => change.type !== 'add' && change.id === item.id && change.error).map((change) => <FieldError key={change.key} id={`srl-${kind}-${change.key}`}>{change.error}</FieldError>)}
            </li>
          ))}
          {additions.map((change) => <li key={change.key} className="flex flex-wrap items-center gap-2 py-2">
            {editing?.id === change.key ? <form className="flex flex-1 items-end gap-2" onSubmit={(e) => { e.preventDefault(); stage({ ...change, label: editing.label, error: undefined }); setEditing(null); }}>
              <TextField label={labels.renameFor(change.label)} hideLabel value={editing.label} onChange={(label) => setEditing({ id: change.key, label, original: change.label })} />
              <SettingsChangedMark changed={shared && editing.label !== change.label} />
              <Button type="submit" variant="primary" disabled={!editing.label.trim()}>{labels.save}</Button>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>{labels.cancel}</Button>
            </form> : <>{change.label}{changes.some((item) => item.key === change.key) && <><Button variant="outline" size="sm" aria-label={`${labels.rename} ${change.label}`} onClick={() => setEditing({ id: change.key, label: change.label, original: change.label })}>{labels.rename}</Button><Button variant="outline" size="sm" onClick={() => setChanges((old) => old.filter((item) => item.key !== change.key))}>{labels.cancel}</Button></>}</>}
            <SettingsChangedMark changed={changes.some((item) => item.key === change.key)} />
            {change.error && <FieldError id={`srl-${kind}-${change.key}`}>{change.error}</FieldError>}
          </li>)}
        </ul>
      )}
      <form className="flex items-end gap-2" onSubmit={(e) => {
        e.preventDefault();
        if (shared) {
          stage({ key: `add-${crypto.randomUUID()}`, type: 'add', label: newLabel });
          setNewLabel('');
        } else {
          void run(() => m.add.mutateAsync(newLabel), () => setNewLabel(''));
        }
      }}>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <TextField label={addLabel} value={newLabel} onChange={setNewLabel} />
          <SettingsChangedMark changed={shared && newLabel.trim() !== ''} />
        </div>
        <Button type="submit" variant="primary" disabled={!newLabel.trim() || m.add.isPending}>{labels.add}</Button>
      </form>
    </fieldset>
  );
}
