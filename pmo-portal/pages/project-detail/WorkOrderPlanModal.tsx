import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { JobStartOnMount } from '@/src/lib/analytics/JobStartOnMount';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, FormSection, type SubmitError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { ListState } from '@/src/components/blocks/ListState';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatTableMoney } from '@/src/lib/format';
import { moneyText, moneyUnits } from '@/src/lib/projectFinances';
import { useSaveWorkOrderPlan } from '@/src/hooks/useWorkOrderPlanVsActual';
import { useWorkOrderCostCategories } from '@/src/hooks/useWorkOrderCostCategories';
import type { PlanChange } from '@/src/lib/repositories/workOrderFinance';
import { PLAN_KINDS, planValueProblem, type PlanKind, type PlanLine, type PvaWorkOrder } from '@/src/lib/workOrderPlanVsActual';

/**
 * #2519 FR-WPVA-001..003: a work order's planned figures (whole-work-order level). A blank field means no figure;
 * clearing a saved one removes it. The database refuses a negative figure, a cancelled work order and any role
 * outside Admin/Executive/Finance/Project Manager, and audits each change.
 *
 * MP3.12 (migration 3040): under the direct budget, the editor splits it across the organisation's live cost
 * categories (ruling 7: the whole work order, no section). A category that already has a portion keeps its field
 * after it is archived. The part no category names is Unallocated. A form whose portions exceed the direct budget is
 * refused here and by the database (ruling 8: lower the portions first).
 */
interface Props {
  projectId: string;
  workOrder: PvaWorkOrder;
  plans: PlanLine[];
  /** The work order's saved category portions of the direct budget. */
  portions?: PlanLine[];
  onClose: () => void;
}

