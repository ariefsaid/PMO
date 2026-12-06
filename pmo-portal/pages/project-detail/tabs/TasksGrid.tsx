/**
 * Tasks list built only from library parts: the ReUI data grid on TanStack Table (task → subtask
 * tree, sort, pagination) and ReUI Filters, inside a shadcn Card with shadcn Tabs, ButtonGroup,
 * Input, Checkbox, Avatar and DropdownMenu, and ReUI Badges. Compact rows: a done-circle, the
 * name, then status, assignee, priority, group and due date, with the row's actions at the end.
 *
 * Unfinished proof. Not yet carried over from the old list, so `__tests__/TasksTab.*` are red for
 * them: row selection and bulk actions, changing status in the row, the link to the source issue,
 * parent roll-up progress, phase and group section rows, `task-<id>` row anchors, the work-order
 * filter.
 */
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTable, type ColumnDef, type ExpandedState } from '@tanstack/react-table';
import { ChevronRightIcon, EllipsisIcon, ListFilterIcon, UserIcon } from 'lucide-react';
import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/src/components/reui/data-grid/data-grid';
import { DataGridTable } from '@/src/components/reui/data-grid/data-grid-table';
import { DataGridColumnHeader } from '@/src/components/reui/data-grid/data-grid-column-header';
import { DataGridPagination } from '@/src/components/reui/data-grid/data-grid-pagination';
import { Filters, createFilterQuery, flattenFilterRules, type FilterField, type FilterQuery } from '@/src/components/reui/filters/filters';
import { Badge } from '@/src/components/reui/badge';
import { Card } from '@/src/components/shadcn/card';
import { Tabs, TabsList, TabsTrigger } from '@/src/components/shadcn/tabs';
import { ButtonGroup, ButtonGroupText } from '@/src/components/shadcn/button-group';
import { Button } from '@/src/components/shadcn/button';
import { Input } from '@/src/components/shadcn/input';
import { Checkbox } from '@/src/components/shadcn/checkbox';
import { Avatar, AvatarFallback } from '@/src/components/shadcn/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/src/components/shadcn/dropdown-menu';
import type { TaskStatus, TaskWithRefs } from '@/src/lib/db/tasks';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';
import type { TaskGroupRow, WithTaskGroup } from '@/src/lib/db/taskGroups';
import { formatDay } from '@/src/lib/format';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { ViewMode } from './taskViewModel';

type Node = { id: string; task: TaskWithRefs; group: string | null; subRows: Node[] };
interface MenuItem { label: string; onClick: () => void; danger?: boolean; disabled?: boolean }

const STATUS_ORDER: TaskStatus[] = ['To Do', 'In Progress', 'Blocked', 'Done'];
const STATUS_DOT: Record<TaskStatus, string> = {
  'To Do': 'bg-status-open-text', 'In Progress': 'bg-warning', Blocked: 'bg-destructive', Done: 'bg-success',
};
const PRIORITY_ORDER = ['Urgent', 'High', 'Normal', 'Low'];
const PRIORITY_TONE: Record<string, string> = {
  Urgent: 'border-destructive/15 bg-status-danger-surface text-destructive-text',
  High: 'border-warning/20 bg-status-warning-surface text-warning-foreground',
  Normal: 'border-violet/15 bg-status-violet-surface text-status-violet-text',
  Low: 'border-border bg-status-neutral-surface text-muted-foreground',
};
const SCOPES = [
  { value: 'all', test: () => true },
  { value: 'active', test: (t: TaskWithRefs) => t.status !== 'Done' },
  { value: 'blocked', test: (t: TaskWithRefs) => t.status === 'Blocked' },
  { value: 'done', test: (t: TaskWithRefs) => t.status === 'Done' },
] as const;
type Scope = (typeof SCOPES)[number]['value'];

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

export interface TasksGridProps {
  title: string;
  tasks: TaskWithRefs[];
  milestones: MilestoneWithProgress[];
  taskGroups: TaskGroupRow[];
  today: string;
  view: ViewMode;
  onView: (view: ViewMode) => void;
  actions?: React.ReactNode;
  onOpen: (task: TaskWithRefs) => void;
  canSetStatus: (task: TaskWithRefs) => boolean;
  onStatusChange: (task: TaskWithRefs, status: TaskStatus) => void;
  rowMenu: (task: TaskWithRefs) => MenuItem[];
  /** Only the signed-in person's tasks; the parent owns the scope (it is in the link). */
  mine: boolean;
  onMine: (on: boolean) => void;
}

