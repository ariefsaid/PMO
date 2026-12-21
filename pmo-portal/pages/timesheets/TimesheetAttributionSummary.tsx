import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { CostAttributionFields } from '@/src/components/workOrders/CostAttributionFields';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useCostDisciplines } from '@/src/hooks/useWorkOrderCosts';
import type { CostAttribution } from '@/src/lib/repositories/workOrderCosts';
import type { WorkOrderRequirement } from './timesheetSpkRequirement';

export function TimesheetAttributionSummary({ row, onChange, requirement, missing, enabled }: {
  row: { rowId?: string; projectId: string; attribution: CostAttribution };
  onChange: (id: string, value: CostAttribution) => void;
  requirement: WorkOrderRequirement;
  missing: boolean;
  enabled: boolean;
}) {
  const { t } = useTranslation(['timesheets', 'workOrderCost']);
  const [open, setOpen] = useState(false);
  const orders = useProjectWorkOrders(row.projectId, enabled);
  const order = orders.data?.find((item) => item.id === row.attribution.workOrderId);
  return <div data-testid="timesheets-row-attribution" className="text-control text-muted-foreground">
    {order && <div>{[order.wo_number, order.title].filter(Boolean).join(' · ')}</div>}
    {missing && <span role="alert" className="text-destructive">{t('timesheets:spkRequired', 'Choose a work order. This project uses work orders.')}</span>}
    <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>{t('timesheets:editAttribution', 'Edit work order and discipline')}</Button>
    {open && <div role="group" aria-label={t('timesheets:editAttribution', 'Edit work order and discipline')} className="grid gap-2">
        <h3>{t('timesheets:editAttribution', 'Edit work order and discipline')}</h3>
        <CostAttributionFields idPrefix={`ts-${row.rowId ?? row.projectId}`} projectId={row.projectId} value={row.attribution} onChange={(value) => onChange(row.rowId ?? row.projectId, value)} enabled={enabled} requireWorkOrder={requirement !== 'optional'} />
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>{t('timesheets:doneEditing', 'Done')}</Button>
    </div>}
  </div>;
}

export function TimesheetDisciplineLabel({ id, enabled }: { id: string | null; enabled: boolean }) {
  const disciplines = useCostDisciplines(enabled);
  const discipline = disciplines.data?.find((item) => item.id === id);
  return <span>{discipline?.name ?? '—'}</span>;
}
