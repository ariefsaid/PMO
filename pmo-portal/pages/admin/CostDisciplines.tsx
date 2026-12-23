import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { useSettingsListDrafts } from './useSettingsListDrafts';
import { Table } from '@/src/components/shadcn/table';
import React, { useState } from 'react';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useCostDisciplines } from '@/src/hooks/useWorkOrderCosts';
import {
  workOrderCostRepository, DISCIPLINE_CODE_MAX, DISCIPLINE_NAME_MAX, type CostDiscipline, type CostDisciplineInput,
} from '@/src/lib/repositories/workOrderCosts';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

/**
 * #2623 (FR-WCA-010/011, AC-WCA-017): the organisation's cost disciplines — the list every cost form's discipline picker
 * offers. An Admin adds, renames and archives one; everyone else reads it. RLS (0950) is the authority; `can()` is UX.
 * Archive is a soft-archive (ADR-0018): a cost line that already names the discipline keeps it.
 */
type FormTarget = { mode: 'create' } | { mode: 'edit'; row: CostDiscipline };

export default function CostDisciplines() {
  const { t } = useTranslation(['common', 'workOrderCost']);
  const may = usePermission();
  const { toast } = useToast();
  const qc = useQueryClient();
  const query = useCostDisciplines();
  const [form, setForm] = useState<FormTarget | null>(null);
  const [archiveFor, setArchiveFor] = useState<CostDiscipline | null>(null);
  const canCreate = may('create', 'costDiscipline');
  const canEdit = may('edit', 'costDiscipline');
  const canArchive = may('archive', 'costDiscipline');

  const refusals = {
    '23505': t('workOrderCost:disciplines.duplicateCode', 'Another live discipline already uses this code.'),
    '42501': t('workOrderCost:disciplines.adminOnly', 'Only an Admin can change the discipline list.'),
  };
  // Every cached discipline list (keyed by org, useCostDisciplines) refreshes: the pickers drop an archived one.
  const invalidate = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['cost-disciplines'] }),
    qc.invalidateQueries({ queryKey: ['work-order-plan-vs-actual'] }),
  ]);
  const save = useMutation({
    mutationFn: async ({ target, input }: { target: FormTarget; input: CostDisciplineInput }) => {
      if (target.mode === 'create') await workOrderCostRepository.createDiscipline(input);
      else await workOrderCostRepository.updateDiscipline(target.row.id, input);
    },
    onSuccess: invalidate,
  });
  const archive = useMutation({ mutationFn: (id: string) => workOrderCostRepository.archiveDiscipline(id), onSuccess: invalidate });

  const title = t('workOrderCost:disciplines.title', 'Cost disciplines');
  const persisted = query.data ?? [];
  const drafts = useSettingsListDrafts<CostDiscipline, CostDisciplineInput>(persisted, {
    canCreate, canEdit, canArchive, refusals,
    loading: query.isError || !query.data, refreshing: query.isFetching, busy: save.isPending || archive.isPending,
    conflict: t('administration:pageSave.listConflict', 'This entry changed or was removed. Reset the draft and review the current list.'),
    unavailable: t('administration:pageSave.listUnavailable', 'This change cannot be saved while the list or permission is unavailable.'),
    makeRow: (id, input) => ({ id, ...input }),
    write: save.mutateAsync,
    archive: archive.mutateAsync,
  });
  const rows = drafts.rows;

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
      toast(t('workOrderCost:disciplines.archived', 'Discipline archived'), archiveFor.name, 'success');
      setArchiveFor(null);
    } catch (error) {
      const { headline, detail } = classifyMutationError(error, refusals);
      toast(headline, detail, 'warning');
    }
  };

  return <section aria-label={title} className="grid gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6">
    <div>
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{t('workOrderCost:disciplines.subline', 'Trades and work types on cost lines')}</p>
    </div>
    <div className="min-w-0 space-y-3">
      {canCreate && rows.length > 0 && <Button disabled={drafts.saving || query.isError || !query.data || query.isFetching} variant="outline" size="sm" onClick={() => setForm({ mode: 'create' })}>{t('workOrderCost:disciplines.add', 'Add discipline')}</Button>}
    {query.isError && <ListState variant="error" title={t('workOrderCost:disciplines.loadError', 'The disciplines could not be loaded.')} retryLabel={t('admin.retry', 'Retry')} onRetry={() => void query.refetch()} />}
    {!query.data && !drafts.changes.size ? (
      <ListState variant="loading" rows={2} />
    ) : rows.length === 0 ? (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-muted-foreground">{t('workOrderCost:disciplines.empty', 'No disciplines yet')}</span>
        {canCreate && <Button disabled={drafts.saving || query.isError || !query.data || query.isFetching} variant="outline" size="sm" onClick={() => setForm({ mode: 'create' })}>{t('workOrderCost:disciplines.add', 'Add discipline')}</Button>}
      </div>
    ) : (
      <Table containerClassName="contents" className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th scope="col" className="py-2 pr-4 font-normal">{t('workOrderCost:disciplines.code', 'Code')}</th>
            <th scope="col" className="py-2 pr-4 font-normal">{t('workOrderCost:disciplines.name', 'Name')}</th>
            {(canEdit || canArchive || drafts.changes.size > 0) && <th scope="col" className="py-2 font-normal"><span className="sr-only">{t('workOrderCost:disciplines.actions', 'Actions')}</span></th>}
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
              <td className="py-2 pr-4">{row.name}</td>
              {(canEdit || canArchive || drafts.changes.size > 0) && <td className="py-2 text-right">
                <div className="flex justify-end gap-1.5">
                  {drafts.changes.has(row.id) && <Button disabled={drafts.saving} variant="ghost" size="sm" onClick={() => drafts.remove(row.id)}>{t('administration:pageSave.reset', 'Reset')}</Button>}
                  {canEdit && drafts.changes.get(row.id)?.kind !== 'archive' && <Button disabled={drafts.saving} variant="ghost"  size="sm" aria-label={t('workOrderCost:disciplines.editLabel', 'Edit {{name}}', { name: row.name })} onClick={() => setForm({ mode: 'edit', row })}>{t('workOrderCost:disciplines.edit', 'Edit')}</Button>}
                  {canArchive && !drafts.changes.has(row.id) && <Button disabled={drafts.saving} variant="ghost"  size="sm" aria-label={t('workOrderCost:disciplines.archiveLabel', 'Archive {{name}}', { name: row.name })} onClick={() => setArchiveFor(row)}>{t('workOrderCost:disciplines.archive', 'Archive')}</Button>}
                </div>
              </td>}
            </tr>
          ))}
        </tbody>
      </Table>
    )}
    {!canCreate && <AdminOnlyNotice className="text-sm text-muted-foreground">{t('workOrderCost:disciplines.adminOnly', 'Only an Admin can change the discipline list.')}</AdminOnlyNotice>}
    </div>
    {form && <DisciplineForm target={form} pending={save.isPending || drafts.saving} refusals={refusals}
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
        toast(t('workOrderCost:disciplines.saved', 'Discipline saved'), input.name, 'success');
        setForm(null);
      }} />}
    <ConfirmDialog open={Boolean(archiveFor)} tone="default"
      title={t('workOrderCost:disciplines.confirmArchiveTitle', 'Archive {{name}}?', { name: archiveFor?.name ?? '' })}
      description={t('workOrderCost:disciplines.confirmArchiveDescription', 'It leaves the discipline pickers. Cost lines that already name it keep it.')}
      confirmLabel={t('workOrderCost:disciplines.confirmArchive', 'Archive discipline')}
      loading={archive.isPending} onConfirm={() => void runArchive()} onCancel={() => setArchiveFor(null)} />
  </section>;
}

