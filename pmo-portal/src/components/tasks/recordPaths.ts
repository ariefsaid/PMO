import type { RecordLinkType } from '@/src/lib/db/tasks';

/** The page of a record a task follows. */
export function recordPath(type: RecordLinkType, id: string): string {
  if (type === 'procurement') return `/procurement/${id}`;
  if (type === 'expense_claim') return `/expenses/${id}`;
  return `/material-requests/${id}`;
}

/** Where an open task is read: its dedicated record page (#3281). */
export function openTaskPath(task: { id: string }): string {
  return `/tasks/${task.id}`;
}
