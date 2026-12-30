import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useCostDisciplines } from '@/src/hooks/useWorkOrderCosts';
import type { CostAttribution } from '@/src/lib/repositories/workOrderCosts';
import { safeTrack, trackJobStarted } from '@/src/lib/analytics';

/**
 * The work-order and discipline pickers every cost form shares (#2517, ADR-0104).
 *
 * A cost sits at project level (no work order) or on one of its project's work orders; cancelled work orders are
 * not offered. With no project there is nothing to pick from, so the work-order picker says so. The database
 * re-checks both values on save — this component only offers the valid ones.
 *
 * When the project changes, a work order picked for the old project is cleared (it cannot belong to the new one).
 */
export interface CostAttributionFieldsProps {
  projectId: string | null | undefined;
  value: CostAttribution;
  onChange: (next: CostAttribution) => void;
  disabled?: boolean;
  compact?: boolean;
  idPrefix?: string;
  /** Wraps each picker (e.g. a width in a flex row of fields). */
  itemClassName?: string;
  /** When the project has exactly one open work order and none is chosen, choose it (a person picking from a list of one is a wasted step). */
  preselectSingle?: boolean;
  /** New timesheet rows default only when the project has exactly one selectable order. */
  preselectSoleWorkOrder?: boolean;
  /** Delay the picker reads until their enclosing screen is ready. */
  enabled?: boolean;
  /** Timesheet-only rule: do not offer a project-level clear when an order is required. */
  requireWorkOrder?: boolean;
  /** Draw one picker only, e.g. each in its own grid cell. The discipline-only picker never changes the work order. */
  only?: 'workOrder' | 'discipline';
  /** Keep the picker names for assistive technology only, e.g. inside a grid row under its column header. */
  hideLabels?: boolean;
  /** The work-order picker's own label and help, where the form asks a narrower question than "which cost". */
  workOrderLabel?: string;
  workOrderHelper?: string;
}