const DisciplineForm: React.FC<{
  target: FormTarget;
  pending: boolean;
  refusals: Record<string, string>;
  onClose: () => void;
  onSave: (input: CostDisciplineInput) => Promise<void>;
}> = ({ target, pending, refusals, onClose, onSave }) => {
  const { t } = useTranslation(['common', 'workOrderCost']);
  const initial = target.mode === 'edit' ? target.row : { code: '', name: '' };
  const [code, setCode] = useState(initial.code);
  const [name, setName] = useState(initial.name);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const input = { code: code.trim(), name: name.trim() };
  const codeError = input.code.length > DISCIPLINE_CODE_MAX ? t('workOrderCost:disciplines.tooLong', 'Use {{max}} characters or fewer.', { max: DISCIPLINE_CODE_MAX }) : undefined;
  const nameError = input.name.length > DISCIPLINE_NAME_MAX ? t('workOrderCost:disciplines.tooLong', 'Use {{max}} characters or fewer.', { max: DISCIPLINE_NAME_MAX }) : undefined;
  const unchanged = target.mode === 'edit' && input.code === target.row.code && input.name === target.row.name;
  const missing = !input.code || !input.name || unchanged;
  const wrongFormat = Boolean(codeError || nameError); // shown at its field; the primary stays enabled and the press moves focus there
  const submitLabel = target.mode === 'create' ? t('workOrderCost:disciplines.add', 'Add discipline') : t('workOrderCost:disciplines.save', 'Save discipline');
  return <EntityFormModal open
    title={target.mode === 'create' ? t('workOrderCost:disciplines.addTitle', 'Add a discipline') : t('workOrderCost:disciplines.editTitle', 'Edit discipline')}
    submitLabel={submitLabel} submitDisabled={missing || pending} loading={pending}
    dirty={input.code !== initial.code || input.name !== initial.name} submitError={submitError}
    onClose={onClose}
    onSubmit={(e) => {
      e.preventDefault();
      if (missing) return;
      if (wrongFormat) { focusFirstInvalid(); return; }
      setSubmitError(null);
      onSave(input).catch((error: unknown) => setSubmitError(classifyMutationError(error, refusals)));
    }}>
    <FormGrid>
      <TextField id="cost-discipline-code" label={t('workOrderCost:disciplines.code', 'Code')} value={code} onChange={setCode} required error={codeError} autoComplete="off" />
      <TextField id="cost-discipline-name" label={t('workOrderCost:disciplines.name', 'Name')} value={name} onChange={setName} required error={nameError} autoComplete="off" />
    </FormGrid>
  </EntityFormModal>;
};
