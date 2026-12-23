import React from 'react';
import { ChevronRightIcon } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { InsetSection } from '@/src/components/blocks/RecordSection';
import { ListState } from '@/src/components/blocks/ListState';
import { Button } from '@/src/components/shadcn/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/src/components/shadcn/table';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useTasks } from '@/src/hooks/useTasks';
import type { ProjectTabTask } from '@/src/lib/db/tasks';
import { formatDay } from '@/src/lib/format';
import { buildRollups, countedTasks } from '@/src/lib/tasks/taskTree';
import { cn } from '@/src/lib/ui/cn';
import { TaskStatusBadge } from '../project-detail/tabs/TaskStatusCell';
import { daysLate, isOverdue, outlineRows } from '../project-detail/tabs/taskViewModel';

/** The outline stops at this level; deeper tasks count in the total and open from the project's own Tasks tab. */
const MAX_DEPTH = 2;
const ROW_LIMIT = 25;
const CARD_ROW_LIMIT = 15;
/** The list around this table sets a tall row for its own cells; the outline is denser. */
const CELL = 'h-9! py-1';
const LINK = 'font-medium text-primary-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

const ProjectTreePanel: React.FC<{ projectId: string; card: boolean }> = ({ projectId, card }) => {
  const { t } = useTranslation('projects');
  const { t: tProject } = useTranslation('project');
  const navigate = useNavigate();
  const today = useOrgToday();
  const { data, isPending, isError, isFetching, refetch } = useTasks(projectId, { tab: true });
  const [folded, setFolded] = React.useState<ReadonlySet<string>>(() => new Set());

  const live = React.useMemo(() => (data ?? []).filter((task) => task.archived_at == null), [data]);
  const rollups = React.useMemo(() => buildRollups(live), [live]);
  const { rows, depths } = React.useMemo(() => {
    const outline = outlineRows(live, rollups, folded);
    return { rows: outline.roots.flatMap(outline.rowsUnder).filter((task) => (outline.depths.get(task.id) ?? 0) <= MAX_DEPTH), depths: outline.depths };
  }, [live, rollups, folded]);
  // A parent only sums up its subtasks, so the late and blocked counts read the counted tasks.
  const counted = React.useMemo(() => countedTasks(live), [live]);

  const tasksHref = `/projects/${projectId}/tasks`;
  if (isPending) return <ListState variant="loading" rows={3} framed={false} section={t('tree.section', 'Tasks')} />;
  if (isError) return <ListState variant="error" quiet framed={false} title={t('tree.failed', 'Tasks could not be loaded.')} sub={t('tree.failedWhy', 'The connection or the server has a problem.')} onRetry={() => void refetch()} retrying={isFetching} />;
  if (live.length === 0) return (
    <p className="flex flex-wrap gap-x-3 text-muted-foreground">
      {t('tree.empty', 'No tasks in this project yet.')}
      <Link to={tasksHref} className={LINK}>{t('tree.openTasks', 'Open the project tasks')}</Link>
    </p>
  );

  const late = counted.filter((task) => isOverdue(task, today)).length;
  const blocked = counted.filter((task) => task.status === 'Blocked').length;
  const shownRows = rows.slice(0, card ? CARD_ROW_LIMIT : ROW_LIMIT);
  const hrefOf = (task: ProjectTabTask) => `${tasksHref}?open=${encodeURIComponent(task.id)}`;
  const statusOf = (task: ProjectTabTask) => rollups.get(task.id)?.status ?? task.status;
  const indent = (task: ProjectTabTask) => ({ paddingInlineStart: (depths.get(task.id) ?? 0) * (card ? 16 : 24) });
  const fold = (task: ProjectTabTask) => {
    if (rollups.size === 0) return null; // a flat list keeps no room for fold buttons
    if (!rollups.has(task.id) || (depths.get(task.id) ?? 0) >= MAX_DEPTH) return <span aria-hidden className="size-7 shrink-0" />;
    const open = !folded.has(task.id);
    return (
      <Button
        type="button" variant="ghost" size="icon-sm" className="touch-target size-7 shrink-0 text-muted-foreground" aria-expanded={open}
        aria-label={open ? t('tree.collapse', 'Fold subtasks of {{name}}', { name: task.name }) : t('tree.expand', 'Open subtasks of {{name}}', { name: task.name })}
        onClick={() => setFolded((current) => { const next = new Set(current); if (!next.delete(task.id)) next.add(task.id); return next; })}
      ><ChevronRightIcon aria-hidden className={cn('transition-transform duration-150 motion-reduce:transition-none', open && 'rotate-90')} /></Button>
    );
  };
  const due = (task: ProjectTabTask) => {
    const end = rollups.get(task.id)?.end ?? task.end_date;
    if (!end) return null;
    const isLate = isOverdue({ status: statusOf(task), end_date: end }, today);
    const days = isLate ? daysLate(end, today) : 0;
    return <span className={cn('tabular-nums', isLate ? 'text-destructive-text' : 'text-muted-foreground')}>
      {formatDay(end)}{isLate && <> · {days} {days === 1 ? tProject('projectDetail.tasks.dayLate', 'day overdue') : tProject('projectDetail.tasks.daysLate', 'days overdue')}</>}
    </span>;
  };

  const content = (
    <>
      <span role="status" className="sr-only">{t('tree.loaded', '{{count}} tasks loaded', { count: live.length })}</span>
      <div className={cn('flex flex-wrap items-baseline gap-x-3 gap-y-1', !card && 'px-3 py-2')}>
        <span className="font-semibold text-foreground">{t('tree.title', 'Work in this project')}</span>
        <span className="text-muted-foreground">{t('tree.count', '{{count}} tasks', { count: live.length })}</span>
        {late > 0 && <span className="text-destructive-text">{t('tree.late', '{{count}} late', { count: late })}</span>}
        {blocked > 0 && <span className="text-destructive-text">{t('tree.blocked', '{{count}} blocked', { count: blocked })}</span>}
        <Link to={tasksHref} className={cn(LINK, 'ms-auto')}>{t('tree.viewAll', 'View all tasks')}</Link>
      </div>
      {card ? (
        <ul className="divide-y divide-border/70">
          {shownRows.map((task) => (
            <li key={task.id} className="flex items-start gap-1 py-1" style={indent(task)}>
              {fold(task)}
              <Link to={hrefOf(task)} className="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-1 focus-visible:outline-2 focus-visible:outline-ring">
                <span className={cn('break-words text-foreground', rollups.has(task.id) && 'font-semibold')}>{task.name}</span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground"><TaskStatusBadge status={statusOf(task)} />{task.assignee && <span>{task.assignee.full_name}</span>}{due(task)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Table>
          <TableHeader><TableRow>
            <TableHead className="h-9! ps-3">{tProject('projectDetail.tasks.column.task', 'Task')}</TableHead>
            <TableHead className="h-9!">{tProject('projectDetail.tasks.column.status', 'Status')}</TableHead>
            <TableHead className="h-9!">{tProject('projectDetail.tasks.column.assignee', 'Assignee')}</TableHead>
            <TableHead className="h-9!">{tProject('projectDetail.tasks.column.due', 'Due')}</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {shownRows.map((task) => (
              <TableRow key={task.id} className="cursor-pointer" onClick={(event) => { if (!(event.target as HTMLElement).closest('a, button')) void navigate(hrefOf(task)); }}>
                <TableCell className={cn(CELL, 'whitespace-normal ps-3')}><span className="flex items-center gap-1" style={indent(task)}>
                  {fold(task)}
                  <Link to={hrefOf(task)} className={cn('min-w-0 break-words text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring', rollups.has(task.id) && 'font-semibold')}>{task.name}</Link>
                </span></TableCell>
                <TableCell className={CELL}><TaskStatusBadge status={statusOf(task)} /></TableCell>
                <TableCell className={cn(CELL, 'text-muted-foreground')}>{task.assignee?.full_name ?? '—'}</TableCell>
                <TableCell className={CELL}>{due(task) ?? <span className="text-muted-foreground">—</span>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {shownRows.length < live.length && (
        <div className={cn('flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground', !card && 'border-t border-border px-3 py-2')}>
          <span>{t('tree.showing', 'Showing {{shown}} of {{total}} tasks', { shown: shownRows.length, total: live.length })}</span>
          <Link to={tasksHref} className={LINK}>{t('tree.viewAllN', 'View all {{count}} tasks', { count: live.length })}</Link>
        </div>
      )}
    </>
  );
  return card ? <div className="flex flex-col gap-2">{content}</div> : <InsetSection as="div" variant="plain" flush>{content}</InsetSection>;
};

export default ProjectTreePanel;