const WorkOrderPlanModal: React.FC<Props> = ({ projectId, workOrder, plans, portions = [], onClose }) => {
  const { t } = useTranslation('workOrderPva');
  const save = useSaveWorkOrderPlan(projectId);
  const catalogue = useWorkOrderCostCategories();
  const initial = Object.fromEntries(PLAN_KINDS.map((k) => {
    const p = plans.find((x) => x.kind === k);
    return [k, p ? p.value : ''];
  })) as Record<PlanKind, string>;
  const [values, setValues] = useState<Record<PlanKind, string>>(initial);
  const initialSplit: Record<string, string> = Object.fromEntries(portions.map((p) => [p.categoryId as string, p.value]));
  const [split, setSplit] = useState<Record<string, string>>(initialSplit);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);

  // Live categories, plus any archived one a saved portion still names.
  const categories = (catalogue.data ?? []).filter((c) => c.archived_at === null || initialSplit[c.id] !== undefined);
  const splitValue = (id: string) => split[id] ?? '';

  const label: Record<PlanKind, string> = {
    direct_budget: t('plan.direct', 'Direct budget ({{currency}})', { currency: workOrder.currency }),
    indirect_budget: t('plan.indirect', 'Indirect budget ({{currency}})', { currency: workOrder.currency }),
    equipment_hours: t('plan.equipmentHours', 'Equipment hours'),
    crew_hours: t('plan.crewHours', 'Crew hours'),
  };
  const formatMessage = t('plan.format', 'Enter a number of zero or more, with up to 2 decimals.');
  const problems = PLAN_KINDS.filter((k) => planValueProblem(values[k]) !== null);
  const splitProblems = categories.filter((c) => planValueProblem(splitValue(c.id)) !== null);

  // Ruling 8: the portions never exceed the direct budget.
  const total = values.direct_budget.trim() === '' ? null : moneyUnits(values.direct_budget.trim());
  const portionUnits = categories.map((c) => splitValue(c.id).trim()).filter((v) => v !== '' && planValueProblem(v) === null).map((v) => moneyUnits(v) ?? 0n);
  const portionSum = portionUnits.reduce((a, b) => a + b, 0n);
  const splitTooBig = portionUnits.length > 0 && (total === null || portionSum > total);
  const unallocated = total !== null && !splitTooBig ? total - portionSum : null;

  const dirtySplit = categories.some((c) => splitValue(c.id).trim() !== (initialSplit[c.id] ?? ''));
  const dirty = PLAN_KINDS.some((k) => values[k].trim() !== initial[k]) || dirtySplit;
  const splitMessage = total === null
    ? t('plan.splitNeedsTotal', 'Enter a direct budget before you split it.')
    : t('plan.splitOver', 'The category portions exceed the direct budget. Lower them first.');

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problems.length > 0 || splitProblems.length > 0 || splitTooBig) return;
    setBusy(true);
    try {
      const changes: PlanChange[] = PLAN_KINDS.filter((kind) => values[kind].trim() !== initial[kind]).map((kind) => ({
        kind,
        value: values[kind].trim() || null,
        note: plans.find((p) => p.kind === kind)?.note ?? null,
      }));
      for (const c of categories) {
        const value = splitValue(c.id).trim();
        if (value === (initialSplit[c.id] ?? '')) continue;
        changes.push({ kind: 'direct_budget', value: value || null, note: portions.find((p) => p.categoryId === c.id)?.note ?? null, categoryId: c.id });
      }
      if (changes.length > 0) await save.mutateAsync({ workOrderId: workOrder.id, changes });
      onClose();
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setSubmitError({ headline, detail });
    } finally {
      setBusy(false);
    }
  };

  const errorSummary = tried ? [
    ...problems.map((k) => ({ fieldId: `wo-plan-${k}`, message: `${label[k]}: ${formatMessage}` })),
    ...splitProblems.map((c) => ({ fieldId: `wo-plan-category-${c.id}`, message: `${c.name}: ${formatMessage}` })),
    ...(splitTooBig && categories[0] ? [{ fieldId: `wo-plan-category-${categories[0].id}`, message: splitMessage }] : []),
  ] : undefined;

  const field = (k: PlanKind) => (
    <TextField
      key={k}
      id={`wo-plan-${k}`}
      label={label[k]}
      inputMode="decimal"
      value={values[k]}
      onChange={(v) => setValues((cur) => ({ ...cur, [k]: v }))}
      error={tried && planValueProblem(values[k]) ? formatMessage : undefined}
    />
  );

  return (
    <EntityFormModal
      open
      title={t('plan.title', 'Plan for {{number}}', { number: workOrder.woNumber ?? workOrder.title })}
      submitLabel={t('plan.save', 'Save plan')}
      onSubmit={(e) => void onSubmit(e)}
      onClose={onClose}
      loading={busy}
      dirty={dirty}
      submitError={submitError}
      errorSummary={errorSummary}
    >
      <JobStartOnMount id="CF-PM-4" />
      <FormGrid>
        {field('direct_budget')}
      </FormGrid>
      {catalogue.isError ? (
        <div className="mt-3.5" data-testid="wo-plan-category-split-failed">
          <ListState variant="error" section={t('plan.splitTitle', 'Direct budget by cost category')} onRetry={() => void catalogue.refetch()} retrying={catalogue.isFetching} />
        </div>
      ) : !catalogue.data ? (
        <div className="mt-3.5" data-testid="wo-plan-category-split-loading">
          <ListState variant="loading" rows={2} section={t('plan.splitTitle', 'Direct budget by cost category')} />
        </div>
      ) : categories.length > 0 && (
        <FormSection framed className="mt-3.5" data-testid="wo-plan-category-split" legend={t('plan.splitTitle', 'Direct budget by cost category')}>
          <FormGrid>
            {categories.map((c) => (
              <TextField
                key={c.id}
                id={`wo-plan-category-${c.id}`}
                label={c.archived_at === null ? c.name : `${c.name} (${t('categories.archived', 'archived')})`}
                inputMode="decimal"
                value={splitValue(c.id)}
                onChange={(v) => setSplit((cur) => ({ ...cur, [c.id]: v }))}
                error={tried && planValueProblem(splitValue(c.id)) ? formatMessage : undefined}
              />
            ))}
          </FormGrid>
          <p className="mt-2 text-control" data-testid="wo-plan-unallocated" role={splitTooBig ? 'alert' : undefined}>
            {splitTooBig
              ? <span className="text-destructive-text">{splitMessage}</span>
              : unallocated === 0n
                ? t('plan.splitFull', 'The direct budget is fully split.')
                : unallocated !== null
                ? <>{t('categories.unallocated', 'Unallocated')}: {formatTableMoney(moneyText(unallocated), workOrder.currency)}</>
                : <span className="text-muted-foreground">{t('plan.splitNoTotal', 'No direct budget yet.')}</span>}
          </p>
        </FormSection>
      )}
      <FormGrid className="mt-3.5">
        {PLAN_KINDS.filter((k) => k !== 'direct_budget').map(field)}
      </FormGrid>
    </EntityFormModal>
  );
};

export default WorkOrderPlanModal;
