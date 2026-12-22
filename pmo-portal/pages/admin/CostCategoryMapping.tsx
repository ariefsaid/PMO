import React, { useState } from 'react';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { useTranslation } from 'react-i18next';
import { Table } from '@/src/components/shadcn/table';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { DateField, SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { formatDate } from '@/src/lib/format';
import { addDays } from '@/src/lib/reports/months';
import { Constants } from '@/src/lib/supabase/database.types';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useLabourClasses } from '@/src/hooks/useLabourCost';
import { useWorkOrderCostCategories, useCanManageWorkOrderCostCategories } from '@/src/hooks/useWorkOrderCostCategories';
import { useWorkOrderCostCategoryMaps, useSetWorkOrderCostCategoryMap } from '@/src/hooks/useWorkOrderCostCategoryMaps';
import { costTypeKey, mappingInForce, nextMappingChange, type CostType } from '@/src/lib/repositories/workOrderCostCategoryMaps';

/**
 * MP 3.12: map the organisation's cost types to its cost categories. A cost type is what a cost record says about
 * itself: the budget category of a purchase, claim or equipment hire rate, or the labour class of priced labour.
 * The first mapping of a cost type applies to every cost. A later change starts tomorrow at the earliest (owner ruling 6):
 * a cost dated before it keeps its category. The database (migration 3043) enforces both; this screen is UX.
 */
interface Row { type: CostType; label: string }
const NONE = '__none__';

export default function CostCategoryMapping() {
  const { t } = useTranslation(['common', 'workOrderCost']);
  const { toast } = useToast();
  const today = useOrgToday();
  const canManage = useCanManageWorkOrderCostCategories();
  const categories = useWorkOrderCostCategories();
  const maps = useWorkOrderCostCategoryMaps();
  const classes = useLabourClasses();
  const set = useSetWorkOrderCostCategoryMap();
  const [editing, setEditing] = useState<Row | null>(null);
  const title = t('workOrderCost:mapping.title', 'Cost category mapping');

  const rows: Row[] = [
    ...Constants.public.Enums.budget_category.map((c) => ({ type: { budgetCategory: c } as CostType, label: budgetCategoryLabel(c, t) })),
    ...(classes.data ?? []).filter((c) => !c.archivedAt).map((c) => ({ type: { labourClassId: c.id } as CostType, label: t('workOrderCost:mapping.labourClass', 'Labour: {{name}}', { name: c.name }) })),
  ];
  const nameOf = (id: string | null) => {
    if (id === null) return t('workOrderCost:mapping.none', 'No category');
    const c = (categories.data ?? []).find((x) => x.id === id);
    return c ? c.archived_at ? `${c.name} (${t('workOrderCost:mapping.archived', 'archived')})` : c.name : t('workOrderCost:mapping.none', 'No category');
  };
  const failed = categories.isError || maps.isError;
  const loading = !categories.data || !maps.data;
  const liveCategories = (categories.data ?? []).filter((c) => c.archived_at === null);

  return <section aria-label={title} data-testid="cost-category-mapping" className="grid gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6">
    <div>
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{t('workOrderCost:mapping.subline', 'Which cost category each kind of cost counts in on work orders')}</p>
    </div>
    <div className="min-w-0 space-y-3">
      {failed ? (
        <ListState variant="error" section={title} retryLabel={t('admin.retry', 'Retry')}
          onRetry={() => { void categories.refetch(); void maps.refetch(); }} />
      ) : loading ? (
        <ListState variant="loading" rows={3} />
      ) : liveCategories.length === 0 && maps.data!.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('workOrderCost:mapping.noCategories', 'Add cost categories first. Then map each kind of cost to one.')}</p>
      ) : (
        <Table containerClassName="contents" className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-normal">{t('workOrderCost:mapping.costType', 'Kind of cost')}</th>
              <th scope="col" className="py-2 pr-4 font-normal">{t('workOrderCost:mapping.category', 'Cost category')}</th>
              {canManage && <th scope="col" className="py-2 font-normal"><span className="sr-only">{t('workOrderCost:mapping.actions', 'Actions')}</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const now = mappingInForce(maps.data!, row.type, today);
              const next = nextMappingChange(maps.data!, row.type, today);
              const key = costTypeKey(row.type);
              return <tr key={key} className="border-t border-border" data-testid={`cost-category-mapping-${key}`}>
                <td className="py-2 pr-4 font-medium">{row.label}</td>
                <td className="py-2 pr-4">
                  {now ? nameOf(now.category_id) : <span className="text-muted-foreground">{t('workOrderCost:mapping.notMapped', 'Not mapped: Uncategorised')}</span>}
                  {next && <span className="block text-control text-muted-foreground">{t('workOrderCost:mapping.nextChange', 'From {{date}}: {{category}}', { date: formatDate(next.effective_from), category: nameOf(next.category_id) })}</span>}
                </td>
                {canManage && <td className="py-2 text-right">
                  <Button variant="ghost" size="sm" disabled={set.isPending} aria-label={t('workOrderCost:mapping.changeLabel', 'Change {{name}}', { name: row.label })} onClick={() => setEditing(row)}>{t('workOrderCost:mapping.change', 'Change')}</Button>
                </td>}
              </tr>;
            })}
          </tbody>
        </Table>
      )}
      {!canManage && <AdminOnlyNotice className="text-sm text-muted-foreground">{t('workOrderCost:mapping.adminOnly', 'Only an Admin can change the cost category mapping.')}</AdminOnlyNotice>}
    </div>
    {editing && maps.data && <MappingForm row={editing} today={today}
      mapped={maps.data.some((m) => costTypeKey(m.labour_class_id ? { labourClassId: m.labour_class_id } : { budgetCategory: m.budget_category as string }) === costTypeKey(editing.type))}
      current={mappingInForce(maps.data, editing.type, today)?.category_id ?? null}
      options={liveCategories.map((c) => ({ value: c.id, label: c.name }))}
      onClose={() => setEditing(null)}
      onSave={async (categoryId, effectiveFrom) => {
        await set.mutateAsync({ type: editing.type, categoryId, effectiveFrom });
        toast(t('workOrderCost:mapping.saved', 'Mapping saved'), editing.label, 'success');
        setEditing(null);
      }} />}
  </section>;
}

