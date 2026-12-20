import React, { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FieldError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useSiteReportList, useSiteReportListMutations } from '@/src/hooks/useSiteReportLists';
import { SettingsSaveContext, useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import type { DsrListKind } from '@/src/lib/db/dailySiteReports';

type Change =
  | { key: string; type: 'add'; label: string; error?: string }
  | { key: string; type: 'rename'; id: string; label: string; error?: string }
  | { key: string; type: 'archive'; id: string; archived: boolean; error?: string };

/**
 * Administration › Projects › Site report lists (#2621, FR-DSR-003/004, migration 1040): the idle reasons and weather
 * conditions offered on a site report. An Admin adds, renames and archives/restores; everyone else reads nothing here.
 * Admin-only via `can('manage', 'siteReportLists')` (UX); the Admin-only row rules are the authority (ADR-0016).
 */
function ListEditor({ kind, title }: { kind: DsrListKind; title: string }) {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const query = useSiteReportList(kind);
  const m = useSiteReportListMutations(kind);
  const [newLabel, setNewLabel] = useState('');
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const [error, setError] = useState<string>();
  const shared = useContext(SettingsSaveContext) !== null;
  const busy = useSettingsSaveBusy();
  const [changes, setChanges] = useState<Change[]>([]);
  const [applied, setApplied] = useState<Change[]>([]);

  const message = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    return detail?.includes('duplicate') || headline.toLowerCase().includes('already') ? t('admin.siteReportLists.duplicate', 'That name is already in the list') : (detail || headline);
  };
  const stage = (change: Change) => setChanges((old) => [...old.filter((item) => item.key !== change.key), change]);
  const saveDraft = async () => {
    let pending = changes;
    if (editing) {
      const added = pending.find((change) => change.type === 'add' && change.key === editing.id);
      const rename: Change = added?.type === 'add'
        ? { ...added, label: editing.label, error: undefined }
        : { key: `rename-${editing.id}`, type: 'rename', id: editing.id, label: editing.label };
      pending = [...pending.filter((change) => change.key !== rename.key), rename];
    }
    if (newLabel) pending = [...pending, { key: `add-${crypto.randomUUID()}`, type: 'add', label: newLabel }];
    setChanges(pending);
    setEditing(null);
    setNewLabel('');
    let failed = false;
    for (const change of pending) {
      try {
        if (change.type === 'add') await m.add.mutateAsync(change.label);
        else if (change.type === 'rename') await m.rename.mutateAsync({ id: change.id, label: change.label });
        else await m.archive.mutateAsync({ id: change.id, archived: change.archived });
        setChanges((old) => old.filter((item) => item.key !== change.key));
        setApplied((old) => [...old.filter((item) => item.key !== change.key), change]);
      } catch (err) {
        failed = true;
        setChanges((old) => old.map((item) => item.key === change.key ? { ...item, error: message(err) } : item));
      }
    }
    if (failed) throw new Error('List save failed');
  };
  const dirtyInput = Boolean(newLabel || editing);
  useSettingsSaveEntry(shared ? { dirty: changes.length > 0 || dirtyInput, invalid: Boolean((newLabel && !newLabel.trim()) || (editing && !editing.label.trim())), save: saveDraft, reset: () => { setChanges([]); setNewLabel(''); setEditing(null); setError(undefined); } } : null);

  const lastRows = useRef(query.data);
  if (query.data) lastRows.current = query.data;
  useEffect(() => {
    if (!query.data || query.isError) return;
    const data = query.data;
    setApplied((old) => {
      const remaining = old.filter((change) => {
        if (change.type === 'add') return !data.some((row) => row.label === change.label);
        const row = data.find((item) => item.id === change.id);
        if (!row) return true;
        return change.type === 'rename' ? row.label !== change.label : Boolean(row.archived_at) !== change.archived;
      });
      return remaining.length === old.length ? old : remaining;
    });
  }, [query.data, query.isError, applied]);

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
    try { await work(); after?.(); toast(t('admin.siteReportLists.saved', 'List saved'), undefined, 'success'); }
    catch (err) {
      setError(message(err));
    }
  };

  return (
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      <h3 className="text-base font-semibold">{title}</h3>
      {error && <FieldError id={`srl-error-${kind}`}>{error}</FieldError>}
      {query.isError && <ListState variant="error" title={t('admin.siteReportLists.loadError', "Couldn't load the list")} onRetry={() => void query.refetch()} />}
      {!lastRows.current && query.isError ? null : !lastRows.current ? (
        <ListState variant="loading" rows={2} />
      ) : rows.length === 0 && additions.length === 0 ? (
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
                    void run(() => m.rename.mutateAsync({ id: item.id, label: editing.label }), () => setEditing(null));
                  }
                }}>
                  <TextField label={t('admin.siteReportLists.renameFor', 'Name for {{name}}', { name: item.label })} hideLabel value={editing.label} onChange={(v) => setEditing({ id: item.id, label: v })} />
                  <Button type="submit" variant="primary" disabled={!editing.label.trim() || m.rename.isPending}>{t('admin.siteReportLists.save', 'Save')}</Button>
                  <Button type="button" variant="outline" onClick={() => setEditing(null)}>{t('admin.siteReportLists.cancel', 'Cancel')}</Button>
                </form>
              ) : (
                <>
                  <span className={item.archived_at ? 'text-muted-foreground' : 'text-foreground'}>
                    {item.label}{item.archived_at ? ` · ${t('admin.siteReportLists.archived', 'Archived')}` : ''}
                  </span>
                  <span className="flex gap-2">
                    <Button variant="outline" size="sm" aria-label={`${t('admin.siteReportLists.rename', 'Rename')} ${item.label}`} onClick={() => setEditing({ id: item.id, label: item.label })}>{t('admin.siteReportLists.rename', 'Rename')}</Button>
                    <Button variant="outline" size="sm" disabled={m.archive.isPending}
                      aria-label={`${item.archived_at ? t('admin.siteReportLists.restore', 'Restore') : t('admin.siteReportLists.archive', 'Archive')} ${item.label}`}
                      onClick={() => shared ? stage({ key: `archive-${item.id}`, type: 'archive', id: item.id, archived: !item.archived_at }) : void run(() => m.archive.mutateAsync({ id: item.id, archived: !item.archived_at }))}>
                      {item.archived_at ? t('admin.siteReportLists.restore', 'Restore') : t('admin.siteReportLists.archive', 'Archive')}
                    </Button>
                  </span>
                </>
              )}
              {changes.filter((change) => change.type !== 'add' && change.id === item.id && change.error).map((change) => <FieldError key={change.key} id={`srl-${change.key}`}>{change.error}</FieldError>)}
            </li>
          ))}
          {additions.map((change) => <li key={change.key} className="flex flex-wrap items-center gap-2 py-2">
            {editing?.id === change.key ? <form className="flex flex-1 items-end gap-2" onSubmit={(e) => { e.preventDefault(); stage({ ...change, label: editing.label, error: undefined }); setEditing(null); }}>
              <TextField label={t('admin.siteReportLists.renameFor', 'Name for {{name}}', { name: change.label })} hideLabel value={editing.label} onChange={(label) => setEditing({ id: change.key, label })} />
              <Button type="submit" variant="primary" disabled={!editing.label.trim()}>{t('admin.siteReportLists.save', 'Save')}</Button>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>{t('admin.siteReportLists.cancel', 'Cancel')}</Button>
            </form> : <>{change.label}{changes.some((item) => item.key === change.key) && <><Button variant="outline" size="sm" aria-label={`${t('admin.siteReportLists.rename', 'Rename')} ${change.label}`} onClick={() => setEditing({ id: change.key, label: change.label })}>{t('admin.siteReportLists.rename', 'Rename')}</Button><Button variant="outline" size="sm" onClick={() => setChanges((old) => old.filter((item) => item.key !== change.key))}>{t('admin.siteReportLists.cancel', 'Cancel')}</Button></>}</>}
            {change.error && <FieldError id={`srl-${change.key}`}>{change.error}</FieldError>}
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
        <TextField label={t('admin.siteReportLists.addLabel', 'New {{list}} entry', { list: title.toLowerCase() })} value={newLabel} onChange={setNewLabel} />
        <Button type="submit" variant="primary" disabled={!newLabel.trim() || m.add.isPending}>{t('admin.siteReportLists.add', 'Add')}</Button>
      </form>
    </fieldset>
  );
}

const SiteReportLists: React.FC = () => {
  const { t } = useTranslation('administration');
  const may = usePermission();
  if (!may('manage', 'siteReportLists')) return null;
  return (
    <section id="site-report-lists" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="site-report-lists-heading">
      <div>
      <h2 id="site-report-lists-heading" className="text-group font-semibold tracking-[-0.01em]">{t('admin.siteReportLists.title', 'Site report lists')}</h2>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('admin.siteReportLists.helper', 'The choices offered on a site report. Archiving hides a choice from new reports; reports that already use it keep it.')}</p>
      </div><div className="grid min-w-0 gap-6">
        <ListEditor kind="idle" title={t('admin.siteReportLists.idle', 'Idle reasons')} />
        <ListEditor kind="weather" title={t('admin.siteReportLists.weather', 'Weather conditions')} />
      </div>
    </section>
  );
};
export default SiteReportLists;
