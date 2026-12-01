import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import { StatusPill } from '@/src/components/ui';
import { formatDay } from '@/src/lib/format';
import type { DeliveryListConfig, ListSortDef } from '@/src/lib/listBlockConfig';
import type { DsrReportListRow, DsrStatus } from '@/src/lib/db/dailySiteReports';

/** The status a report can be in, in the order the list offers them (draft → validated). */
export const SITE_REPORT_STATUSES: DsrStatus[] = ['draft', 'submitted', 'returned', 'validated'];

const day = (value: string) => formatDay(value);

const compareDay = (a: string, b: string) => a.localeCompare(b);

const text = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '');

/**
 * The report list's columns. `stockFlags` marks a validated report whose stock lines were flagged by the
 * storekeeper (`SiteReportStock`); it is passed in because the flag reads a separate hook.
 */
export function siteReportColumns(t: TFunction, stockFlags: Set<string> | undefined): Column<DsrReportListRow>[] {
  return [
    {
      key: 'workOrder',
      header: t('new.workOrder', 'Work order'),
      kind: 'primary',
      size: 240,
      sortKey: 'workOrder',
      cell: (r) => r.work_order_label,
      exportValue: (r) => r.work_order_label,
    },
    {
      key: 'date',
      header: t('new.date', 'Work date'),
      kind: 'date',
      sortKey: 'date',
      cell: (r) => day(r.work_date),
      exportValue: (r) => r.work_date,
      exportType: 'date',
    },
    {
      key: 'crew',
      header: t('list.crewPerson', 'Crew / person'),
      sortKey: 'crew',
      cell: (r) => (
        <>
          {r.crew_name && <span data-testid="dsr-crew">{t('list.crewLabel', { defaultValue: 'Crew {{name}}', name: r.crew_name })}</span>}
          {r.person_name && <span data-testid="dsr-person">{t('list.personLabel', { defaultValue: 'Person {{name}}', name: r.person_name })}</span>}
        </>
      ),
      exportValue: (r) => r.crew_name ?? r.person_name ?? '',
    },
    {
      key: 'author',
      header: t('list.author', 'Author'),
      sortKey: 'author',
      cell: (r) => r.author_name ?? '—',
      exportValue: (r) => r.author_name ?? '',
    },
    {
      key: 'status',
      header: t('list.status', 'Status'),
      kind: 'status',
      size: 180,
      minSize: 180,
      sortKey: 'status',
      cell: (r) => (
        <div className="flex flex-wrap gap-2">
          {stockFlags?.has(r.id) && <StatusPill variant="warn" data-testid="dsr-stock-flag">{t('stock.flag', 'Stock flagged')}</StatusPill>}
          <StatusPill record="siteReport" state={r.status} />
        </div>
      ),
      exportValue: (r) => r.status,
    },
  ];
}

/** The sort keys the block's header offers (rule 3): today's order is newest first, kept as the default. */
export function siteReportSortKeys(t: TFunction): ListSortDef<DsrReportListRow>[] {
  return [
    { key: 'date', label: t('new.date', 'Work date'), compare: (a, b) => compareDay(a.work_date, b.work_date) },
    { key: 'workOrder', label: t('new.workOrder', 'Work order'), compare: (a, b) => text(a.work_order_label, b.work_order_label) },
    { key: 'crew', label: t('list.crewPerson', 'Crew / person'), compare: (a, b) => text(a.crew_name ?? a.person_name, b.crew_name ?? b.person_name) },
    { key: 'author', label: t('list.author', 'Author'), compare: (a, b) => text(a.author_name, b.author_name) },
    { key: 'status', label: t('list.status', 'Status'), compare: (a, b) => SITE_REPORT_STATUSES.indexOf(a.status) - SITE_REPORT_STATUSES.indexOf(b.status) },
  ];
}

/** The page's list description: what the block needs and what only this page knows. */
export function siteReportListConfig(t: TFunction, stockFlags: Set<string> | undefined, crewOptions: Array<{ value: string; label: string }>): DeliveryListConfig<DsrReportListRow> {
  return {
    key: 'siteReports',
    title: t('list.title', 'Reports'),
    columns: siteReportColumns(t, stockFlags),
    filters: [
      {
        key: 'status',
        label: t('list.status', 'Status'),
        kind: 'pills',
        options: SITE_REPORT_STATUSES.map((s) => ({ value: s, label: t(`status:siteReport.${s}`) })),
      },
      {
        key: 'crew',
        label: t('list.crew', 'Crew'),
        kind: 'select',
        options: crewOptions,
      },
    ],
    sortKeys: siteReportSortKeys(t),
    groupBy: [
      { key: 'crew', label: t('list.crew', 'Crew'), of: (r) => r.crew_name },
      { key: 'status', label: t('list.status', 'Status'), of: (r) => r.status },
      { key: 'workOrder', label: t('new.workOrder', 'Work order'), of: (r) => r.work_order_label },
    ],
    views: [
      { key: 'all', label: t('list.allReports', { defaultValue: 'All reports' }), params: {} },
      { key: 'submitted', label: t('queue.viewToValidate', { defaultValue: 'To validate' }), params: { status: 'submitted' } },
    ],
    export: {
      entity: t('title', 'Site reports'),
      columns: siteReportColumns(t, stockFlags),
      // The read is one bounded page with `hasMore`: there is no export-everything read yet (exception 2).
      scope: 'loaded',
    },
    search: {
      server: false,
      missingRead: 'useDailySiteReports must take a text term (work order label, author, crew) — the filter is status/crew only today',
    },
    exceptions: [
      'Import: a report is entered in the field form; there is no bulk format.',
      'Export covers the rows in view: the read is paged with `hasMore` and has no export-everything variant.',
      'Search filters the loaded page until the read takes a text term.',
    ],
  };
}
