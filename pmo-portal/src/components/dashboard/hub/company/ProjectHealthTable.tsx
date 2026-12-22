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
import { overBudget } from './homeHealth';
import { HealthBars, HealthFacts, HealthStatus } from './HealthParts';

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
      column('project', t('home.colProject', 'Project'), 140, (row) => {
        const name = projectDisplayName(row);
        const href = budgetLinkOnOverBudget && overBudget(row) ? `/projects/${row.id}/budget` : `/projects/${row.id}`;
        return (
          <span className="grid gap-0.5">
            <Link to={href} title={name !== row.name ? row.name : undefined} className="break-words font-medium text-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{name}</Link>
            {row.status === 'Won, Pending KoM' && <span className="text-control text-muted-foreground">{ts('project.kickoffDetail', 'Waiting for kickoff')}</span>}
          </span>
        );
      }, true),
      column('needs', t('home.healthColNeeds', 'Needs attention'), 160, (row) => <HealthFacts row={row} />),
      column('budget', t('home.healthColBudget', 'Budget and delivery'), 170, (row) => <HealthBars row={row} deliveredPct={delivery?.[row.id] ?? null} />),
      ...(showContract ? [column('contract', t('home.healthColContract', 'Contract'), 80, (row) => (
        row.contract_value == null ? null : <span className="tabular">{money(row.contract_value, row.currency)}</span>
      ))] : []),
      column('status', t('home.colStatus', 'Status'), 130, (row) => <HealthStatus row={row} real={<StatusPill record="project" state={row.status} wrap className="min-w-0 max-w-full whitespace-normal" />} />),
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
        {((!stateSlot && rows.length > 0) || headerFigure) && (
          <CardDescription className="tabular">
            {stateSlot || rows.length === 0 ? null : total === undefined
              ? t('home.healthCountBare', { count: rows.length, defaultValue_one: '{{count}} project, worst first', defaultValue_other: '{{count}} projects, worst first' })
              : t('home.healthCount', '{{count}} of {{total}} active projects, worst first', { count: rows.length, total })}
            {headerFigure && <span className="block">{headerFigure}</span>}
          </CardDescription>
        )}
        <CardAction><CardLink to="/projects">{t('home.allProjectsBare', 'All projects')}</CardLink></CardAction>
      </CardHeader>
      {stateSlot ? <div className="px-4 py-2">{stateSlot}</div>
        : rows.length === 0 ? <p className="px-4 py-4 text-muted-foreground">{t('home.noActiveProjects', 'No active projects.')}</p>
          : (
            <DataGrid
              table={table}
              recordCount={rows.length}
              tableLayout={{ headerBackground: false, headerBorder: true, rowBorder: true, cellBorder: false, width: 'fixed' }}
            >
              {/* The grid draws its lines in the current text colour unless told; they take the border colour here. */}
              <div className="w-full overflow-x-auto [&_*]:border-border"><DataGridTable /></div>
            </DataGrid>
          )}
    </Card>
  );
};
