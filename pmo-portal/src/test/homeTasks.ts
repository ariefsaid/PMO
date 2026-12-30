import type { HomeTask, HomeTasks } from '@/src/lib/db/tasks';

type TaskFact = { id?: string; name?: string; status: string; end_date: string | null; project_id?: string | null; project_name?: string | null };
const HOME_ROWS = 5;

/** Sunday of the week `day` belongs to. */
function weekEnd(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + ((7 - date.getUTCDay()) % 7));
  return date.toISOString().slice(0, 10);
}

/**
 * What `my_home_tasks` answers for a person who holds these tasks and manages the projects of `projectTasks`.
 * The rules themselves are proven in pgTAP 3180.
 */
export function answerHomeTasks(tasks: readonly TaskFact[], today: string, projectTasks: readonly TaskFact[] = []): HomeTasks {
  const late = (task: TaskFact) => task.status !== 'Done' && task.end_date !== null && task.end_date < today;
  const open = tasks.filter((task) => task.status !== 'Done');
  const soonest = (a: TaskFact, b: TaskFact) => (a.end_date ?? '').localeCompare(b.end_date ?? '');
  const thisWeek = open.filter((task) => task.end_date !== null && task.end_date >= today && task.end_date <= weekEnd(today));
  const draw = (rows: TaskFact[]) => rows.slice(0, HOME_ROWS) as unknown as HomeTask[];
  const lateByProject: Record<string, number> = {};
  for (const task of projectTasks) if (task.project_id && late(task)) lateByProject[task.project_id] = (lateByProject[task.project_id] ?? 0) + 1;
  return {
    today,
    late: open.filter(late).length,
    dueToday: open.filter((task) => task.end_date === today).length,
    rows: draw([...open.filter(late).sort(soonest), ...thisWeek]),
    next: draw([...open].sort(soonest)),
    lateByProject,
  };
}

/** Turn a mocked task-list query into the mocked home read, so a test keeps stating the person's tasks as a plain list. */
export function mockHomeTasks<Q extends { data?: unknown }>(query: Q, today: string, projectTasks?: readonly unknown[]) {
  return { ...query, data: query.data ? answerHomeTasks(query.data as TaskFact[], today, projectTasks as TaskFact[]) : undefined };
}
