import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { Badge } from '@/src/components/reui/badge';
import { CostAttributionFields } from '@/src/components/workOrders/CostAttributionFields';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useCostDisciplines } from '@/src/hooks/useWorkOrderCosts';
import type { CostAttribution } from '@/src/lib/repositories/workOrderCosts';
import type { WorkOrderRequirement } from './timesheetSpkRequirement';

/**
 * The row's cost attribution, read as a summary (VD-08): sibling rows on one project are told
 * apart by their SPK, so a row with a work order LEADS with the order's title above
 * `WO · code · project`; an internal row leads with the project name; a row that must name a
 * work order and does not says "No work order selected" beside the remedy. The compact
 * `[pencil] Edit` control keeps the full accessible name for existing journeys.
 */
export function TimesheetAttributionSummary({ row, onChange, requirement, missing, enabled, hideEdit = false }: {
  row: { rowId?: string; projectId: string; project?: string; projectLegalName?: string; code?: string | null; attribution: CostAttribution };
  onChange: (id: string, value: CostAttribution) => void;
  requirement: WorkOrderRequirement;
  missing: boolean;
  enabled: boolean;
  /** The page draws the edit control itself, on one line with the note (`TimesheetRowEdit`). */
  hideEdit?: boolean;
}) {
  const { t } = useTranslation(['timesheets', 'workOrderCost']);
  const orders = useProjectWorkOrders(row.projectId, enabled);
  const order = orders.data?.find((item) => item.id === row.attribution.workOrderId);
  return <div data-testid="timesheets-row-attribution" className="min-w-0 text-control">
    {order ? (
      <>
        <div className="break-words font-medium text-foreground">{order.title}</div>
        <div title={row.projectLegalName} className="break-words text-label text-muted-foreground">
          {[order.wo_number, row.code, row.project].filter(Boolean).join(' · ')}
        </div>
      </>
    ) : missing ? (
      <>
        <div className="break-words font-medium text-foreground">{t('timesheets:identityMissingWorkOrder', 'No work order selected')}</div>
        <div title={row.projectLegalName} className="break-words text-label text-muted-foreground">{[row.code, row.project].filter(Boolean).join(' · ')}</div>
        <span role="alert" className="mt-1 flex items-center gap-1.5 font-medium text-destructive-text">
          <Icon name="alert" aria-hidden className="size-4 shrink-0" />
          {t('timesheets:spkRequired', 'Choose a work order. This project uses work orders.')}
        </span>
      </>
    ) : (
      <>
        {row.project && <div className="break-words font-medium text-foreground" title={row.projectLegalName ?? row.project}>{row.project}</div>}
        {row.code && <div className="min-w-0"><span className="record-id">{row.code}</span></div>}
      </>
    )}
    {!hideEdit && <TimesheetRowEdit row={row} onChange={onChange} requirement={requirement} enabled={enabled} />}
  </div>;
}

/** The row's `[pencil] Edit` control and the panel it opens (work order and discipline). */
export function TimesheetRowEdit({ row, onChange, requirement, enabled }: {
  row: { rowId?: string; projectId: string; attribution: CostAttribution };
  onChange: (id: string, value: CostAttribution) => void;
  requirement: WorkOrderRequirement;
  enabled: boolean;
}) {
  const { t } = useTranslation(['timesheets', 'workOrderCost']);
  const [open, setOpen] = useState(false);
  return <>
    <Button
      variant="ghost"
      size="sm"
      className="-ml-1 min-h-6 px-1.5 text-control font-normal text-muted-foreground max-sm:min-h-11"
      aria-label={t('timesheets:editAttribution', 'Edit work order and discipline')}
      onClick={() => setOpen(true)}
    >
      <Icon name="pencil" aria-hidden className="size-3.5" />
      {t('timesheets:editShort', 'Edit')}
    </Button>
    {open && <div role="group" aria-label={t('timesheets:editAttribution', 'Edit work order and discipline')} className="grid basis-full gap-2">
        <h3>{t('timesheets:editAttribution', 'Edit work order and discipline')}</h3>
        <CostAttributionFields idPrefix={`ts-${row.rowId ?? row.projectId}`} projectId={row.projectId} value={row.attribution} onChange={(value) => onChange(row.rowId ?? row.projectId, value)} enabled={enabled} requireWorkOrder={requirement !== 'optional'} />
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>{t('timesheets:doneEditing', 'Done')}</Button>
    </div>}
  </>;
}

/**
 * The discipline cell (VD-07): a secondary badge when a discipline is set, muted words when the
 * optional discipline is unassigned. "—" is reserved for unknown values and never appears here.
 */
export function TimesheetDisciplineLabel({ id, enabled }: { id: string | null; enabled: boolean }) {
  const { t } = useTranslation(['timesheets', 'workOrderCost']);
  const disciplines = useCostDisciplines(enabled);
  const discipline = disciplines.data?.find((item) => item.id === id);
  return discipline?.name
    ? <Badge variant="secondary">{discipline.name}</Badge>
    : <span className="text-control text-muted-foreground">{t('timesheets:noDiscipline', 'No discipline')}</span>;
}
