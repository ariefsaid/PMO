import { useSettingsListDrafts } from './useSettingsListDrafts';
import { Table } from '@/src/components/shadcn/table';
import React, { useState } from 'react';
import { Link } from 'react-router';
import { Trans, useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { formatDate } from '@/src/lib/format';
import {
  useWorkOrderCostCategories, useCanManageWorkOrderCostCategories, WORK_ORDER_COST_CATEGORIES_KEY,
} from '@/src/hooks/useWorkOrderCostCategories';
import {
  workOrderCostCategoryRepository, WORK_ORDER_COST_CATEGORY_CODE_MAX, WORK_ORDER_COST_CATEGORY_NAME_MAX,
  type WorkOrderCostCategory, type WorkOrderCostCategoryInput, type WorkOrderCostCategoryVersion,
} from '@/src/lib/repositories/workOrderCostCategories';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

/**
 * MP 3.12: the organisation's work-order cost categories — the list a work-order plan cost picker
 * offers. An active Admin adds, renames, archives and restores one; everyone else reads it. The
 * guarded RPCs of migration 3039 are the authority; `useCanManageWorkOrderCostCategories()` is UX.
 * Archive is a soft-archive (ADR-0018): a plan line that already names the category keeps it.
 * The code is fixed after create (the RPCs keep identity immutable); only the name is renamed.
 */
type FormTarget = { mode: 'create' } | { mode: 'edit'; row: WorkOrderCostCategory };

/** Ruling 3: the starter list offered once, while the organisation holds no category at all. */
const starterSet = (t: TFunction) => [
  { code: 'LAB', name: t('workOrderCost:categories.starter.labour', 'Labour') },
  { code: 'MAT', name: t('workOrderCost:categories.starter.materials', 'Materials') },
  { code: 'CON', name: t('workOrderCost:categories.starter.consumables', 'Consumables') },
  { code: 'SUB', name: t('workOrderCost:categories.starter.subcontract', 'Subcontract') },
  { code: 'EQP', name: t('workOrderCost:categories.starter.equipment', 'Equipment') },
  { code: 'SIT', name: t('workOrderCost:categories.starter.siteOverheads', 'Site overheads') },
];

export default function CostCategories() {
  const { t } = useTranslation(['common', 'workOrderCost']);
  const { toast } = useToast();
  const qc = useQueryClient();
  const query = useWorkOrderCostCategories();
  const canManage = useCanManageWorkOrderCostCategories();
  const [form, setForm] = useState<FormTarget | null>(null);
  const [archiveFor, setArchiveFor] = useState<WorkOrderCostCategory | null>(null);

  const refusals: Record<string, string> = {
    '23505': t('workOrderCost:categories.duplicate', 'Another live category already uses this code or name.'),
    '42501': t('workOrderCost:categories.adminOnly', 'Only an Admin can change the cost category list.'),
    '40001': t('administration:pageSave.listConflict', 'This entry changed or was removed. Reset the draft and review the current list.'),
  };
  // Every cached category list (keyed by org) refreshes: the pickers gain or lose a category.
  const invalidate = () => qc.invalidateQueries({ queryKey: [...WORK_ORDER_COST_CATEGORIES_KEY] });
  const persisted = query.data ?? [];
  const versionOf = (id: string): WorkOrderCostCategoryVersion => {
    const row = persisted.find((item) => item.id === id);
    return row ? { id: row.id, updated_at: row.updated_at } : { id, updated_at: '' };
  };
  const save = useMutation({
    mutationFn: async ({ target, input }: { target: FormTarget; input: WorkOrderCostCategoryInput }) => {
      if (target.mode === 'create') await workOrderCostCategoryRepository.create(input);
      else await workOrderCostCategoryRepository.rename({ id: target.row.id, updated_at: target.row.updated_at }, input.name);
    },
    onSuccess: invalidate,
  });
  const archive = useMutation({ mutationFn: (id: string) => workOrderCostCategoryRepository.archive(versionOf(id)), onSuccess: invalidate });
  const restore = useMutation({ mutationFn: (id: string) => workOrderCostCategoryRepository.restore(versionOf(id)), onSuccess: invalidate });

  const title = t('workOrderCost:categories.title', 'Cost categories');
  const drafts = useSettingsListDrafts<WorkOrderCostCategory, WorkOrderCostCategoryInput>(persisted, {
    canCreate: canManage, canEdit: canManage, canArchive: canManage, canRestore: canManage, refusals,
    loading: query.isError || !query.data, refreshing: query.isFetching,
    busy: save.isPending || archive.isPending || restore.isPending,
    conflict: t('administration:pageSave.listConflict', 'This entry changed or was removed. Reset the draft and review the current list.'),
    unavailable: t('administration:pageSave.listUnavailable', 'This change cannot be saved while the list or permission is unavailable.'),
    makeRow: (id, input) => ({ id, org_id: '', code: input.code, name: input.name, archived_at: null, created_at: '', updated_at: '' }),
    write: save.mutateAsync,
    archive: archive.mutateAsync,
    restore: restore.mutateAsync,
  });
  const rows = drafts.rows;
  const liveRows = rows.filter((row) => row.archived_at === null);
  const archivedRows = rows.filter((row) => row.archived_at !== null);
  const busy = save.isPending || archive.isPending || restore.isPending || drafts.saving;
  const blocked = drafts.saving || query.isError || !query.data || query.isFetching;

  const marker = (id: string) => {
    const change = drafts.changes.get(id);
    if (!change) return null;
    const label = change.kind === 'archive' ? t('administration:pageSave.pendingArchive', 'Will be archived')
      : change.kind === 'restore' ? t('workOrderCost:categories.willRestore', 'Will be restored')
      : t('administration:pageSave.changed', 'Changed');
    return <span className="block text-control text-muted-foreground">{label}</span>;
  };
  const rowError = (id: string) => drafts.conflict(id)
    ? <span role="alert" className="block text-destructive-text">{t('administration:pageSave.listConflict', 'This entry changed or was removed. Reset the draft and review the current list.')}</span>
    : drafts.changes.get(id)?.error && <span role="alert" className="block text-destructive-text">{drafts.changes.get(id)?.error}</span>;
  const resetButton = (id: string) => drafts.changes.has(id) && (
    <Button disabled={drafts.saving} variant="ghost" size="sm" onClick={() => drafts.remove(id)}>{t('administration:pageSave.reset', 'Reset')}</Button>
  );

  const runRestore = async (row: WorkOrderCostCategory) => {
    if (!canManage || blocked) return;
    if (drafts.deferred) { drafts.restore(row); return; }
    try {
      await restore.mutateAsync(row.id);
      toast(t('workOrderCost:categories.restored', 'Cost category restored'), row.name, 'success');
    } catch (error) {
      const { headline, detail } = classifyMutationError(error, refusals);
      toast(headline, detail, 'warning');
    }
  };

  const runArchive = async () => {
    if (!archiveFor) return;
    if (!canManage || blocked) return;
    if (drafts.deferred) {
      drafts.archive(archiveFor);
      setArchiveFor(null);
      return;
    }
    try {
      await archive.mutateAsync(archiveFor.id);
      toast(t('workOrderCost:categories.archived', 'Cost category archived'), archiveFor.name, 'success');
      setArchiveFor(null);
    } catch (error) {
      const { headline, detail } = classifyMutationError(error, refusals);
      toast(headline, detail, 'warning');
    }
  };

  const runStarterSet = async () => {
    if (!canManage || blocked) return;
    const entries: WorkOrderCostCategoryInput[] = starterSet(t).map(({ code, name }) => ({ code, name }));
    if (drafts.deferred) {
      for (const input of entries) drafts.edit({ mode: 'create' }, input);
      return;
    }
    try {
      for (const input of entries) await save.mutateAsync({ target: { mode: 'create' }, input });
      toast(t('workOrderCost:categories.starterAdded', 'Starter set added'), undefined, 'success');
    } catch (error) {
      const { headline, detail } = classifyMutationError(error, refusals);
      toast(headline, detail, 'warning');
    }
  };

  return <section aria-label={title} className="grid gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6">
    <div>
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{t('workOrderCost:categories.subline', 'Your organisation\'s cost kinds for work-order plans')}</p>
    </div>
    <div className="min-w-0 space-y-3">
      {canManage && rows.length > 0 && <Button disabled={blocked} variant="outline" size="sm" onClick={() => setForm({ mode: 'create' })}>{t('workOrderCost:categories.add', 'Add cost category')}</Button>}
      {query.isError && <ListState variant="error" title={t('workOrderCost:categories.loadError', "Couldn't load the cost categories")} retryLabel={t('admin.retry', 'Retry')} onRetry={() => void query.refetch()} />}
      {!query.data && !drafts.changes.size ? (
        <ListState variant="loading" rows={2} />
      ) : rows.length === 0 ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-muted-foreground">{t('workOrderCost:categories.empty', 'No cost categories yet')}</span>
            {canManage && <Button disabled={blocked} variant="outline" size="sm" onClick={() => setForm({ mode: 'create' })}>{t('workOrderCost:categories.add', 'Add cost category')}</Button>}
            {canManage && <Button disabled={blocked} variant="outline" size="sm" onClick={() => void runStarterSet()}>{t('workOrderCost:categories.starterSet', 'Add the starter set')}</Button>}
          </div>
          {canManage && (
            <details>
              <summary className="cursor-pointer text-control text-muted-foreground">{t('workOrderCost:categories.starterContents', 'What the starter set holds')}</summary>
              <Table className="mt-2 w-full text-sm">
                <tbody>
                  {starterSet(t).map((item) => (
                    <tr key={item.code} className="border-t border-border">
                      <td className="py-2 pr-4 font-medium">{item.code}</td>
                      <td className="py-2">{item.name}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </details>
          )}
        </div>
      ) : (
        <>
          <Table containerClassName="contents" className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th scope="col" className="py-2 pr-4 font-normal">{t('workOrderCost:categories.code', 'Code')}</th>
                <th scope="col" className="py-2 pr-4 font-normal">{t('workOrderCost:categories.name', 'Name')}</th>
                {(canManage || drafts.changes.size > 0) && <th scope="col" className="py-2 font-normal"><span className="sr-only">{t('workOrderCost:categories.actions', 'Actions')}</span></th>}
              </tr>
            </thead>
            <tbody>
              {liveRows.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="py-2 pr-4 font-medium">{row.code}{marker(row.id)}{rowError(row.id)}</td>
                  <td className="py-2 pr-4">{row.name}</td>
                  {(canManage || drafts.changes.size > 0) && <td className="py-2 text-right">
                    <div className="flex justify-end gap-1.5">
                      {resetButton(row.id)}
                      {canManage && drafts.changes.get(row.id)?.kind !== 'archive' && <Button disabled={busy} variant="ghost" size="sm" aria-label={t('workOrderCost:categories.editLabel', 'Edit {{name}}', { name: row.name })} onClick={() => setForm({ mode: 'edit', row })}>{t('workOrderCost:categories.edit', 'Edit')}</Button>}
                      {canManage && !drafts.changes.has(row.id) && <Button disabled={busy} variant="ghost" size="sm" aria-label={t('workOrderCost:categories.archiveLabel', 'Archive {{name}}', { name: row.name })} onClick={() => setArchiveFor(row)}>{t('workOrderCost:categories.archive', 'Archive')}</Button>}
                    </div>
                  </td>}
                </tr>
              ))}
            </tbody>
          </Table>
          {archivedRows.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-control text-muted-foreground">{t('workOrderCost:categories.archivedGroup', 'Archived ({{count}})', { count: archivedRows.length })}</summary>
              <Table className="mt-2 w-full text-sm">
                <tbody>
                  {archivedRows.map((row) => (
                    <tr key={row.id} className="border-t border-border">
                      <td className="py-2 pr-4 font-medium text-muted-foreground">{row.code}{marker(row.id)}{rowError(row.id)}</td>
                      <td className="py-2 pr-4 text-muted-foreground">{row.name}
                        {row.archived_at && <span className="block text-control text-muted-foreground">{t('workOrderCost:categories.archivedOn', 'Archived {{date}}', { date: formatDate(row.archived_at) })}</span>}
                      </td>
                      {(canManage || drafts.changes.size > 0) && <td className="py-2 text-right">
                        <div className="flex justify-end gap-1.5">
                          {resetButton(row.id)}
                          {canManage && <Button disabled={busy} variant="ghost" size="sm" aria-label={t('workOrderCost:categories.editLabel', 'Edit {{name}}', { name: row.name })} onClick={() => setForm({ mode: 'edit', row })}>{t('workOrderCost:categories.edit', 'Edit')}</Button>}
                          {canManage && !drafts.changes.has(row.id) && <Button disabled={busy} variant="ghost" size="sm" aria-label={t('workOrderCost:categories.restoreLabel', 'Restore {{name}}', { name: row.name })} onClick={() => void runRestore(row)}>{t('workOrderCost:categories.restore', 'Restore')}</Button>}
                        </div>
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </Table>
            </details>
          )}
        </>
      )}
      {!canManage && <AdminOnlyNotice className="text-sm text-muted-foreground">{t('workOrderCost:categories.adminOnly', 'Only an Admin can change the cost category list.')}</AdminOnlyNotice>}
      <p className="text-control text-muted-foreground">
        <Trans i18nKey="workOrderCost:categories.related" t={t}
          defaults="Fixed budget categories and ERP accounts are set in <1>{{link}}</1>."
          values={{ link: t('common:admin.budgetMap.title', 'Budget account map') }}
          components={{ 1: <Link className="font-medium text-primary-text underline-offset-4 hover:underline" to="/administration/accounting#budget-account-map" /> }} />
      </p>
    </div>
    {form && <CategoryForm target={form} pending={busy} refusals={refusals}
      onClose={() => setForm(null)}
      onSave={async (input) => {
        if (!canManage || blocked) {
          throw new Error(t('administration:pageSave.listUnavailable', 'This change cannot be saved while the list or permission is unavailable.'));
        }
        if (drafts.deferred) {
          drafts.edit(form, input);
          setForm(null);
          return;
        }
        await save.mutateAsync({ target: form, input });
        toast(t('workOrderCost:categories.saved', 'Cost category saved'), input.name, 'success');
        setForm(null);
      }} />}
    <ConfirmDialog open={Boolean(archiveFor)} tone="default"
      title={t('workOrderCost:categories.confirmArchiveTitle', 'Archive {{name}}?', { name: archiveFor?.name ?? '' })}
      description={t('workOrderCost:categories.confirmArchiveDescription', 'It leaves the category pickers. Plan lines that already name it keep it.')}
      confirmLabel={t('workOrderCost:categories.confirmArchive', 'Archive category')}
      loading={archive.isPending} onConfirm={() => void runArchive()} onCancel={() => setArchiveFor(null)} />
  </section>;
}

const CategoryForm: React.FC<{
  target: FormTarget;
  pending: boolean;
  refusals: Record<string, string>;
  onClose: () => void;
  onSave: (input: WorkOrderCostCategoryInput) => Promise<void>;
}> = ({ target, pending, refusals, onClose, onSave }) => {
  const { t } = useTranslation(['common', 'workOrderCost']);
  const initial = target.mode === 'edit' ? target.row : { code: '', name: '' };
  const [code, setCode] = useState(initial.code);
  const [name, setName] = useState(initial.name);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const input = { code: code.trim(), name: name.trim() };
  const codeError = input.code.length > WORK_ORDER_COST_CATEGORY_CODE_MAX ? t('workOrderCost:categories.tooLong', 'Use {{max}} characters or fewer.', { max: WORK_ORDER_COST_CATEGORY_CODE_MAX }) : undefined;
  const nameError = input.name.length > WORK_ORDER_COST_CATEGORY_NAME_MAX ? t('workOrderCost:categories.tooLong', 'Use {{max}} characters or fewer.', { max: WORK_ORDER_COST_CATEGORY_NAME_MAX }) : undefined;
  // The database keeps the code fixed after create (migration 3039 renames the name only).
  const unchanged = target.mode === 'edit' && input.name === target.row.name;
  const invalid = !input.code || !input.name || Boolean(codeError || nameError) || unchanged;
  const submitLabel = target.mode === 'create' ? t('workOrderCost:categories.add', 'Add cost category') : t('workOrderCost:categories.save', 'Save category');
  return <EntityFormModal open
    title={target.mode === 'create' ? t('workOrderCost:categories.addTitle', 'Add a cost category') : t('workOrderCost:categories.editTitle', 'Edit cost category')}
    submitLabel={submitLabel} submitDisabled={invalid || pending} loading={pending}
    dirty={input.code !== initial.code || input.name !== initial.name} submitError={submitError}
    onClose={onClose}
    onSubmit={(e) => {
      e.preventDefault();
      if (invalid) return;
      setSubmitError(null);
      onSave(input).catch((error: unknown) => setSubmitError(classifyMutationError(error, refusals)));
    }}>
    <FormGrid>
      <TextField id="cost-category-code" label={t('workOrderCost:categories.code', 'Code')} value={code} onChange={setCode}
        required error={codeError} autoComplete="off" code readOnly={target.mode === 'edit'} />
      <TextField id="cost-category-name" label={t('workOrderCost:categories.name', 'Name')} value={name} onChange={setName} required error={nameError} autoComplete="off" />
    </FormGrid>
  </EntityFormModal>;
};
