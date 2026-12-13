import type { TFunction } from 'i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { formatDay } from '@/src/lib/format';
import { severityVariant } from '@/src/lib/status/statusVariants';
import { statusLabel, type StatusTranslate } from '@/src/lib/status/statusMap';
import { severityLabel } from '@/src/lib/incidents/transitions';
import { isIncidentOverdue } from '@/src/lib/incidents/overdue';
import type { IncidentRow, IncidentStatus } from '@/src/lib/db/incidents';
import type { ListFilterDef } from '../../lists/ListFilterChips';

import { type Column } from '@/src/components/templates/table';
/**
 * `/incidents`' half of the list block (#3277 rule 2, #3284 phase B). The block (`ListPage`) owns the header,
 * toolbar, body and pager; this module carries what only the page knows: its columns (table and export), the
 * view pills, the chip fields, the group options — ONE description, so the toolbar and the table cannot drift.
 *
 * #3283 is extracting `IncidentsList` from `pages/Incidents.tsx`, so the page consumes these builders directly.
 */

export const INCIDENT_STATUSES: IncidentStatus[] = ['Open', 'Investigating', 'Closed'];

/** The pill strip a header sorts by, in workflow order — a sort reads "worst / latest state first" from it. */
const SEVERITY_RANK: Record<string, number> = { Low: 1, Medium: 2, High: 3, Critical: 4 };

/**
 * The incident helpers are typed to their own namespaces while this module takes a plain translator (the block
 * hands it whatever `t` the page holds). Both are the same react-i18next function at runtime.
 */
const asIncidentText = (t: TFunction) => t as unknown as TFunction<'incidents'>;
const asStateText = (t: TFunction) => t as unknown as StatusTranslate;

export function incidentStatusLabel(tStatus: TFunction, status: IncidentStatus): string {
  return statusLabel('incident', status, asStateText(tStatus));
}

export function incidentColumns(input: {
  t: TFunction;
  tStatus: TFunction;
  assigneeName: Map<string, string>;
}): Column<IncidentRow>[] {
  const { t, tStatus, assigneeName } = input;
  return [
    {
      key: 'type',
      size: 220, minSize: 160,
      header: t('col.incident', 'Incident'),
      sortKey: 'type',
      lead: () => <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-md border bg-card text-muted-foreground"><Icon name="alert" /></span>,
      cell: (i) => (
        <span className="block min-w-0" title={i.description ?? i.type}>
          <span className="block truncate font-semibold">{t(`type.${i.type}`, i.type)}</span>
          {i.description && <span className="block truncate text-xs font-normal text-muted-foreground">{i.description}</span>}
        </span>
      ),
      exportValue: (i) => i.type,
    },
    {
      key: 'severity',
      size: 120, minSize: 104,
      header: t('col.severity', 'Severity'),
      sortKey: 'severity',
      // Severity order is the workflow's own (Critical worst), not alphabetical.
      sortValue: (i) => SEVERITY_RANK[i.severity] ?? 0,
      cell: (i) => <StatusPill variant={severityVariant(i.severity)}>{severityLabel(asIncidentText(t), i.severity)}</StatusPill>,
      exportValue: (i) => i.severity,
    },
    {
      key: 'status',
      size: 150, minSize: 120,
      header: t('col.status', 'Status'),
      sortKey: 'status',
      sortValue: (i) => INCIDENT_STATUSES.indexOf(i.status),
      cell: (i) => (
        <span className="flex flex-wrap items-center gap-1">
          <StatusPill record="incident" state={i.status} />
          {isIncidentOverdue(i) && <StatusPill variant="lost">{t('overdue', 'Overdue')}</StatusPill>}
        </span>
      ),
      exportValue: (i) => incidentStatusLabel(tStatus, i.status),
    },
    {
      key: 'assignee',
      size: 160, minSize: 120,
      header: t('col.assignee', 'Person in charge'),
      sortKey: 'assignee',
      cell: (i) => <span className="truncate text-muted-foreground">{i.assignee_id ? assigneeName.get(i.assignee_id) ?? '…' : '—'}</span>,
      exportValue: (i) => (i.assignee_id ? assigneeName.get(i.assignee_id) ?? '' : ''),
      colClassName: 'hidden md:table-cell',
    },
    {
      key: 'incident_date',
      size: 110, minSize: 100,
      header: t('col.date', 'Date'),
      kind: 'date',
      sortKey: 'date',
      cell: (i) => <span className="tabular text-muted-foreground">{formatDay(i.incident_date)}</span>,
      exportValue: (i) => i.incident_date,
      exportType: 'date',
      colClassName: 'hidden sm:table-cell',
    },
    {
      key: 'location',
      size: 260, minSize: 160,
      header: t('col.location', 'Location'),
      sortKey: 'location',
      cell: (i) => (
        <span className="block min-w-0 break-words whitespace-normal text-muted-foreground" title={i.location ?? ''}>
          {i.location || '—'}
        </span>
      ),
      exportValue: (i) => i.location ?? '',
      colClassName: 'hidden lg:table-cell',
    },
  ];
}

/** The view pills: the whole list, a workflow state, or the overdue segment of today. */
export function incidentViewOptions(t: TFunction, tStatus: TFunction): Array<{ value: string; label: string }> {
  return [
    { value: '', label: t('views.all', { defaultValue: 'All incidents' }) },
    ...INCIDENT_STATUSES.map((s) => ({ value: s, label: incidentStatusLabel(tStatus, s) })),
    { value: 'overdue', label: t('overdue', 'Overdue') },
  ];
}

/** The group options: none, or one of the three facts a section of incidents shares. */
export function incidentGroupOptions(t: TFunction): Array<{ value: string; label: string }> {
  return [
    { value: 'none', label: t('group.none', { defaultValue: 'Group by: None' }) },
    { value: 'status', label: `${t('group.status', { defaultValue: 'Group by: Status' })}` },
    { value: 'severity', label: t('group.severity', { defaultValue: 'Group by: Severity' }) },
    { value: 'assignee', label: t('group.assignee', { defaultValue: 'Group by: Person in charge' }) },
  ];
}
/** A row's group label for `DataTable.groupBy`; null stays ungrouped. */
export function incidentGroupOf(
  mode: string,
  row: IncidentRow,
  tStatus: TFunction,
  assigneeName: Map<string, string>,
): string | null {
  if (mode === 'status') return incidentStatusLabel(tStatus, row.status);
  if (mode === 'severity') return severityLabel(asIncidentText(tStatus), row.severity);
  if (mode === 'assignee') return row.assignee_id ? assigneeName.get(row.assignee_id) ?? null : null;
  return null;
}

/**
 * The chip fields behind `+ Add filter`. Overdue is a pill (above); the project scope line is an ordinary chip,
 * cleared like any other.
 */
export function incidentFilterDefs(t: TFunction, projectOptions: Array<{ value: string; label: string }>): ListFilterDef[] {
  return [
    { key: 'project', label: t('filterByProject', 'Filter by project'), kind: 'select', options: projectOptions },
  ];
}
