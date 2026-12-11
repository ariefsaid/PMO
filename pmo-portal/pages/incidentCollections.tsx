import React from 'react';
import { Link } from 'react-router';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { formatDay } from '@/src/lib/format';
import type { Column } from '@/src/components/templates/table/DataTable';
import type { IncidentTaskLine } from '@/src/lib/db/incidents';
import type { EmbeddedListSpec } from '@/pages/lists/useEmbeddedList';

/**
 * The incident record's Tasks collection (#3277 rules 2–3, 6, 7; #3278): the issue's tasks read as
 * the same block as every other list, each row opening its task. The scoped dimension the page owns
 * is the task's state — an issue is worked by what is still open.
 */
export const INCIDENT_TASKS_ID = 'incident-tasks';

type T = (key: string, fallback: string) => string;

export function incidentTasksCollection(
  t: T,
  names: ReadonlyMap<string, string>,
): EmbeddedListSpec<IncidentTaskLine> {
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
    {
      key: 'status', header: t('tasks.col.status', 'Status'), kind: 'status',
      cell: (line) => (task(line) ? <StatusPill record="task" state={task(line)!.status} /> : null),
      exportValue: (line) => task(line)?.status ?? '',
    },
    {
      key: 'assignee', header: t('tasks.col.assignee', 'Person in charge'),
      cell: (line) => (task(line)?.assignee_id ? names.get(task(line)!.assignee_id!) ?? '…' : t('tasks.unassigned', 'Unassigned: assign an owner')),
      exportValue: (line) => (task(line)?.assignee_id ? names.get(task(line)!.assignee_id!) ?? '' : ''),
    },
    {
      key: 'due', header: t('tasks.col.due', 'Fix by'), kind: 'date', align: 'num',
      cell: (line) => (task(line)?.end_date ? <span className="tabular-nums">{formatDay(task(line)!.end_date!)}</span> : '—'),
      exportValue: (line) => task(line)?.end_date ?? '', exportType: 'date',
    },
  ];
  return {
    search: (line) => {
      const row = task(line);
      if (!row) return '';
      return [row.name, row.status, row.assignee_id ? names.get(row.assignee_id) : null].filter(Boolean).join(' ');
    },
    filterDefs: [
      {
        key: 'state',
        label: t('tasks.col.status', 'Status'),
        kind: 'select',
        options: [
          { value: 'open', label: t('tasks.filter.open', 'Still open') },
          { value: 'done', label: t('tasks.filter.done', 'Done') },
        ],
      },
    ],
    matches: (line, values) => {
      if (!values.state) return true;
      const status = task(line)?.status ?? '';
      return values.state === 'done' ? status === 'Done' : status !== 'Done';
    },
    group: {
      label: t('tasks.group.label', 'Group by'),
      options: [{ value: 'status', label: t('tasks.group.status', 'Group: Status') }],
      of: (line) => task(line)?.status ?? null,
    },
    columns,
  };
}
