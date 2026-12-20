import React from 'react';
import { useTranslation } from 'react-i18next';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useCostDisciplines } from '@/src/hooks/useWorkOrderCosts';
import type { CostAttribution } from '@/src/lib/repositories/workOrderCosts';

/** Resolve the current selection, including rows that have not been saved yet. */
export function TimesheetRowIdentity({ project, projectId, attribution, enabled, missing = false }: {
  project: string;
  projectId: string;
  attribution: CostAttribution;
  enabled: boolean;
  missing?: boolean;
}) {
  const { t } = useTranslation('timesheets');
  const orders = useProjectWorkOrders(projectId, enabled);
  const disciplines = useCostDisciplines(enabled);
  const order = orders.data?.find((item) => item.id === attribution.workOrderId);
  const discipline = disciplines.data?.find((item) => item.id === attribution.disciplineId);
  const orderName = order ? [order.wo_number, order.title].filter(Boolean).join(' · ')
    : attribution.workOrderId ?? (missing ? t('identityMissingWorkOrder', 'No work order selected') : t('identityProjectLevel', 'Project level'));
  const disciplineName = discipline?.name ?? attribution.disciplineId ?? t('identityNoDiscipline', 'No discipline');
  return <>{project}, {orderName}, {disciplineName}</>;
}
