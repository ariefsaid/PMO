import React from 'react';
import { Link } from 'react-router';
import { StatusPill } from '@/src/components/ui';
import { formatDay } from '@/src/lib/format';
import type { Column } from '@/src/components/ui/DataTable';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import type { RecordCollectionConfig } from '@/pages/lists/RecordCollection';

/**
 * The meeting record's Action items collection (#3277 rules 2–3, 6; #3278): the tasks minuted out of
 * this meeting, on the same block as every other list. A task that carries a project opens its own
 * task (`?open=`); a meeting-born task with no project has no address until #3281 ships, so it stays
 * plain text — stated in docs/plans/2026-12-01-3288-floor.md.
 */
export const MEETING_ACTION_ITEMS_ID = 'meeting-action-items';

type T = (key: string, fallback: string) => string;

export function meetingActionItemsCollection(t: T): RecordCollectionConfig<TaskWithRefs> {
  const columns: Column<TaskWithRefs>[] = [
    {
      key: 'name', header: t('meetingDetail.actionItems.title', 'Action items'), kind: 'primary', rowHeader: true,
      cell: (task) => (task.project_id ? (
        <Link
          className="font-medium text-primary-text hover:underline"
          to={`/projects/${task.project_id}/tasks?open=${encodeURIComponent(task.id)}`}
        >
          {task.name}
        </Link>
      ) : task.name),
      exportValue: (task) => task.name,
    },
    { key: 'status', header: t('financeCopy.status', 'Status'), kind: 'status', cell: (task) => <StatusPill record="task" state={task.status} />, exportValue: (task) => task.status },
    {
      key: 'owner', header: t('meetingDetail.minutes.ownerLabel', 'Owner'),
      cell: (task) => task.assignee?.full_name ?? t('meetingDetail.minutes.unassigned', 'Unassigned: assign an owner'),
      exportValue: (task) => task.assignee?.full_name ?? '',
    },
    {
      key: 'due', header: t('meetingDetail.minutes.dueLabel', 'Due date'), kind: 'date', align: 'num',
      cell: (task) => (task.end_date ? <span className="tabular-nums">{formatDay(task.end_date)}</span> : '—'),
      exportValue: (task) => task.end_date ?? '', exportType: 'date',
    },
  ];
  return {
    search: (task) => [task.name, task.status, task.assignee?.full_name].filter(Boolean).join(' '),
    filterDefs: [
      {
        key: 'state',
        label: t('financeCopy.status', 'Status'),
        kind: 'select',
        options: [
          { value: 'open', label: t('meetings:record.actionItems.filter.open', 'Still open') },
          { value: 'done', label: t('meetings:record.actionItems.filter.done', 'Done') },
        ],
      },
      {
        key: 'owner',
        label: t('meetingDetail.minutes.ownerLabel', 'Owner'),
        kind: 'select',
        options: [{ value: 'unassigned', label: t('meetingDetail.minutes.unassigned', 'Unassigned: assign an owner') }],
      },
    ],
    matches: (task, values) => {
      if (values.state && (values.state === 'done' ? task.status !== 'Done' : task.status === 'Done')) return false;
      if (values.owner) {
        if (values.owner === 'unassigned') return task.assignee === null;
        return task.assignee?.id === values.owner;
      }
      return true;
    },
    group: {
      label: t('meetings:record.actionItems.group.label', 'Group by'),
      options: [
        { value: 'owner', label: t('meetings:record.actionItems.group.owner', 'Group: Owner') },
        { value: 'status', label: t('meetings:record.actionItems.group.status', 'Group: Status') },
      ],
      of: (task) => task.assignee?.full_name ?? t('meetingDetail.minutes.unassigned', 'Unassigned: assign an owner'),
    },
    columns,
  };
}
