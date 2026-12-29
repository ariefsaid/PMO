import type { TaskPriority } from '@/src/lib/db/tasks';

/** The display name of a stored task priority. The stored value is data and never changes; only the words are translated. */
export function taskPriorityLabel(priority: TaskPriority, t: (key: string, defaultValue: string) => string): string {
  switch (priority) {
    case 'Urgent': return t('tasks:priority.urgent', 'Urgent');
    case 'High': return t('tasks:priority.high', 'High');
    case 'Normal': return t('tasks:priority.normal', 'Normal');
    case 'Low': return t('tasks:priority.low', 'Low');
    default: return priority;
  }
}
