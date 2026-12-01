import React from 'react';
import { Link } from 'react-router';
import { StatusPill } from '@/src/components/ui';
import { formatDay } from '@/src/lib/format';
import type { Column } from '@/src/components/ui/DataTable';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import type { CollectionSpec } from '@/src/lib/collections/spec';

/**
 * The meeting record's Action items collection (map #3277 rules 2–3, 5).
 *
 * Today it is a fixed table inside a card: action, status, owner, due date — no search, filter,
 * sort, group, columns or export, and a row only links when the task carries a project (a
 * meeting-born task may have none, DD-TASK-1). Tasks ARE addressed by `?open=` on their project's
 * task list, which is the row activation the block needs; a project-less task has no address until
 * the task page (#3281) ships, so it stays plain text and is stated as an exception.
 *
 * The page owns the dimensions the meetings workflow actually uses: the owner ("whose item is it")
 * and the state ("what is still open"). The badge counts the open items, because that is the
 * question a person asks of a meeting they just left.
 */
export function meetingActionItemsCollection(t: (key: string, fallback: string) => string): CollectionSpec<TaskWithRefs> {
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
      exportValue: (task) => task.end_date ?? '',
    },
  ];
  return {
    key: 'meeting-action-items',
    title: t('meetingDetail.actionItems.title', 'Action items'),
    search: (task) => [task.name, task.status, task.assignee?.full_name].filter(Boolean).join(' '),
    filters: [
      {
        key: 'state',
        label: t('financeCopy.status', 'Status'),
        options: [
          { value: '', label: t('common:filter.all', 'All') },
          { value: 'open', label: t('meetingDetail.actionItems.filter.open', 'Still open') },
          { value: 'done', label: t('meetingDetail.actionItems.filter.done', 'Done') },
        ],
        test: (task, v) => (v === 'done' ? task.status === 'Done' : task.status !== 'Done'),
      },
      {
        key: 'owner',
        label: t('meetingDetail.minutes.ownerLabel', 'Owner'),
        // The roster is small and changes per meeting: the block fills these from the rows it has.
        options: [{ value: '', label: t('common:filter.all', 'All') }],
        test: (task, v) => (v === 'unassigned' ? task.assignee === null : task.assignee?.id === v),
      },
    ],
    sorts: [
      { key: 'due', label: t('meetingDetail.minutes.dueLabel', 'Due date'), compare: (a, b) => (a.end_date ?? '9999').localeCompare(b.end_date ?? '9999') },
      { key: 'name', label: t('meetingDetail.actionItems.title', 'Action items'), compare: (a, b) => a.name.localeCompare(b.name) },
    ],
    groups: [
      { key: 'owner', label: t('meetingDetail.minutes.ownerLabel', 'Owner'), of: (task) => task.assignee?.full_name ?? t('meetingDetail.minutes.unassigned', 'Unassigned: assign an owner') },
      { key: 'status', label: t('financeCopy.status', 'Status'), of: (task) => task.status },
    ],
    columns,
    count: (tasks) => tasks.filter((task) => task.status !== 'Done').length,
  };
}
