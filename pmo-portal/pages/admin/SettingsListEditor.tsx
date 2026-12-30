import type { ListUpdate } from './settingsListConflict';
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { FieldError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useKeptListDraft } from './useKeptListDraft';
import { useAuth } from '@/src/auth/useAuth';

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
  const { shared, busy, error, blocked, count, rows, changes, additions, run, stage, update, loaded, newLabel, setNewLabel, editing, setEditing, dropChange } = useKeptListDraft({
    query, canManage, loadError, countChanges: true,
    add: m.add.mutateAsync,
    updateItem: m.updateItem.mutateAsync,
    message: (err) => {
      const { headline, detail, classification } = classifyMutationError(err);
      return classification === 'duplicate' ? duplicate : (detail || headline);
    },
    onSaved: () => toast(saved, undefined, 'success'),
  });
  useEffect(() => { onDirtyChange?.(count > 0); }, [count, onDirtyChange]);

  return (
    <fieldset disabled={busy || !canManage} className="min-w-0 space-y-3">
      {title && <h3 className="text-base font-semibold">{title}</h3>}
      {loaded && notice?.(rows.filter((row) => !row.archived_at).length + additions.length)}
      {count > 0 && blocked && <FieldError id={`srl-blocked-${kind}`}>{!canManage ? t('common:ui.accessDenied.title') : t('crews:stale', 'Someone changed this since you opened it. Reload and try again.')}</FieldError>}
      {error && <FieldError id={`srl-error-${kind}`}>{error}</FieldError>}
      {query.isError && <ListState variant="error" title={loadError} onRetry={() => void query.refetch()} />}
      {!loaded && query.isError ? null : !loaded ? (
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
            </form> : <>{change.label}{changes.some((item) => item.key === change.key) && <><Button variant="outline" size="sm" aria-label={`${labels.rename} ${change.label}`} onClick={() => setEditing({ id: change.key, label: change.label, original: change.label })}>{labels.rename}</Button><Button variant="outline" size="sm" onClick={() => dropChange(change.key)}>{labels.cancel}</Button></>}</>}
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