/** One rule per field, AND-ed, as the basic chip row draws them. Incomplete rules match everything. */
function matches(task: TaskWithRefs, query: FilterQuery<unknown>): boolean {
  const valueOf: Record<string, string> = {
    status: task.status, priority: task.priority ?? '', assignee: task.assignee?.full_name ?? '',
  };
  return flattenFilterRules(query).every((rule) => {
    const actual = valueOf[rule.path[0]] ?? '';
    const picked = rule.value == null ? [] : Array.isArray(rule.value) ? rule.value.map(String) : [String(rule.value)];
    let ok: boolean;
    switch (rule.operator) {
      case 'empty': ok = actual === ''; break;
      case 'not_empty': ok = actual !== ''; break;
      case 'is': case 'is_any_of': ok = picked.length === 0 || picked.includes(actual); break;
      case 'is_not': case 'is_none_of': ok = !picked.includes(actual); break;
      default: ok = true;
    }
    return rule.negated ? !ok : ok;
  });
}

function buildTree(tasks: TaskWithRefs[], groupName: (t: TaskWithRefs) => string | null): Node[] {
  const ids = new Set(tasks.map((t) => t.id));
  const children = new Map<string, TaskWithRefs[]>();
  const roots: TaskWithRefs[] = [];
  for (const t of tasks) {
    if (t.parent_task_id && ids.has(t.parent_task_id)) children.set(t.parent_task_id, [...(children.get(t.parent_task_id) ?? []), t]);
    else roots.push(t);
  }
  const node = (t: TaskWithRefs): Node => ({ id: t.id, task: t, group: groupName(t), subRows: (children.get(t.id) ?? []).map(node) });
  return roots.map(node);
}

