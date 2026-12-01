import type { TFunction } from 'i18next';
import { StatusPill, type Column } from '@/src/components/ui';
import { formatClockTime, formatDay } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { MeetingListItem } from '@/src/lib/db/meetings';
import type { DeliveryListConfig, ListFilterOption, ListSortDef } from '@/src/lib/listBlockConfig';

/**
 * `/meetings`' half of the list block (#3277 rule 2, #3284 phase A).
 *
 * Search runs on the server over notes and titles (DD-MTG-5), so the block's search box is the page's own.
 * Show archived is a DATASET switch — it changes which records exist for the list, not a status within them —
 * so it stays a chip ("Archived"), the same shape as SPK's owner-material toggle. The columns already carry
 * `exportValue`; this ticket adds the Export control that finally uses them.
 */

export function meetingColumns(t: TFunction, tMeetings: TFunction): Column<MeetingListItem>[] {
  return [
    {
      key: 'title',
      header: t('meetings.columns.title', 'Meeting'),
      sortKey: 'title',
      cell: (m) => (
        <span className="flex min-w-0 items-center gap-2" title={m.title}>
          <span className={m.archived_at ? 'truncate font-semibold text-muted-foreground' : 'truncate font-semibold'}>
            {m.title}
          </span>
          {m.archived_at && <StatusPill variant="neutral">{tMeetings('pill.archived', 'Archived')}</StatusPill>}
        </span>
      ),
      exportValue: (m) => m.title,
    },
    {
      key: 'occurred_at',
      header: t('meetings.columns.when', 'When'),
      sortKey: 'when',
      cell: (m) => <span className={m.archived_at ? 'whitespace-nowrap text-muted-foreground' : 'whitespace-nowrap'}>{formatDay(m.occurred_at)}, {formatClockTime(new Date(m.occurred_at))}</span>,
      exportValue: (m) => m.occurred_at,
      exportType: 'date',
    },
    {
      key: 'project',
      header: t('meetings.columns.project', 'Project'),
      sortKey: 'project',
      cell: (m) => <span className={m.archived_at ? 'truncate text-muted-foreground' : 'truncate'} title={m.project?.name}>{m.project ? projectDisplayName(m.project) : '—'}</span>,
      exportValue: (m) => (m.project ? projectDisplayName(m.project) : ''),
    },
    {
      key: 'location',
      header: t('meetings.columns.location', 'Location'),
      sortKey: 'location',
      cell: (m) => <span className={m.archived_at ? 'truncate text-muted-foreground' : 'truncate'}>{m.location ?? '—'}</span>,
      exportValue: (m) => m.location ?? '',
    },
  ];
}

export function meetingSortKeys(t: TFunction): ListSortDef<MeetingListItem>[] {
  const text = (a: string, b: string) => a.localeCompare(b);
  return [
    { key: 'when', label: t('meetings.columns.when', 'When'), compare: (a, b) => a.occurred_at.localeCompare(b.occurred_at) },
    { key: 'title', label: t('meetings.columns.title', 'Meeting'), compare: (a, b) => text(a.title, b.title) },
    { key: 'project', label: t('meetings.columns.project', 'Project'), compare: (a, b) => text(a.project ? projectDisplayName(a.project) : '', b.project ? projectDisplayName(b.project) : '') },
    { key: 'location', label: t('meetings.columns.location', 'Location'), compare: (a, b) => text(a.location ?? '', b.location ?? '') },
  ];
}

export function meetingListConfig(input: {
  t: TFunction;
  tMeetings: TFunction;
  projectOptions: ListFilterOption[];
  currentUserId: string | null;
}): DeliveryListConfig<MeetingListItem> {
  const { t, tMeetings, projectOptions, currentUserId } = input;
  return {
    key: 'meetings',
    title: t('meetings.title', 'Meetings'),
    columns: meetingColumns(t, tMeetings),
    filters: [
      { key: 'project', label: t('meetings.filters.projectLabel', 'Filter by project'), kind: 'select', options: projectOptions },
      // A dataset switch, not a state: it changes which meetings exist for this list.
      { key: 'archived', label: tMeetings('filters.showArchived', 'Show archived'), kind: 'pills', options: [{ value: '1', label: tMeetings('pill.archived', 'Archived') }] },
    ],
    sortKeys: meetingSortKeys(t),
    groupBy: [
      { key: 'project', label: t('meetings.columns.project', 'Project'), of: (m) => (m.project ? projectDisplayName(m.project) : null) },
      { key: 'month', label: t('meetings.group.month', 'Month'), of: (m) => m.occurred_at.slice(0, 7) },
    ],
    views: [
      { key: 'all', label: t('meetings.views.all', { defaultValue: 'All meetings' }), params: {} },
      ...(currentUserId ? [{ key: 'mine', label: t('meetings.views.mine', { defaultValue: 'My meetings' }), params: { author: currentUserId } }] : []),
      { key: 'archived', label: tMeetings('pill.archived', 'Archived'), params: { archived: '1' } },
    ],
    export: {
      entity: t('meetings.title', 'Meetings'),
      columns: meetingColumns(t, tMeetings),
      // The read is cursor-paged with an optional exact total, so export covers the rows loaded.
      scope: 'loaded',
    },
    search: { server: true },
    exceptions: [
      'Import: a meeting is created from New meeting; there is no bulk format.',
      'Export covers the rows loaded: the read is cursor-paged with an optional exact total, and Load more takes the rest.',
      'Saved views are personal until #3280 adds shared views.',
    ],
  };
}
