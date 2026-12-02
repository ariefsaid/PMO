import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import { StatusPill } from '@/src/components/ui';
import { formatDay } from '@/src/lib/format';
import type { ListFilterDef } from '../../lists/ListFilterChips';
import type { DsrReportListRow, DsrStatus } from '@/src/lib/db/dailySiteReports';

/**
 * `/site-reports`' half of the list block (#3277 rule 2, #3284 phase B). The block (`ListPage`) owns the
 * header, toolbar, body and pager; this module carries what only the page knows: its columns (table and
 * export), the view pills, the chip fields and the group options — ONE description, so the toolbar and the
 * table cannot drift.
 */

/** The status a report can be in, in the order the list offers them (draft → validated). */
export const SITE_REPORT_STATUSES: DsrStatus[] = ['draft', 'submitted', 'returned', 'validated'];

const day = (value: string) => formatDay(value);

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
      // The reports move draft → validated, not alphabetically.
      sortValue: (r) => SITE_REPORT_STATUSES.indexOf(r.status),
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

const STATUS_DEFAULT: Record<string, string> = { draft: 'Draft', submitted: 'Waiting to validate', returned: 'Returned', validated: 'Validated' };
const statusLabel = (t: TFunction, s: string) => t(`status:siteReport.${s}`, STATUS_DEFAULT[s] ?? s);

/** The view pills: every report state, with "All reports" first and "To validate" leading the states. */
export function siteReportViewOptions(t: TFunction): Array<{ value: string; label: string }> {
  const statuses = SITE_REPORT_STATUSES.map((s) => ({ value: s, label: statusLabel(t, s) }));
  const toValidate = statuses.find((s) => s.value === 'submitted')!;
  return [
    { value: '', label: t('list.allReports', { defaultValue: 'All reports' }) },
    toValidate,
    ...statuses.filter((s) => s.value !== 'submitted'),
  ];
}

/** The group options: none, or one of the three facts a section of reports shares. */
export function siteReportGroupOptions(t: TFunction): Array<{ value: string; label: string }> {
  return [
    { value: 'none', label: t('list.groupNone', { defaultValue: 'Group: None' }) },
    { value: 'crew', label: t('list.groupCrew', { defaultValue: 'Group: Crew' }) },
    { value: 'status', label: t('list.groupStatus', { defaultValue: 'Group: Status' }) },
    { value: 'workOrder', label: t('list.groupWorkOrder', { defaultValue: 'Group: Work order' }) },
  ];
}

/** A row's group label for `DataTable.groupBy`; null stays ungrouped. */
export function siteReportGroupOf(mode: string, r: DsrReportListRow, t: TFunction): string | null {
  if (mode === 'crew') return r.crew_name;
  if (mode === 'status') return statusLabel(t, r.status);
  if (mode === 'workOrder') return r.work_order_label;
  return null;
}

/**
 * The chip fields behind `+ Add filter`. The status pills sit in the strip (above); the crew scope is an
 * ordinary chip, cleared like any other, offered only once the organisation has crews.
 */
export function siteReportFilterDefs(
  t: TFunction,
  crewOptions: Array<{ value: string; label: string }>,
): ListFilterDef[] {
  if (crewOptions.length === 0) return [];
  return [
    { key: 'crew', label: t('list.crew', 'Crew'), kind: 'select', options: crewOptions },
  ];
}
