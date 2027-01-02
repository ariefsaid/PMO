import React from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumberExact, formatTableMoney } from '@/src/lib/format';
import { DataTable, type Column } from '@/src/components/templates/table';
import { useLabourClasses } from '@/src/hooks/useLabourCost';
import type { LabourFigure } from '@/src/lib/workOrderPlanVsActual';

/**
 * Priced labour of one work order by class (#2670, FR-LCM-021). Rendered only when the work order has priced labour,
 * so an organisation that never turned labour cost on sees nothing new. The figures are part of the direct cost the
 * screen already shows (never added again). Cost words only; the figures come from `rollupProject`.
 */
export const LabourByClass: React.FC<{ labour: readonly LabourFigure[]; currency: string; testId: string; /** The figures also hold labour before the start date, which no direct cost holds. */ withEarlier?: boolean }> = ({ labour, currency, testId, withEarlier = false }) => {
  const { t } = useTranslation('workOrderPva');
  const classes = useLabourClasses();
  const nameOf = (id: string | null) => (id === null
    // A Project Manager reads all labour money in one group once labour counts; before that it is the crew and head count alone.
    ? labour.some((l) => l.withTimesheets) ? t('labour.allLabourClasses', 'Labour, all classes') : t('labour.allClasses', 'Crew and head count, all classes')
    : classes.data?.find((c) => c.id === id)?.name ?? t('labour.unknownClass', 'Other class'));
  const title = t('labour.title', 'Labour cost by class');
  const columns: Column<LabourFigure>[] = [
    { key: 'class', header: t('labour.class', 'Class'), rowHeader: true, cell: (l) => nameOf(l.classId) },
    { key: 'hours', header: t('labour.hours', 'Hours'), align: 'num', keepWhenBlank: true, cell: (l) => <div>{l.hours === null ? '—' : formatNumberExact(l.hours)}</div> },
    { key: 'cost', header: t('labour.cost', 'Cost'), align: 'num', cell: (l) => formatTableMoney(l.amount, currency) ?? l.amount },
  ];
  return (
    <div className="mt-4 min-w-0" data-testid={testId}>
      <p className="py-1 font-semibold">{title}</p>
      <DataTable tableId="labour-by-class" embedded compactRows sortable={false} cardValuesEnd accessibleName={title}
        rows={[...labour]} columns={columns} rowKey={(l) => l.classId ?? 'all'}
        rowTestId={(l) => `${testId}-${l.classId ?? 'all'}`} />
      <p className="py-1 text-sm text-muted-foreground">{withEarlier
        ? t('labour.noteWithEarlier', 'Labour cost by class, approved hours at each person\'s cost rate. It includes the labour before the start date, which is not in the direct cost.')
        : t('labour.note', 'Part of the direct cost above, from approved hours at each person\'s cost rate.')}</p>
    </div>
  );
};