const RowActions: React.FC<{ items: MenuItem[]; label: string }> = ({ items, label }) => (
  <span onClick={(event) => event.stopPropagation()}>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} />}>
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-40">
        {items.map((item) => <DropdownMenuItem key={item.label} disabled={item.disabled} variant={item.danger ? 'destructive' : 'default'} onClick={item.onClick}>{item.label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  </span>
);

const TasksGrid: React.FC<TasksGridProps> = ({ title, tasks, milestones, taskGroups, today, view, onView, actions, onOpen, canSetStatus, onStatusChange, rowMenu, mine, onMine }) => {
  const { t } = useTranslation('project');
  const [scope, setScope] = useState<Scope>('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState<FilterQuery<unknown>>(() => createFilterQuery());
  const [expanded, setExpanded] = useState<ExpandedState>({});

  const groupName = useMemo(() => {
    const groups = new Map(taskGroups.map((g) => [g.id, g.name]));
    const phases = new Map(milestones.map((m) => [m.id, m.name]));
    return (t: TaskWithRefs) => groups.get((t as TaskWithRefs & WithTaskGroup).task_group_id ?? '') ?? (t.milestone_id ? phases.get(t.milestone_id) ?? null : null);
  }, [milestones, taskGroups]);

  const fields = useMemo<FilterField[]>(() => {
    const people = [...new Set(tasks.map((task) => task.assignee?.full_name).filter((n): n is string => !!n))].sort();
    return [
      { id: 'status', label: t('projectDetail.tasks.column.status', 'Status'), type: 'select', options: STATUS_ORDER.map((s) => ({ value: s, label: statusLabel('task', s, t) })) },
      { id: 'priority', label: t('projectDetail.tasks.column.priority', 'Priority'), type: 'select', options: PRIORITY_ORDER.map((p) => ({ value: p, label: p })) },
      { id: 'assignee', label: t('projectDetail.tasks.column.assignee', 'Assignee'), type: 'select', options: people.map((p) => ({ value: p, label: p })) },
    ];
  }, [tasks, t]);
  const scopeLabel: Record<Scope, string> = {
    all: t('projectDetail.tasks.scopeTab.all', 'All tasks'),
    active: t('projectDetail.tasks.scopeTab.active', 'Active'),
    blocked: t('projectDetail.tasks.scopeTab.blocked', 'Blocked'),
    done: t('projectDetail.tasks.scopeTab.done', 'Done'),
  };

  const counts = useMemo(() => Object.fromEntries(SCOPES.map((s) => [s.value, tasks.filter(s.test).length])), [tasks]);
  const shown = useMemo(() => {
    const test = SCOPES.find((s) => s.value === scope)!.test;
    const needle = search.trim().toLowerCase();
    return tasks.filter((t) => test(t) && t.name.toLowerCase().includes(needle) && matches(t, query));
  }, [tasks, scope, search, query]);
  const data = useMemo(() => buildTree(shown, groupName), [shown, groupName]);
  const subtaskCount = tasks.filter((t) => t.parent_task_id).length;

  const columns = useMemo<ColumnDef<DataGridFeatures, Node>[]>(() => {
    const head = (key: string, fallback: string) => t(`projectDetail.tasks.column.${key}`, fallback);
    return [
    {
      id: 'name', accessorFn: (n) => n.task.name, size: 320,
      meta: { headerTitle: head('task', 'Task'), fillWidth: true },
      header: ({ column }) => <DataGridColumnHeader column={column} title={head('task', 'Task')} />,
      cell: ({ row }) => {
        const { task } = row.original;
        const done = task.status === 'Done';
        return <span className="flex min-w-0 items-center gap-2" style={{ paddingInlineStart: row.depth * 24 }}>
          {row.getCanExpand()
            ? <Button variant="ghost" size="icon-xs" aria-expanded={row.getIsExpanded()} aria-label={row.getIsExpanded() ? t('projectDetail.tasks.tree.collapse', 'Hide subtasks of {{name}}', { name: task.name }) : t('projectDetail.tasks.tree.expand', 'Show subtasks of {{name}}', { name: task.name })}
              className="-ms-1 text-muted-foreground" onClick={(e) => { e.stopPropagation(); row.toggleExpanded(); }}>
              <ChevronRightIcon className={row.getIsExpanded() ? 'rotate-90 transition-transform' : 'transition-transform'} />
            </Button>
            : <span aria-hidden className="-ms-1 size-6 shrink-0" />}
          <Checkbox
            checked={done}
            disabled={!canSetStatus(task)}
            onClick={(e) => e.stopPropagation()}
            onCheckedChange={(checked) => onStatusChange(task, checked ? 'Done' : 'To Do')}
            aria-label={done ? t('projectDetail.tasks.reopen', 'Reopen {{name}}', { name: task.name }) : t('projectDetail.tasks.markDone', 'Mark {{name}} done', { name: task.name })}
            className="rounded-full data-checked:border-foreground data-checked:bg-foreground"
          />
          <span className={done ? 'truncate text-muted-foreground line-through' : 'truncate font-medium'}>{task.name}</span>
        </span>;
      },
    },
    {
      id: 'status', accessorFn: (n) => STATUS_ORDER.indexOf(n.task.status), size: 130,
      meta: { headerTitle: head('status', 'Status') },
      header: ({ column }) => <DataGridColumnHeader column={column} title={head('status', 'Status')} />,
      cell: ({ row }) => <Badge variant="outline" className="gap-1.5 font-normal">
        <span aria-hidden className={`size-1.5 rounded-full ${STATUS_DOT[row.original.task.status]}`} />{statusLabel('task', row.original.task.status, t)}
      </Badge>,
    },
    {
      id: 'assignee', accessorFn: (n) => n.task.assignee?.full_name ?? '', size: 170,
      meta: { headerTitle: head('assignee', 'Assignee') },
      header: ({ column }) => <DataGridColumnHeader column={column} title={head('assignee', 'Assignee')} />,
      cell: ({ row }) => {
        const name = row.original.task.assignee?.full_name;
        return name
          ? <span className="flex min-w-0 items-center gap-2"><Avatar size="sm" className="size-5"><AvatarFallback className="text-[9px]">{initials(name)}</AvatarFallback></Avatar><span className="truncate">{name}</span></span>
          : <span className="text-muted-foreground">{t('projectDetail.tasks.unassigned', 'Unassigned')}</span>;
      },
    },
    {
      id: 'priority', accessorFn: (n) => (n.task.priority ? PRIORITY_ORDER.indexOf(n.task.priority) : 9), size: 110,
      meta: { headerTitle: head('priority', 'Priority') },
      header: ({ column }) => <DataGridColumnHeader column={column} title={head('priority', 'Priority')} />,
      cell: ({ row }) => {
        const p = row.original.task.priority;
        return p ? <Badge className={`font-normal ${PRIORITY_TONE[p] ?? ''}`}>{p}</Badge> : null;
      },
    },
    {
      id: 'group', accessorFn: (n) => n.group ?? '', size: 160,
      meta: { headerTitle: head('group', 'Group') },
      header: ({ column }) => <DataGridColumnHeader column={column} title={head('group', 'Group')} />,
      cell: ({ row }) => (row.original.group ? <Badge variant="outline" className="max-w-full truncate font-normal"><span className="truncate">{row.original.group}</span></Badge> : null),
    },
    {
      id: 'due', accessorFn: (n) => n.task.end_date ?? '', size: 110,
      meta: { headerTitle: head('due', 'Due') },
      header: ({ column }) => <DataGridColumnHeader column={column} title={head('due', 'Due')} />,
      cell: ({ row }) => {
        const { task } = row.original;
        if (!task.end_date) return null;
        const late = task.status !== 'Done' && task.end_date < today;
        return <span className={late ? 'tabular-nums text-destructive-text' : 'tabular-nums text-muted-foreground'}>{formatDay(task.end_date)}</span>;
      },
    },
    {
      id: 'actions', size: 52, enableSorting: false, enableResizing: false,
      header: () => <span className="sr-only">{head('actions', 'Actions')}</span>,
      cell: ({ row }) => {
        const items = rowMenu(row.original.task);
        return items.length ? <RowActions items={items} label={t('projectDetail.tasks.rowActionsFor', 'Actions for {{name}}', { name: row.original.task.name })} /> : null;
      },
    },
    ];
  }, [today, canSetStatus, onStatusChange, rowMenu, t]);

  const table = useTable<DataGridFeatures, Node>({
    features: dataGridFeatures,
    data,
    columns,
    getRowId: (n) => n.id,
    getSubRows: (n) => n.subRows,
    paginateExpandedRows: false,
    initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
    state: { expanded },
    onExpandedChange: setExpanded,
  });

  return (
    <Card className="gap-0 bg-muted/50 py-0">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold leading-5">{title}</h2>
          <p className="text-xs leading-4 text-muted-foreground">{t('projectDetail.tasks.taskCount', '{{count}} tasks', { count: tasks.length })}{subtaskCount ? ` · ${t('projectDetail.tasks.subtaskCount', '{{count}} subtasks', { count: subtaskCount })}` : ''}</p>
        </div>
        <div className="flex items-center gap-2">{actions}</div>
      </div>
      <div className="rounded-t-xl border-t bg-card">
        <div className="border-b px-3">
          <Tabs value={scope} onValueChange={(v) => setScope(v as Scope)}>
            <TabsList variant="line" className="h-10 gap-4 p-0">
              {SCOPES.map((s) => <TabsTrigger key={s.value} value={s.value} className="px-1 font-normal data-active:font-medium group-data-horizontal/tabs:after:bottom-[-1px]">
                {scopeLabel[s.value]}<Badge variant="secondary" radius="full" className="font-normal tabular-nums">{counts[s.value]}</Badge>
              </TabsTrigger>)}
            </TabsList>
          </Tabs>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
          <ButtonGroup>
            <ButtonGroupText className="bg-background">{t('projectDetail.tasks.column.task', 'Task')}</ButtonGroupText>
            <ButtonGroupText className="bg-background font-normal text-muted-foreground">{t('projectDetail.tasks.searchContains', 'contains')}</ButtonGroupText>
            <Input aria-label={t('projectDetail.tasks.search', 'Search tasks')} placeholder={t('projectDetail.tasks.searchPlaceholder', 'Search tasks…')} value={search} onChange={(e) => setSearch(e.target.value)} className="w-44" />
          </ButtonGroup>
          <Button variant="outline" aria-pressed={mine} onClick={() => onMine(!mine)}
            className="aria-pressed:border-foreground/30 aria-pressed:bg-muted"><UserIcon />{t('projectDetail.tasks.scope.mine', 'Mine')}</Button>
          <Filters
            fields={fields}
            query={query}
            onQueryChange={setQuery}
            showClear
            trigger={<Button variant="outline"><ListFilterIcon />{t('projectDetail.tasks.filters', 'Filters')}</Button>}
          />
          <Tabs value={view} onValueChange={(v) => onView(v as ViewMode)} className="ml-auto">
            <TabsList>
              <TabsTrigger value="list" className="px-2.5">{t('projectDetail.tasks.view.list', 'List')}</TabsTrigger>
              <TabsTrigger value="board" className="px-2.5">{t('projectDetail.tasks.view.board', 'Board')}</TabsTrigger>
              <TabsTrigger value="timeline" className="px-2.5">{t('projectDetail.tasks.view.timeline', 'Timeline')}</TabsTrigger>
              <TabsTrigger value="calendar" className="px-2.5">{t('projectDetail.tasks.view.calendar', 'Calendar')}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <DataGrid
          table={table}
          recordCount={data.length}
          emptyMessage={t('projectDetail.tasks.filteredEmptyTitle', 'No tasks match these filters')}
          onRowClick={(n: Node) => onOpen(n.task)}
          tableLayout={{ dense: true, headerBackground: true, headerBorder: true, rowBorder: true, width: 'fixed' }}
        >
          <div className="w-full overflow-x-auto border-t">
            <DataGridTable />
          </div>
          <div className="border-t px-3 py-2">
            <DataGridPagination sizes={[10, 25, 50, 100]} />
          </div>
        </DataGrid>
      </div>
    </Card>
  );
};

export default TasksGrid;