const MappingForm: React.FC<{
  row: Row; today: string; mapped: boolean; current: string | null;
  options: Array<{ value: string; label: string }>;
  onClose: () => void;
  onSave: (categoryId: string | null, effectiveFrom: string | null) => Promise<void>;
}> = ({ row, today, mapped, current, options, onClose, onSave }) => {
  const { t } = useTranslation(['common', 'workOrderCost']);
  const [category, setCategory] = useState(current ?? NONE);
  // Owner decision of 22 Dec: a change to a mapped cost type starts tomorrow at the earliest, so no cost dated today moves.
  const earliest = addDays(today, 1);
  const [from, setFrom] = useState(earliest);
  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const refusals: Record<string, string> = {
    '42501': t('workOrderCost:mapping.adminOnly', 'Only an Admin can change the cost category mapping.'),
    '22023': t('workOrderCost:mapping.pastDate', 'A change starts tomorrow or later. Costs dated today or earlier keep their category.'),
    '23514': t('workOrderCost:mapping.liveCategory', 'Choose a live cost category.'),
  };
  const pastDate = mapped && from < earliest;
  return <EntityFormModal open
    title={t('workOrderCost:mapping.formTitle', 'Map {{name}}', { name: row.label })}
    submitLabel={t('workOrderCost:mapping.save', 'Save mapping')} appValidates submitDisabled={(mapped && !from) || pending} loading={pending}
    dirty={category !== (current ?? NONE) || from !== earliest} submitError={submitError}
    onClose={onClose}
    onSubmit={(e) => {
      e.preventDefault();
      if (mapped && !from) return;
      if (pastDate) { focusFirstInvalid(); return; } // the message is at the field; nothing is saved
      setSubmitError(null);
      setPending(true);
      onSave(category === NONE ? null : category, mapped ? from : null)
        .catch((error: unknown) => setSubmitError(classifyMutationError(error, refusals)))
        .finally(() => setPending(false));
    }}>
    <FormGrid>
      <SelectField id="cost-category-mapping-category" label={t('workOrderCost:mapping.category', 'Cost category')} value={category} onChange={setCategory}
        options={[{ value: NONE, label: t('workOrderCost:mapping.none', 'No category') }, ...options]} />
      {mapped && <DateField id="cost-category-mapping-from" label={t('workOrderCost:mapping.from', 'Applies from')} value={from} onChange={setFrom} min={earliest}
        error={pastDate ? t('workOrderCost:mapping.pastDate', 'A change starts tomorrow or later. Costs dated today or earlier keep their category.') : undefined} />}
    </FormGrid>
    <p className="mt-3 text-control text-muted-foreground">
      {mapped
        ? t('workOrderCost:mapping.changeHelp', 'Costs dated before this day keep the category they have.')
        : t('workOrderCost:mapping.firstHelp', 'This first mapping applies to every cost of this kind, past and future.')}
    </p>
  </EntityFormModal>;
};
