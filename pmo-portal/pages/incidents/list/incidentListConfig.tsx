import type { TFunction } from 'i18next';
import { StatusPill, type Column } from '@/src/components/ui';
import { formatDay } from '@/src/lib/format';
import { severityVariant } from '@/src/lib/status/statusVariants';
import { statusLabel, type StatusTranslate } from '@/src/lib/status/statusMap';
import { severityLabel } from '@/src/lib/incidents/transitions';
import { isIncidentOverdue } from '@/src/lib/incidents/overdue';
import type { IncidentRow, IncidentStatus } from '@/src/lib/db/incidents';
import type { DeliveryListConfig, ListSortDef } from '@/src/lib/listBlockConfig';

/**
 * `/incidents`' half of the list block (#3277 rule 2, #3284 phase A).
 *
 * #3283 is extracting `IncidentsList` from `pages/Incidents.tsx`, so this module carries the page's whole
 * description of its collection and that extraction consumes it: columns, filters, views, sort keys, groups,
 * and the export — which here reads EVERY matching row on the server, not just the page on screen.
 */

export const INCIDENT_STATUSES: IncidentStatus[] = ['Open', 'Investigating', 'Closed'];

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
      header: t('col.incident', 'Incident'),
      sortKey: 'type',
      cell: (i) => (
        <span className="truncate font-semibold" title={i.description ?? i.type}>
          {t(`type.${i.type}`, i.type)}
        </span>
      ),
      exportValue: (i) => i.type,
    },
    {
      key: 'severity',
      header: t('col.severity', 'Severity'),
      sortKey: 'severity',
      cell: (i) => <StatusPill variant={severityVariant(i.severity)}>{severityLabel(asIncidentText(t), i.severity)}</StatusPill>,
      exportValue: (i) => i.severity,
    },
    {
      key: 'status',
      header: t('col.status', 'Status'),
      sortKey: 'status',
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
      header: t('col.assignee', 'Person in charge'),
      sortKey: 'assignee',
      cell: (i) => <span className="truncate text-muted-foreground">{i.assignee_id ? assigneeName.get(i.assignee_id) ?? '…' : '—'}</span>,
      exportValue: (i) => (i.assignee_id ? assigneeName.get(i.assignee_id) ?? '' : ''),
      colClassName: 'hidden md:table-cell',
    },
    {
      key: 'incident_date',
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
      header: t('col.location', 'Location'),
      sortKey: 'location',
      cell: (i) => (
        <span className="truncate text-muted-foreground" title={i.location ?? ''}>
          {i.location || '—'}
        </span>
      ),
      exportValue: (i) => i.location ?? '',
      colClassName: 'hidden lg:table-cell',
    },
  ];
}

/** Severity order is the workflow's own (Critical worst), so a sort reads "worst first" when ascending is reversed. */
const SEVERITY_RANK: Record<string, number> = { Low: 1, Medium: 2, High: 3, Critical: 4 };

export function incidentSortKeys(t: TFunction, assigneeName: Map<string, string>): ListSortDef<IncidentRow>[] {
  const text = (a: string, b: string) => a.localeCompare(b);
  return [
    { key: 'date', label: t('col.date', 'Date'), compare: (a, b) => a.incident_date.localeCompare(b.incident_date) },
    { key: 'severity', label: t('col.severity', 'Severity'), compare: (a, b) => (SEVERITY_RANK[a.severity] ?? 0) - (SEVERITY_RANK[b.severity] ?? 0) },
    { key: 'status', label: t('col.status', 'Status'), compare: (a, b) => INCIDENT_STATUSES.indexOf(a.status) - INCIDENT_STATUSES.indexOf(b.status) },
    { key: 'assignee', label: t('col.assignee', 'Person in charge'), compare: (a, b) => text(assigneeName.get(a.assignee_id ?? '') ?? '', assigneeName.get(b.assignee_id ?? '') ?? '') },
  ];
}

export function incidentListConfig(input: {
  t: TFunction;
  tStatus: TFunction;
  assigneeName: Map<string, string>;
  currentUserId: string | null;
}): DeliveryListConfig<IncidentRow> {
  const { t, tStatus, assigneeName, currentUserId } = input;
  return {
    key: 'incidents',
    title: t('title', 'Incidents'),
    columns: incidentColumns({ t, tStatus, assigneeName }),
    filters: [
      { key: 'status', label: t('filterByStatus', 'Filter by status'), kind: 'pills', options: INCIDENT_STATUSES.map((s) => ({ value: s, label: incidentStatusLabel(tStatus, s) })) },
      // Overdue is a choice within the list (a due-time segment today), not a dataset switch.
      { key: 'due', label: t('filterByDue', 'Filter by due time'), kind: 'pills', options: [{ value: 'overdue', label: t('overdue', 'Overdue') }] },
      // The project scope line becomes an ordinary chip, cleared like any other.
      { key: 'project', label: t('filterByProject', 'Filter by project'), kind: 'select', options: [] },
    ],
    sortKeys: incidentSortKeys(t, assigneeName),
    groupBy: [
      { key: 'status', label: t('col.status', 'Status'), of: (i) => incidentStatusLabel(tStatus, i.status) },
      { key: 'severity', label: t('col.severity', 'Severity'), of: (i) => i.severity },
      { key: 'assignee', label: t('col.assignee', 'Person in charge'), of: (i) => (i.assignee_id ? assigneeName.get(i.assignee_id) ?? null : null) },
    ],
    views: [
      { key: 'all', label: t('views.all', { defaultValue: 'All incidents' }), params: {} },
      ...(currentUserId ? [{ key: 'mine', label: t('views.mine', { defaultValue: 'My incidents' }), params: { assignee: currentUserId } }] : []),
      { key: 'overdue', label: t('overdue', 'Overdue'), params: { due: 'overdue' } },
      { key: 'closed', label: t('views.closed', { defaultValue: 'Closed' }), params: { status: 'Closed' } },
    ],
    export: {
      entity: 'Incidents',
      columns: incidentColumns({ t, tStatus, assigneeName }),
      // The page already reads every matching row at click time (`useIncidentsExportAll`), not the page on screen.
      scope: 'all',
    },
    search: { server: true },
    exceptions: [
      'Import: an incident is filed from File incident; there is no bulk format.',
      'Saved views are personal until #3280 adds shared views.',
      'Row actions (advance, edit, delete) stay in the row menu; the record opens in the panel and at /incidents/:id.',
    ],
  };
}
