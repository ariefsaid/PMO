import React from 'react';
import { Link } from 'react-router';
import { StatusPill } from '@/src/components/ui';
import { formatDay } from '@/src/lib/format';
import type { Column } from '@/src/components/ui/DataTable';
import type { IncidentTaskLine } from '@/src/lib/db/incidents';
import type { CollectionSpec } from '@/src/lib/collections/spec';

/**
 * The incident record's Tasks collection (map #3277 rules 2–3, 5, 7).
 *
 * Today it is a compact list of rows inside a card: name, assignee + due, a status pill, and an
 * "Add a task" button — no search, filter, sort, group, columns or export. Task rows already open
 * their own record (`/projects/:id/tasks?open=<id>`), which is the row activation the block needs;
 * what is missing is the block around them.
 *
 * The scoped dimension the page owns is the task's state: an issue's tasks are worked by what is
 * still open, so status is the first filter and the only group. `open` counts every task that is
 * not Done — the badge a person reads to know whether the issue still has work.
 */
export function incidentTasksCollection(
  t: (key: string, fallback: string) => string,
  names: ReadonlyMap<string, string>,
): CollectionSpec<IncidentTaskLine> {
  const task = (line: IncidentTaskLine) => line.tasks;
  const columns: Column<IncidentTaskLine>[] = [
    {
      key: 'name', header: t('tasks.name', 'Task'), kind: 'primary', rowHeader: true,
      cell: (line) => {
        const row = task(line);
        if (!row) return t('tasks.hidden', 'A task you cannot view');
        return (
          <Link className="font-medium text-primary-text hover:underline" to={`/projects/${row.project_id}/tasks?open=${encodeURIComponent(row.id)}`}>
            {row.name}
          </Link>
        );
      },
      exportValue: (line) => task(line)?.name ?? '',
    },
    { key: 'status', header: t('common:col.status', 'Status'), kind: 'status', cell: (line) => (task(line) ? <StatusPill record="task" state={task(line)!.status} /> : null), exportValue: (line) => task(line)?.status ?? '' },
    {
      key: 'assignee', header: t('form.assignee', 'Person in charge'),
      cell: (line) => (task(line)?.assignee_id ? names.get(task(line)!.assignee_id!) ?? '…' : t('meetingDetail.minutes.unassigned', 'Unassigned: assign an owner')),
      exportValue: (line) => (task(line)?.assignee_id ? names.get(task(line)!.assignee_id!) ?? '' : ''),
    },
    {
      key: 'due', header: t('form.due', 'Fix by'), kind: 'date', align: 'num',
      cell: (line) => (task(line)?.end_date ? <span className="tabular-nums">{formatDay(task(line)!.end_date!)}</span> : '—'),
      exportValue: (line) => task(line)?.end_date ?? '',
    },
  ];
  return {
    key: 'incident-tasks',
    title: t('tasks.heading', 'Tasks'),
    search: (line) => {
      const row = task(line);
      if (!row) return '';
      return [row.name, row.status, row.assignee_id ? names.get(row.assignee_id) : null].filter(Boolean).join(' ');
    },
    filters: [
      {
        key: 'state',
        label: t('common:col.status', 'Status'),
        options: [
          { value: '', label: t('common:filter.all', 'All') },
          { value: 'open', label: t('tasks.filter.open', 'Still open') },
          { value: 'done', label: t('tasks.filter.done', 'Done') },
        ],
        test: (line, v) => {
          const status = task(line)?.status ?? '';
          return v === 'done' ? status === 'Done' : status !== 'Done';
        },
      },
    ],
    sorts: [
      { key: 'due', label: t('form.due', 'Fix by'), compare: (a, b) => (task(a)?.end_date ?? '9999').localeCompare(task(b)?.end_date ?? '9999') },
      { key: 'name', label: t('tasks.name', 'Task'), compare: (a, b) => (task(a)?.name ?? '').localeCompare(task(b)?.name ?? '') },
    ],
    groups: [{ key: 'status', label: t('common:col.status', 'Status'), of: (line) => task(line)?.status ?? null }],
    columns,
    count: (lines) => lines.filter((line) => (task(line)?.status ?? '') !== 'Done').length,
  };
}
