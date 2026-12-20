import type { TFunction } from 'i18next';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { formatClockTime, formatDay } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { MeetingListItem } from '@/src/lib/db/meetings';
import type { ListFilterDef } from '../../lists/ListFilterChips';

import { type Column } from '@/src/components/templates/table';
/**
 * `/meetings`' half of the list block (#3277 rule 2, #3284 phase B). The block (`ListPage`) owns the header,
 * toolbar, body and pager; this module carries what only the page knows: its columns (table and export), the
 * view pills, the chip fields and the group options — ONE description, so the toolbar and the table cannot
 * drift.
 *
 * Search runs on the server over notes and titles (DD-MTG-5), so the block's search box is the page's own.
 * Show archived is a DATASET switch — it changes which records exist for the list, not a status within them —
 * so it stays a pill ("Archived"), the same shape as SPK's owner-material toggle. The columns already carry
 * `exportValue`; the block's Export & import menu finally uses them.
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

/**
 * The view pills: the whole list, or the archived dataset. ("My meetings" waits for a read that
 * takes the author — `useMeetingsPages` filters on project, search and archived only.)
 */
export function meetingViewOptions(_t: TFunction, tMeetings: TFunction): Array<{ value: string; label: string }> {
  return [
    { value: '', label: tMeetings('views.all', { defaultValue: 'All meetings' }) },
    { value: 'archived', label: tMeetings('pill.archived', 'Archived') },
  ];
}

/** The group options: none, or one of the two facts a section of meetings shares. */
export function meetingGroupOptions(tMeetings: TFunction): Array<{ value: string; label: string }> {
  return [
    { value: 'none', label: tMeetings('group.none', { defaultValue: 'Group: None' }) },
    { value: 'project', label: tMeetings('group.project', { defaultValue: 'Group: Project' }) },
    { value: 'month', label: tMeetings('group.month', { defaultValue: 'Group: Month' }) },
  ];
}

/** A row's group label for `DataTable.groupBy`; null stays ungrouped. */
export function meetingGroupOf(mode: string, m: MeetingListItem): string | null {
  if (mode === 'project') return m.project ? projectDisplayName(m.project) : null;
  if (mode === 'month') return m.occurred_at.slice(0, 7);
  return null;
}

/**
 * The chip fields behind `+ Add filter`. A `?project=` naming no project this user can see stays the
 * ACTIVE choice — the page appends its "Unavailable project" entry so the chip agrees with the URL.
 */
export function meetingFilterDefs(
  t: TFunction,
  projectOptions: Array<{ value: string; label: string }>,
  projectFilter: string,
  projectsLoaded: boolean,
  unresolvedLabel = '…',
): ListFilterDef[] {
  const options = [...projectOptions];
  if (projectFilter && !options.some((o) => o.value === projectFilter)) {
    options.push({
      value: projectFilter,
      // Until the projects have loaded the choice may yet resolve, so it is not called unavailable.
      label: projectsLoaded ? t('meetings.filters.unavailableProject', 'Unavailable project') : unresolvedLabel,
    });
  }
  return [
    { key: 'project', label: t('meetings.filters.projectLabel', 'Filter by project'), kind: 'select', options },
  ];
}
