import React, { useMemo } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useTable, type ColumnDef } from '@tanstack/react-table';
import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/src/components/reui/data-grid/data-grid';
import { DataGridTable } from '@/src/components/reui/data-grid/data-grid-table';
import { DataGridColumnHeader } from '@/src/components/reui/data-grid/data-grid-column-header';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from '@/src/components/shadcn/card';
import { formatTileMoney } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { AttentionProject } from '@/src/lib/db/dashboard';
import { CardLink } from './CardLink';
import { BulletBar } from './ProjectHealthCard';
import { bulletFor, overBudget, overdueTaskCount } from './homeHealth';

const money = (amount: number, currency: string) => formatTileMoney(amount, currency) ?? '';

/**
 * Project health as the home's work queue (900px and wider): one card, a title band with the count, and one table
 * row per project, worst first. The phone keeps the list in ProjectHealthCard. The order is the finding, so no
 * column sorts. `stateSlot` is the loading or failed state the page already draws; it replaces the table.
 */
export const ProjectHealthTable: React.FC<{
  rows: AttentionProject[];
  delivery: Record<string, number> | undefined;
  /** Active projects in all, for the count line; undefined while unknown. */
  total?: number;
  stateSlot?: React.ReactNode;
  budgetLinkOnOverBudget?: boolean;
  /** The contract column; the director dashboard hides it where the table sits in two thirds of the page and is narrow. */
  showContract?: boolean;
  /** A secondary figure beside the title (the director's Known margin). */
  headerFigure?: React.ReactNode;
  className?: string;
}> = ({ rows, delivery, total, stateSlot, budgetLinkOnOverBudget = false, showContract = true, headerFigure, className }) => {
  const { t } = useTranslation('dashboard');
  const { t: ts } = useTranslation('status');

  const columns = useMemo<ColumnDef<DataGridFeatures, AttentionProject>[]>(() => {
    const column = (id: string, title: string, size: number, cell: (row: AttentionProject, index: number) => React.ReactNode, fill = false): ColumnDef<DataGridFeatures, AttentionProject> => ({
      id, size, enableSorting: false, enableResizing: false,
      meta: { headerTitle: title, headerMenu: false, ...(fill ? { fillWidth: true } : {}) },
      header: ({ column: col }) => <DataGridColumnHeader column={col} title={title} />,
      cell: ({ row }) => cell(row.original, row.index),
    });
    return [
      column('project', t('home.colProject', 'Project'), 170, (row) => {
        const name = projectDisplayName(row);
        const href = budgetLinkOnOverBudget && overBudget(row) ? `/projects/${row.id}/budget` : `/projects/${row.id}`;
        return (
          <span className="grid gap-0.5">
            <Link to={href} title={name !== row.name ? row.name : undefined} className="break-words font-medium text-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{name}</Link>
            {row.status === 'Won, Pending KoM' && <span className="text-control text-muted-foreground">{ts('project.kickoffDetail', 'Waiting for kickoff')}</span>}
          </span>
        );
      }, true),
      column('needs', t('home.healthColNeeds', 'Needs attention'), 190, (row, rowIndex) => {
        const tasks = overdueTaskCount(row);
        const wrong = [
          tasks ? { key: 'tasks', red: true, text: t('home.mobileTasksOverdue', { count: tasks, defaultValue_one: '{{count}} task overdue', defaultValue_other: '{{count}} tasks overdue' }) } : null,
          row.overdue_milestones > 0 ? { key: 'phases', red: true, text: t('home.mobilePhasesLate', { count: row.overdue_milestones, defaultValue_one: '{{count}} phase late', defaultValue_other: '{{count}} phases late' }) } : null,
          row.overdue_invoices > 0 ? { key: 'invoices', red: true, text: t('home.mobileInvoicesOverdue', { count: row.overdue_invoices, defaultValue_one: '{{count}} invoice overdue', defaultValue_other: '{{count}} invoices overdue' }) } : null,
          overBudget(row) ? { key: 'budget', red: true, text: t('home.overBudget', 'Over budget') } : null,
          row.waiting_approvals > 0 ? { key: 'approvals', red: false, text: t('home.mobileAwaitingApproval', { count: row.waiting_approvals, defaultValue_one: '{{count}} awaiting approval', defaultValue_other: '{{count}} awaiting approval' }) } : null,
        ].filter((fact): fact is { key: string; red: boolean; text: string } => fact !== null);
        return (
          <span data-testid="health-wrong" className="tabular">
            {wrong.length === 0
              ? <span className="text-muted-foreground">{t('home.nothingOverdue', 'Nothing overdue')}</span>
              : wrong.map((fact, index) => (
                <React.Fragment key={fact.key}>
                  {index > 0 && ' '}
                  <span className="whitespace-nowrap">
                    {index > 0 && <span aria-hidden className="text-muted-foreground">·&nbsp;</span>}
                    {/* Red marks the worst project only (the first row), as in the phone list. */}
                    <span className={fact.red && rowIndex === 0 ? 'text-destructive-text' : 'text-foreground'}>{fact.text}</span>
                  </span>
                </React.Fragment>
              ))}
          </span>
        );
      }),
      column('budget', t('home.healthColBudget', 'Budget and delivery'), 200, (row) => {
        const deliveredPct = delivery?.[row.id] ?? null;
        const bullet = bulletFor(row, deliveredPct);
        const currency = row.budget_currency ?? row.currency;
        const delivered = deliveredPct === null ? '' : ` · ${t('home.deliveredPct', '{{percent}}% delivered', { percent: Math.round(deliveredPct) })}`;
        const words = !bullet
          ? t('home.noActiveBudget', 'No active budget')
          : bullet.spent === null
            ? `${t('home.noSpendingRecorded', 'No spending recorded')} · ${t('home.budgetOf', '{{amount}} budget', { amount: money(row.budget as number, currency) })}`
            : t('home.spentOfBudgetShort', '{{spent}} of {{budget}}', { spent: money(row.spent as number, currency), budget: money(row.budget as number, currency) });
        // The amounts read in full on the row; hover adds the words (spent of budget), never the only copy.
        const context = bullet && bullet.spent !== null ? t('home.spentOfBudget', '{{spent}} spent of {{budget}} budget', { spent: money(row.spent as number, currency), budget: money(row.budget as number, currency) }) : undefined;
        return (
          <span className="grid gap-1.5">
            <span title={context} className={bullet?.spent == null ? 'tabular text-muted-foreground' : 'tabular'}>{words}{bullet ? delivered : ''}</span>
            <BulletBar bullet={bullet} />
          </span>
        );
      }),
      ...(showContract ? [column('contract', t('home.healthColContract', 'Contract'), 90, (row) => (
        row.contract_value == null ? null : <span className="tabular">{money(row.contract_value, row.currency)}</span>
      ))] : []),
      column('status', t('home.colStatus', 'Status'), 150, (row) => {
        return <StatusPill record="project" state={row.status} wrap className="min-w-0 max-w-full whitespace-normal" />;
      }),
    ];
  }, [budgetLinkOnOverBudget, delivery, showContract, t, ts]);

  const table = useTable<DataGridFeatures, AttentionProject>({
    features: dataGridFeatures,
    data: rows,
    columns,
    getRowId: (row) => row.id,
    manualSorting: true,
    manualPagination: true,
    state: { pagination: { pageIndex: 0, pageSize: Math.max(rows.length, 1) } },
  });

  return (
    <Card data-testid="project-health" className={className ? `gap-0 pb-0 ${className}` : 'gap-0 pb-0'}>
      <CardHeader className="border-b border-border">
        <CardTitle><h2>{t('home.projectHealth', 'Project health')}</h2></CardTitle>
        {!stateSlot && rows.length > 0 && (
          <CardDescription className="tabular">
            {total === undefined
              ? t('home.healthCountBare', { count: rows.length, defaultValue_one: '{{count}} project, worst first', defaultValue_other: '{{count}} projects, worst first' })
              : t('home.healthCount', '{{count}} of {{total}} active projects, worst first', { count: rows.length, total })}
          </CardDescription>
        )}
        <CardAction><span className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">{headerFigure}<CardLink to="/projects">{t('home.allProjectsBare', 'All projects')}</CardLink></span></CardAction>
      </CardHeader>
      {stateSlot ? <div className="px-4 py-2">{stateSlot}</div>
        : rows.length === 0 ? <p className="px-4 py-4 text-muted-foreground">{t('home.noActiveProjects', 'No active projects.')}</p>
          : (
            <DataGrid
              table={table}
              recordCount={rows.length}
              tableLayout={{ headerBackground: true, headerBorder: true, rowBorder: true, cellBorder: true, width: 'fixed' }}
            >
              {/* The grid draws its lines in the current text colour unless told; they take the border colour here. */}
              <div className="w-full overflow-x-auto [&_*]:border-border"><DataGridTable /></div>
            </DataGrid>
          )}
    </Card>
  );
};
