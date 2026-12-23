import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { useSettingsListDrafts } from './useSettingsListDrafts';
import { Table } from '@/src/components/shadcn/table';
import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { TextArea, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useWorkOrderListEntries, WORK_ORDER_LISTS_KEY } from '@/src/hooks/useWorkOrderLists';
import {
  workOrderListRepository, LIST_CODE_MAX, LIST_DESCRIPTION_MAX, LIST_NAME_MAX, type WorkOrderListEntry, type WorkOrderListInput, type WorkOrderListKind,
} from '@/src/lib/repositories/workOrderLists';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

/**
 * #2668 (FR-WAG-001/002): the organisation's own work-order areas and groups. An Admin adds, renames and archives an
 * entry; everyone else reads. RLS (1382) is the authority; `can()` is UX. Archive is a soft-archive (ADR-0018): a work
 * order that already names the entry keeps it. Nothing is coded: the entries are the client's data.
 */
type FormTarget = { mode: 'create' } | { mode: 'edit'; row: WorkOrderListEntry };

const ListSection: React.FC<{ kind: WorkOrderListKind }> = ({ kind }) => {
  const { t } = useTranslation(['workOrders']);
  const may = usePermission();
  const { toast } = useToast();
  const qc = useQueryClient();
  const query = useWorkOrderListEntries(kind);
  const [form, setForm] = useState<FormTarget | null>(null);
  const [archiveFor, setArchiveFor] = useState<WorkOrderListEntry | null>(null);
  const canCreate = may('create', 'workOrderList');
  const canEdit = may('edit', 'workOrderList');
  const canArchive = may('archive', 'workOrderList');

  const refusals = {
    '23505': t('workOrders:lists.duplicateCode', 'Another live entry already uses this code.'),
    '42501': t('workOrders:lists.adminOnly', 'Only an Admin can change this list.'),
  };
  const invalidate = () => qc.invalidateQueries({ queryKey: [WORK_ORDER_LISTS_KEY] });
  const save = useMutation({
    mutationFn: async ({ target, input }: { target: FormTarget; input: WorkOrderListInput }) => {
      if (target.mode === 'create') await workOrderListRepository.create(kind, input);
      else await workOrderListRepository.update(kind, target.row.id, input);
    },
    onSuccess: invalidate,
  });
  const archive = useMutation({ mutationFn: (id: string) => workOrderListRepository.archive(kind, id), onSuccess: invalidate });

  const title = kind === 'area' ? t('workOrders:lists.areaTitle', 'Work order areas') : t('workOrders:lists.groupTitle', 'Work order groups');
  const persisted = (query.data ?? []).filter((row) => !row.archived_at);
  const drafts = useSettingsListDrafts<WorkOrderListEntry, WorkOrderListInput>(persisted, {
    canCreate, canEdit, canArchive, refusals,
    loading: query.isError || !query.data, refreshing: query.isFetching, busy: save.isPending || archive.isPending,
    conflict: t('administration:pageSave.listConflict', 'This entry changed or was removed. Reset the draft and review the current list.'),
    unavailable: t('administration:pageSave.listUnavailable', 'This change cannot be saved while the list or permission is unavailable.'),
    makeRow: (id, input) => ({ id, archived_at: null, ...input }),
    write: save.mutateAsync,
    archive: archive.mutateAsync,
  });
  const rows = drafts.rows;
  const addButton = canCreate && <Button disabled={drafts.saving || query.isError || !query.data || query.isFetching} variant="outline" size="sm" onClick={() => setForm({ mode: 'create' })}>{t('workOrders:lists.add', 'Add')}</Button>;

  const runArchive = async () => {
    if (!archiveFor) return;
    if (!canArchive || query.isError || !query.data || query.isFetching || save.isPending || archive.isPending || drafts.saving) return;
    if (drafts.deferred) {
      drafts.archive(archiveFor);
      setArchiveFor(null);
      return;
    }
    try {
      await archive.mutateAsync(archiveFor.id);
      toast(t('workOrders:lists.archived', 'Archived'), archiveFor.name, 'success');
      setArchiveFor(null);
    } catch (error) {
      const { headline, detail } = classifyMutationError(error, refusals);
      toast(headline, detail, 'warning');
    }
  };

  return <section aria-label={title} data-testid={`wo-list-${kind}`} className="grid gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6">
    <div>
      <h3 className="text-base font-semibold">{title}</h3>
    </div>
    <div className="min-w-0 space-y-3">
    {rows.length > 0 && addButton}
    {query.isError && <ListState variant="error" title={t('workOrders:lists.loadError', 'The list could not be loaded.')} onRetry={() => void query.refetch()} />}
    {!query.data && !drafts.changes.size ? (
      <ListState variant="loading" rows={2} />
    ) : rows.length === 0 ? (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-muted-foreground">{t('workOrders:lists.empty', 'None yet')}</span>
        {addButton}
      </div>
    ) : (
      <Table containerClassName="contents" className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th scope="col" className="py-2 pr-4 font-normal">{t('workOrders:lists.code', 'Code')}</th>
            <th scope="col" className="py-2 pr-4 font-normal">{t('workOrders:lists.name', 'Name')}</th>
            {(canEdit || canArchive || drafts.changes.size > 0) && <th scope="col" className="py-2 font-normal"><span className="sr-only">{t('workOrders:lists.actions', 'Actions')}</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-border">
              <td className="py-2 pr-4 font-medium">{row.code}
                {drafts.changes.has(row.id) && <span className="block text-control text-muted-foreground">
                  {drafts.changes.get(row.id)?.kind === 'archive' ? t('administration:pageSave.pendingArchive', 'Will be archived') : t('administration:pageSave.changed', 'Changed')}
                </span>}
                {drafts.conflict(row.id) && <span role="alert" className="block text-destructive-text">{t('administration:pageSave.listConflict', 'This entry changed or was removed. Reset the draft and review the current list.')}</span>}
                {!drafts.conflict(row.id) && drafts.changes.get(row.id)?.error && <span role="alert" className="block text-destructive-text">{drafts.changes.get(row.id)?.error}</span>}
              </td>
              <td className="py-2 pr-4">{row.name}{row.description ? <span className="block text-muted-foreground">{row.description}</span> : null}</td>
              {(canEdit || canArchive || drafts.changes.size > 0) && <td className="py-2 text-right">
                <div className="flex justify-end gap-1.5">
                  {drafts.changes.has(row.id) && <Button disabled={drafts.saving} variant="ghost" size="sm" onClick={() => drafts.remove(row.id)}>{t('administration:pageSave.reset', 'Reset')}</Button>}
                  {canEdit && drafts.changes.get(row.id)?.kind !== 'archive' && <Button disabled={drafts.saving} variant="ghost"  size="sm" aria-label={t('workOrders:lists.editLabel', 'Edit {{name}}', { name: row.name })} onClick={() => setForm({ mode: 'edit', row })}>{t('workOrders:lists.edit', 'Edit')}</Button>}
                  {canArchive && !drafts.changes.has(row.id) && <Button disabled={drafts.saving} variant="ghost"  size="sm" aria-label={t('workOrders:lists.archiveLabel', 'Archive {{name}}', { name: row.name })} onClick={() => setArchiveFor(row)}>{t('workOrders:lists.archive', 'Archive')}</Button>}
                </div>
              </td>}
            </tr>
          ))}
        </tbody>
      </Table>
    )}
    </div>
    {form && <EntryForm kind={kind} target={form} pending={save.isPending || drafts.saving} refusals={refusals}
      onClose={() => setForm(null)}
      onSave={async (input) => {
        if ((form.mode === 'create' ? !canCreate : !canEdit) || query.isError || !query.data || query.isFetching || save.isPending || archive.isPending || drafts.saving) {
          throw new Error(t('administration:pageSave.listUnavailable', 'This change cannot be saved while the list or permission is unavailable.'));
        }
        if (drafts.deferred) {
          drafts.edit(form, input);
          setForm(null);
          return;
        }
        await save.mutateAsync({ target: form, input });
        toast(t('workOrders:lists.saved', 'Saved'), input.name, 'success');
        setForm(null);
      }} />}
    <ConfirmDialog open={Boolean(archiveFor)} tone="default"
      title={t('workOrders:lists.confirmArchiveTitle', 'Archive {{name}}?', { name: archiveFor?.name ?? '' })}
      description={t('workOrders:lists.confirmArchiveDescription', 'It leaves the pickers. Work orders that already name it keep it.')}
      confirmLabel={t('workOrders:lists.confirmArchive', 'Archive')}
      loading={archive.isPending} onConfirm={() => void runArchive()} onCancel={() => setArchiveFor(null)} />
  </section>;
};

