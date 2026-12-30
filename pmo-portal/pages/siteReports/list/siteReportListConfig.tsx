import { orgDayNow } from '@/src/hooks/useOrgToday';
import type { TFunction } from 'i18next';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { Badge } from '@/src/components/reui/badge';
import { formatDay } from '@/src/lib/format';
import type { ListFilterDef } from '../../lists/ListFilterChips';
import type { DsrQueueRow, DsrReportListRow, DsrStatus } from '@/src/lib/db/dailySiteReports';

import type { Column } from '@/src/components/templates/table';
/**
 * `/site-reports`' half of the list block (#3277 rule 2, #3284 phase B). The block (`ListPage`) owns the
 * header, toolbar, body and pager; this module carries what only the page knows: its columns (table and
 * export), the view pills, the chip fields and the group options — ONE description, so the toolbar and the
 * table cannot drift.
 */

/** The status a report can be in, in the order the list offers them (draft → validated). */
export const SITE_REPORT_STATUSES: DsrStatus[] = ['draft', 'waiting_check', 'submitted', 'returned', 'validated'];

const day = (value: string) => formatDay(value);

/**
 * The report list's columns. `stockFlags` marks a validated report whose stock lines were flagged by the
 * storekeeper (`SiteReportStock`); it is passed in because the flag reads a separate hook.
 */
export function siteReportColumns(
  t: TFunction,
  stockFlags: Set<string> | undefined,
  opts: { groupedByWorkOrder?: boolean; today?: string; queue?: Map<string, Pick<DsrQueueRow, 'unrated_lines' | 'waiting_for_validator'>> } = {},
): Column<DsrReportListRow>[] {
  const workOrder: Column<DsrReportListRow> = {
      key: 'workOrder',
      header: t('new.workOrder', 'Work order'),
      kind: 'primary',
      size: 240,
      sortKey: 'workOrder',
      cell: (r) => r.work_order_label,
      exportValue: (r) => r.work_order_label,
  };
  const date: Column<DsrReportListRow> = {
      key: 'date',
      header: t('new.date', 'Work date'),
      // Under an SPK group header the work date leads each line, so the SPK name shows once.
      kind: opts.groupedByWorkOrder ? 'primary' : 'date',
      sortKey: 'date',
      cell: (r) => day(r.work_date),
      exportValue: (r) => r.work_date,
      exportType: 'date',
  };
  return [
    ...(opts.groupedByWorkOrder ? [date] : [workOrder, date]),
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
      key: 'foreman',
      header: t('list.foreman', 'Foreman'),
      sortKey: 'foreman',
      cell: (r) => <span data-testid="dsr-foreman-name">{r.foreman_name ?? '—'}</span>,
      exportValue: (r) => r.foreman_name ?? '',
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
      exportValue: (r) => statusLabel(t, r.status),
    },
    {
      key: 'waiting',
      header: t('list.waiting', 'Waiting'),
      sortKey: 'waiting',
      sortValue: (r) => daysWaiting(r, opts.today) ?? -1,
      cell: (r) => {
        const n = daysWaiting(r, opts.today);
        if (n === null) return '—';
        const q = opts.queue?.get(r.id);
        return (
          <div className="flex flex-wrap items-center gap-2">
            <span className={`tabular-nums${n > LATE_AFTER_DAYS ? ' text-destructive-text' : ''}`} data-testid="dsr-waiting">
              {t('list.waitingDays', { defaultValue: '{{count}} days', count: n })}
            </span>
            {q && q.unrated_lines > 0 && <Badge variant="warning-light" data-testid="dsr-unrated">{t('queue.unrated', { defaultValue: '{{count}} without rate', count: q.unrated_lines })}</Badge>}
            {q?.waiting_for_validator && <Badge variant="outline" data-testid="dsr-no-validator">{t('queue.noValidator', 'Waiting for a validator')}</Badge>}
          </div>
        );
      },
      exportValue: (r) => daysWaiting(r, opts.today) ?? '',
    },
  ];
}

/** A report waiting on a validator for more than this many days is late. */
const LATE_AFTER_DAYS = 1;

/** Whole days from the work date to today, for a report waiting for its check or its validation; null for every other state. */
export function daysWaiting(r: Pick<DsrReportListRow, 'status' | 'work_date'>, today = orgDayNow()): number | null {
  if (r.status !== 'submitted' && r.status !== 'waiting_check') return null;
  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.work_date.slice(0, 10)}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000));
}

const STATUS_DEFAULT: Record<string, string> = { draft: 'Draft', waiting_check: 'Waiting for check', submitted: 'Waiting to validate', returned: 'Returned', validated: 'Validated' };
const statusLabel = (t: TFunction, s: string) => t(`status:siteReport.${s}`, STATUS_DEFAULT[s] ?? s);

/**
 * The view pills: every report state, with "All reports" first and "To validate" leading the states. "Waiting for check" is offered only while the
 * check step is on (REQ-15): with the step off no word of it shows. It leads the states, because a checker finds work there.
 */
export function siteReportViewOptions(t: TFunction, counts?: Record<DsrStatus, number>, checkStep = false): Array<{ value: string; label: string; count?: number }> {
  const shown = SITE_REPORT_STATUSES.filter((s) => checkStep || s !== 'waiting_check');
  const statuses = shown.map((s) => ({ value: s, label: statusLabel(t, s), count: counts?.[s] }));
  const lead = statuses.filter((s) => s.value === 'waiting_check' || s.value === 'submitted');
  return [
    { value: '', label: t('list.allReports', { defaultValue: 'All reports' }), count: counts ? shown.reduce((n, k) => n + counts[k], 0) : undefined },
    ...lead,
    ...statuses.filter((s) => !lead.includes(s)),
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
