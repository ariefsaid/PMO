import React from 'react';
import { useTranslation } from 'react-i18next';
import { ProjectNameLink } from '@/src/components/blocks/ProjectNameLink';
import type { TimesheetDay, TimesheetGridRow } from '@/src/components/blocks/TimesheetGrid';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { formatNumberMax2 } from '@/src/lib/format';

import { DataTable, type Column } from '@/src/components/templates/table';

const fmt = (h: number) => (h > 0 ? formatNumberMax2(h) : '');

/** Project name, its code on its own line, and the work order under it. */
const ProjectCell: React.FC<{ row: TimesheetGridRow }> = ({ row }) => (
  <div className="min-w-0">
    <ProjectNameLink projectId={row.projectId} name={row.project} legalName={row.projectLegalName} className="break-words text-control font-medium" />
    {row.code && <div className="min-w-0"><span className="record-id">{row.code}</span></div>}
    {row.workOrderLabel && <div className="break-words text-control text-muted-foreground">{row.workOrderLabel}</div>}
    {row.disciplineLabel && <div className="break-words text-control text-muted-foreground">{row.disciplineLabel}</div>}
  </div>
);

/**
 * One read-only week of hours, compact enough for a side drawer: one row per project, Mon..Sun then Total, hours
 * right-aligned, an empty day left blank, a totals row at the foot. On a phone each project lists only the days that
 * have hours, with its total; the week total closes the list.
 */
export const WeekHoursTable: React.FC<{ days: TimesheetDay[]; rows: TimesheetGridRow[] }> = ({ days, rows }) => {
  const { t } = useTranslation(['common', 'timesheets']);
  const isDesktop = useIsDesktop();
  const rowTotal = (r: TimesheetGridRow) => r.hours.reduce((a, b) => a + b, 0);
  const dayTotals = days.map((_, i) => rows.reduce((sum, r) => sum + (r.hours[i] ?? 0), 0));
  const weekTotal = dayTotals.reduce((a, b) => a + b, 0);
  const totalLabel = t('timesheets:weekHours.total', 'Total');
  const dailyTotalLabel = t('timesheets:weekHours.dailyTotal', 'Daily total');
  const columns: Column<TimesheetGridRow>[] = [
    { key: 'project', header: t('timesheets:weekHours.project', 'Project'), rowHeader: true, stickyLeft: true, size: 240, minSize: 160,
      cell: (r) => <ProjectCell row={r} /> },
    ...days.map((d, i) => ({
      key: `day-${i}`,
      header: <><span className="block">{d.label}</span><span className="block tabular-nums">{d.dateNum}</span></>,
      kind: 'number' as const,
      size: 40, minSize: 32, maxSize: 80, keepWhenBlank: true,
      cell: (r: TimesheetGridRow) => (
        <span aria-label={(r.hours[i] ?? 0) > 0 ? undefined : t('timesheets:weekHours.noHours', 'No hours')}>{fmt(r.hours[i] ?? 0)}</span>
      ),
    })),
    { key: 'total', header: totalLabel, kind: 'number', size: 64, minSize: 56, keepWhenBlank: true,
      cell: (r) => <span className="font-semibold">{formatNumberMax2(rowTotal(r))}</span> },
  ];
  const totalValues: Record<string, React.ReactNode> = {
    project: dailyTotalLabel,
    total: <span className="font-semibold">{formatNumberMax2(weekTotal)}</span>,
  };
  days.forEach((_, i) => { totalValues[`day-${i}`] = fmt(dayTotals[i] ?? 0); });
  const totals = [{ key: 'daily-total', label: dailyTotalLabel, values: totalValues }];

  if (!isDesktop) {
    return (
      <div data-testid="week-hours-stacked" className="divide-y divide-border">
        {rows.map((r) => (
          <section key={r.id} className="py-3 first:pt-0" aria-label={r.project}>
            <ProjectCell row={r} />
            <dl className="mt-2 space-y-1 text-control">
              {days.map((d, i) => ((r.hours[i] ?? 0) > 0 ? (
                <div key={i} className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">{d.label} {d.dateNum}</dt>
                  <dd className="tabular-nums text-foreground">{fmt(r.hours[i])}</dd>
                </div>
              ) : null))}
              <div className="flex items-center justify-between gap-3 border-t border-border pt-1">
                <dt className="text-muted-foreground">{totalLabel}</dt>
                <dd className="font-semibold tabular-nums text-foreground">{formatNumberMax2(rowTotal(r))}</dd>
              </div>
            </dl>
          </section>
        ))}
        <div className="flex items-center justify-between gap-3 pt-3 text-control">
          <span className="font-semibold text-foreground">{t('timesheets:weekHours.weekTotal', 'Week total')}</span>
          <span className="font-semibold tabular-nums text-foreground">{formatNumberMax2(weekTotal)}</span>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="week-hours-table">
      <DataTable<TimesheetGridRow> embedded sortable={false} rows={rows} columns={columns} totals={totals}
        rowKey={(r) => r.id} tableId="week-hours-table"
        accessibleName={t('timesheets.title', 'Timesheets')} />
    </div>
  );
};