const EntryForm: React.FC<{
  kind: WorkOrderListKind;
  target: FormTarget;
  pending: boolean;
  refusals: Record<string, string>;
  onClose: () => void;
  onSave: (input: WorkOrderListInput) => Promise<void>;
}> = ({ kind, target, pending, refusals, onClose, onSave }) => {
  const { t } = useTranslation(['workOrders']);
  const initial = target.mode === 'edit' ? { code: target.row.code, name: target.row.name, description: target.row.description ?? '' } : { code: '', name: '', description: '' };
  const [code, setCode] = useState(initial.code);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const input = { code: code.trim(), name: name.trim(), ...(kind === 'area' ? { description: description.trim() } : {}) };
  const codeError = input.code.length > LIST_CODE_MAX ? t('workOrders:lists.tooLong', 'Use {{max}} characters or fewer.', { max: LIST_CODE_MAX }) : undefined;
  const nameError = input.name.length > LIST_NAME_MAX ? t('workOrders:lists.tooLong', 'Use {{max}} characters or fewer.', { max: LIST_NAME_MAX }) : undefined;
  const descriptionError = (input.description ?? '').length > LIST_DESCRIPTION_MAX ? t('workOrders:lists.tooLong', 'Use {{max}} characters or fewer.', { max: LIST_DESCRIPTION_MAX }) : undefined;
  const unchanged = target.mode === 'edit' && input.code === target.row.code && input.name === target.row.name && (input.description ?? '') === (kind === 'area' ? (target.row.description ?? '') : '');
  const missing = !input.code || !input.name || unchanged;
  const wrongFormat = Boolean(codeError || nameError || descriptionError); // shown at its field; the primary stays enabled and the press moves focus there
  return <EntityFormModal open
    title={target.mode === 'create' ? t('workOrders:lists.addTitle', 'Add an entry') : t('workOrders:lists.editTitle', 'Edit entry')}
    submitLabel={target.mode === 'create' ? t('workOrders:lists.add', 'Add') : t('workOrders:lists.save', 'Save')}
    submitDisabled={missing || pending} loading={pending}
    dirty={input.code !== initial.code || input.name !== initial.name || (input.description ?? '') !== (kind === 'area' ? initial.description : '')} submitError={submitError}
    onClose={onClose}
    onSubmit={(e) => {
      e.preventDefault();
      if (missing) return;
      if (wrongFormat) { focusFirstInvalid(); return; }
      setSubmitError(null);
      onSave(input).catch((error: unknown) => setSubmitError(classifyMutationError(error, refusals)));
    }}>
    <FormGrid>
      <TextField id="wo-list-code" label={t('workOrders:lists.code', 'Code')} value={code} onChange={setCode} required error={codeError} autoComplete="off" />
      <TextField id="wo-list-name" label={t('workOrders:lists.name', 'Name')} value={name} onChange={setName} required error={nameError} autoComplete="off" />
    </FormGrid>
    {kind === 'area' && (
      <TextArea id="wo-list-description" label={t('workOrders:lists.description', 'Description (optional)')} value={description} onChange={setDescription}
        error={descriptionError} maxLength={LIST_DESCRIPTION_MAX} />
    )}
  </EntityFormModal>;
};

export default function WorkOrderLists() {
  const { t } = useTranslation(['workOrders']);
  return <div className="space-y-6">
    <p className="max-w-2xl text-sm text-muted-foreground">{t('workOrders:lists.hint', 'Your organisation’s own list. Work orders can name one; the work-order list can be grouped by it.')}</p>
    <div className="divide-y divide-border">
      <div className="py-3"><ListSection kind="area" /></div>
      <div className="py-3"><ListSection kind="group" /></div>
    </div>
  </div>;
}
