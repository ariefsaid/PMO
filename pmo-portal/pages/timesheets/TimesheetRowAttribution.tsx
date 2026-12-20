import React from 'react';
import { useTranslation } from 'react-i18next';
import { CostAttributionFields } from '@/src/components/workOrders/CostAttributionFields';
import type { CostAttribution } from '@/src/lib/repositories/workOrderCosts';
import type { WorkOrderRequirement } from './timesheetSpkRequirement';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

/**
 * #2517: each project row's work order and discipline, under the editable week grid. They are saved with the row's
 * hours on Save (save_timesheet_week 0952), so the week's one Save stays the only write.
 */
export function TimesheetRowAttribution({ rows, onChange, requirements = {}, missing = [] }: {
  rows: Array<{ rowId?: string; projectId: string; project: string; attribution: CostAttribution }>;
  onChange: (projectId: string, attribution: CostAttribution) => void;
  requirements?: Record<string, WorkOrderRequirement>;
  missing?: string[];
}) {
  const { t } = useTranslation(['workOrderCost', 'timesheets']);
  const afterFirstData = useAfterFirstData();
  if (rows.length === 0) return null;
  return (
    <section data-testid="timesheets-row-attribution" aria-label={t('workOrderCost:timesheetSection', 'Work order and discipline per project')}
      className="border-t border-border px-3.5 py-3">
      <h3 className="mb-2 text-sm font-semibold text-muted-foreground">{t('workOrderCost:timesheetSection', 'Work order and discipline per project')}</h3>
      <ul className="flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.rowId ?? r.projectId} className="flex flex-wrap items-end gap-3">
            <span className="w-full text-sm font-medium text-foreground sm:w-48 sm:pb-2">{r.project}</span>
            <CostAttributionFields idPrefix={`ts-${r.rowId ?? r.projectId}`} itemClassName="min-w-48 flex-1 sm:max-w-64" compact preselectSingle enabled={afterFirstData}
              requireWorkOrder={requirements[r.projectId] !== 'optional'}
              projectId={r.projectId} value={r.attribution} onChange={(next) => onChange(r.rowId ?? r.projectId, next)} />
            {missing.includes(r.rowId ?? r.projectId) && <span role="alert" className="w-full text-control text-destructive">{t('timesheets:spkRequired', 'Choose a work order. This project uses work orders.')}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