export function CostAttributionFields({ projectId, value, onChange, disabled, compact, idPrefix = 'cost', itemClassName, preselectSingle, preselectSoleWorkOrder, enabled = true, requireWorkOrder = false, only, hideLabels, workOrderLabel, workOrderHelper }: CostAttributionFieldsProps) {
  const ownsWorkOrder = only !== 'discipline';
  const { t } = useTranslation('workOrderCost');
  const workOrders = useProjectWorkOrders(projectId ?? '', enabled);
  const disciplines = useCostDisciplines(enabled);

  const workOrderOptions: ComboboxOption[] = useMemo(
    () => (workOrders.data ?? [])
      .filter((wo) => wo.status !== 'Cancelled')
      .map((wo) => ({ value: wo.id, label: wo.wo_number ?? wo.title, sub: wo.wo_number ? wo.title : undefined, searchTerms: [wo.title, wo.client_po_number ?? ''] })),
    [workOrders.data],
  );
  // Keep the saved assignment visible without adding it to the selectable options.
  const cancelled = enabled && projectId && !workOrders.isError
    ? workOrders.data?.find(wo => wo.id === value.workOrderId && wo.status === 'Cancelled')
    : undefined;
  const selectedOrder = cancelled
    ? { value: cancelled.id, label: t('workOrderCost:cancelledOrder', '{{order}} (cancelled)', { order: cancelled.wo_number ?? cancelled.title }) }
    : workOrderOptions.find(o => o.value === value.workOrderId) ?? null;
  const disciplineOptions: ComboboxOption[] = useMemo(
    () => (disciplines.data ?? []).map((d) => ({ value: d.id, label: d.name, sub: d.code, searchTerms: [d.code] })),
    [disciplines.data],
  );
  const loadWorkOrders = useCallback(async () => workOrderOptions, [workOrderOptions]);
  const selectedDiscipline = disciplineOptions.find((o) => o.value === value.disciplineId);
  const loadDisciplines = useCallback(async () => disciplineOptions, [disciplineOptions]);

  // Candidates for automatic preselection: exactly one OPEN/Issued order.
  // Closed orders must never auto-select or count toward preselection (#2517, defect 5).
  const openCandidates = useMemo(
    () => (workOrders.data ?? []).filter((wo) => wo.status === 'Issued'),
    [workOrders.data],
  );

  // Only the first load preselects: once the person clears or changes the work order, their choice stands.
  const preselected = useRef<string | null>(null);
  useEffect(() => {
    if (!ownsWorkOrder || !enabled || (!preselectSingle && !preselectSoleWorkOrder) || !projectId || disabled || workOrders.isLoading) return;
    if (preselected.current === projectId) return;
    const candidate = preselectSoleWorkOrder
      ? workOrders.data?.length === 1 && workOrders.data[0].status !== 'Cancelled' ? workOrders.data[0] : undefined
      : openCandidates.length === 1 ? openCandidates[0] : undefined;
    if (candidate) {
      preselected.current = projectId;
      if (!value.workOrderId) onChange({ ...value, workOrderId: candidate.id });
    } else if (workOrders.data) {
      preselected.current = projectId;
    }
  }, [ownsWorkOrder, enabled, preselectSingle, preselectSoleWorkOrder, projectId, disabled, workOrders.isLoading, workOrders.data, openCandidates, value, onChange]);

  // A work order belongs to one project: drop it when the project changes.
  const lastProject = useRef(projectId);
  useEffect(() => {
    if (lastProject.current !== projectId) {
      lastProject.current = projectId;
      if (ownsWorkOrder && value.workOrderId) onChange({ ...value, workOrderId: null });
    }
  }, [ownsWorkOrder, projectId, value, onChange]);

  const noProject = !projectId;
  const item = (node: React.ReactNode) => (itemClassName ? <div className={itemClassName}>{node}</div> : node);
  return (
    <>
      {only !== 'discipline' && item(<Combobox searchSurface="work-order-picker" module="workOrders"
        id={`${idPrefix}-work-order`}
        label={workOrderLabel ?? t('workOrderCost:workOrder', 'Work order')}
        value={value.workOrderId}
        selectedOption={selectedOrder}
        loadOptions={loadWorkOrders}
        statusOverride={workOrders.isLoading && !noProject ? 'loading' : workOrders.isError ? 'error' : undefined}
        onRetry={() => void workOrders.refetch()}
        onChange={(v) => { safeTrack(() => trackJobStarted('CF-PM-2')); onChange({ ...value, workOrderId: v || null }); }}
        clearable={!requireWorkOrder}
        onClear={() => onChange({ ...value, workOrderId: null })}
        placeholder={requireWorkOrder ? t('timesheets:chooseWorkOrder', 'Choose a work order') : t('workOrderCost:projectLevel', 'Project level')}
        searchPlaceholder={t('workOrderCost:searchWorkOrders', 'Search work orders…')}
        noun={t('workOrderCost:workOrderNoun', 'work order')}
        nounPlural={t('workOrderCost:workOrderNounPlural', 'work orders')}
        emptyMessage={t('workOrderCost:noWorkOrders', 'This project has no open work orders.')}
        helper={workOrderHelper ?? (noProject ? t('workOrderCost:needsProject', 'Choose a project to pick one of its work orders.') : undefined)}
        disabled={disabled || noProject || !enabled}
        compact={compact}
        hideLabel={hideLabels}
      />)}
      {only !== 'workOrder' && item(<Combobox searchSurface="discipline-picker" module="workOrders"
        id={`${idPrefix}-discipline`}
        label={t('workOrderCost:discipline', 'Discipline')}
        value={value.disciplineId}
        selectedOption={selectedDiscipline ? { value: selectedDiscipline.value, label: selectedDiscipline.label } : null}
        loadOptions={loadDisciplines}
        statusOverride={disciplines.isLoading ? 'loading' : disciplines.isError ? 'error' : undefined}
        onRetry={() => void disciplines.refetch()}
        onChange={(v) => { safeTrack(() => trackJobStarted('CF-PM-2')); onChange({ ...value, disciplineId: v || null }); }}
        clearable
        onClear={() => onChange({ ...value, disciplineId: null })}
        placeholder={t('workOrderCost:noDiscipline', 'No discipline')}
        searchPlaceholder={t('workOrderCost:searchDisciplines', 'Search disciplines…')}
        noun={t('workOrderCost:disciplineNoun', 'discipline')}
        nounPlural={t('workOrderCost:disciplineNounPlural', 'disciplines')}
        emptyMessage={t('workOrderCost:noDisciplines', 'Your organisation has no disciplines yet. An Admin adds them in Administration, Project setup.')}
        disabled={disabled || !enabled}
        compact={compact}
        hideLabel={hideLabels}
      />)}
    </>
  );
}
