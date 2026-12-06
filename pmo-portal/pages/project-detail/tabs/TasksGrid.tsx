/**
 * Tasks list built only from library parts: the ReUI data grid on TanStack Table (tree rows,
 * selection, sort, resize) inside a shadcn Card, with shadcn Tabs, Input, Badge, Avatar and Progress.
 */
import React, { useMemo, useState } from 'react';
import { useTable, type ColumnDef, type ExpandedState, type RowSelectionState } from '@tanstack/react-table';
import { SearchIcon } from 'lucide-react';
import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/src/components/reui/data-grid/data-grid';
import { DataGridTable, DataGridTableRowExpand, DataGridTableRowSelect, DataGridTableRowSelectAll } from '@/src/components/reui/data-grid/data-grid-table';
import { DataGridColumnHeader } from '@/src/components/reui/data-grid/data-grid-column-header';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/shadcn/card';
import { Tabs, TabsList, TabsTrigger } from '@/src/components/shadcn/tabs';
import { Input } from '@/src/components/shadcn/input';
import { Badge } from '@/src/components/shadcn/badge';
import { Avatar, AvatarFallback } from '@/src/components/shadcn/avatar';
import { Progress } from '@/src/components/shadcn/progress';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';
import type { TaskGroupRow, WithTaskGroup } from '@/src/lib/db/taskGroups';
import { formatDay } from '@/src/lib/format';
import type { ViewMode } from './taskViewModel';

type Node =
  | { kind: 'section'; id: string; label: string; done: number; total: number; subRows: Node[] }
  | { kind: 'task'; id: string; task: TaskWithRefs; subRows: Node[] };

const STATUS_TABS = ['All', 'To Do', 'In Progress', 'Blocked', 'Done'] as const;
const STATUS_DOT: Record<string, string> = {
  'To Do': 'bg-muted-foreground/50', 'In Progress': 'bg-info', Blocked: 'bg-destructive', Done: 'bg-success',
};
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
}

function buildTree(tasks: TaskWithRefs[], milestones: MilestoneWithProgress[], groups: TaskGroupRow[]): Node[] {
  const ids = new Set(tasks.map((t) => t.id));
  const children = new Map<string, TaskWithRefs[]>();
  const roots: TaskWithRefs[] = [];
  for (const t of tasks) {
    if (t.parent_task_id && ids.has(t.parent_task_id)) children.set(t.parent_task_id, [...(children.get(t.parent_task_id) ?? []), t]);
    else roots.push(t);
  }
  const node = (t: TaskWithRefs): Node => ({ kind: 'task', id: t.id, task: t, subRows: (children.get(t.id) ?? []).map(node) });
  const sections = new Map<string, { label: string; roots: TaskWithRefs[] }>();
  for (const m of [...milestones].sort((a, b) => a.sort_order - b.sort_order)) sections.set(`m:${m.id}`, { label: m.name, roots: [] });
  for (const g of groups) sections.set(`g:${g.id}`, { label: g.name, roots: [] });
  sections.set('none', { label: 'Ungrouped', roots: [] });
  for (const r of roots) {
    const g = (r as TaskWithRefs & WithTaskGroup).task_group_id;
    const key = g && sections.has(`g:${g}`) ? `g:${g}` : r.milestone_id && sections.has(`m:${r.milestone_id}`) ? `m:${r.milestone_id}` : 'none';
    sections.get(key)!.roots.push(r);
  }
  return [...sections].filter(([, s]) => s.roots.length > 0).map(([id, s]) => ({
    kind: 'section', id, label: s.label, total: s.roots.length,
    done: s.roots.filter((r) => r.status === 'Done').length, subRows: s.roots.map(node),
  }));
}

const TasksGrid: React.FC<TasksGridProps> = ({ title, tasks, milestones, taskGroups, today, view, onView, actions, onOpen }) => {
  const [status, setStatus] = useState<(typeof STATUS_TABS)[number]>('All');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<ExpandedState>(true);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});

  const shown = useMemo(() => tasks.filter((t) => (status === 'All' || t.status === status)
    && t.name.toLowerCase().includes(search.trim().toLowerCase())), [tasks, status, search]);
  const data = useMemo(() => buildTree(shown, milestones, taskGroups), [shown, milestones, taskGroups]);

  const columns = useMemo<ColumnDef<DataGridFeatures, Node>[]>(() => [
    {
      id: 'select', size: 44, enableSorting: false, enableResizing: false,
      header: () => <DataGridTableRowSelectAll />,
      cell: ({ row }) => <DataGridTableRowSelect row={row} />,
    },
    {
      id: 'name', accessorFn: (n) => (n.kind === 'task' ? n.task.name : n.label), size: 420,
      meta: { headerTitle: 'Task', fillWidth: true },
      header: ({ column }) => <DataGridColumnHeader column={column} title="Task" />,
      cell: ({ row }) => {
        const n = row.original;
        return <span className="flex min-w-0 items-center gap-1.5">
          <DataGridTableRowExpand row={row} />
          {n.kind === 'section'
            ? <><span className="font-semibold">{n.label}</span><Badge variant="secondary">{n.done}/{n.total}</Badge></>
            : <span className="truncate font-medium">{n.task.name}</span>}
        </span>;
      },
    },
    {
      id: 'assignee', accessorFn: (n) => (n.kind === 'task' ? n.task.assignee?.full_name ?? '' : ''), size: 200,
      meta: { headerTitle: 'Assignee' },
      header: ({ column }) => <DataGridColumnHeader column={column} title="Assignee" />,
      cell: ({ row }) => {
        const n = row.original;
        if (n.kind !== 'task') return null;
        const name = n.task.assignee?.full_name;
        return name
          ? <span className="flex items-center gap-2"><Avatar className="size-6"><AvatarFallback className="text-[10px]">{initials(name)}</AvatarFallback></Avatar><span className="truncate">{name}</span></span>
          : <span className="text-muted-foreground">Unassigned</span>;
      },
    },
    {
      id: 'due', accessorFn: (n) => (n.kind === 'task' ? n.task.end_date ?? '' : ''), size: 140,
      meta: { headerTitle: 'Due' },
      header: ({ column }) => <DataGridColumnHeader column={column} title="Due" />,
      cell: ({ row }) => {
        const n = row.original;
        if (n.kind !== 'task' || !n.task.end_date) return null;
        const late = n.task.status !== 'Done' && n.task.end_date < today;
        return <span className={late ? 'tabular-nums text-destructive' : 'tabular-nums text-muted-foreground'}>{formatDay(n.task.end_date)}</span>;
      },
    },
    {
      id: 'priority', accessorFn: (n) => (n.kind === 'task' ? n.task.priority ?? '' : ''), size: 110,
      meta: { headerTitle: 'Priority' },
      header: ({ column }) => <DataGridColumnHeader column={column} title="Priority" />,
      cell: ({ row }) => (row.original.kind === 'task' && row.original.task.priority
        ? <Badge variant="outline" className="capitalize">{row.original.task.priority}</Badge> : null),
    },
    {
      id: 'status', accessorFn: (n) => (n.kind === 'task' ? n.task.status : ''), size: 170,
      meta: { headerTitle: 'Status' },
      header: ({ column }) => <DataGridColumnHeader column={column} title="Status" />,
      cell: ({ row }) => {
        const n = row.original;
        if (n.kind === 'section') return <Progress value={n.total ? Math.round((n.done / n.total) * 100) : 0} className="w-28" />;
        return <Badge variant="outline" className="gap-1.5"><span aria-hidden className={`size-1.5 rounded-full ${STATUS_DOT[n.task.status] ?? 'bg-muted-foreground'}`} />{n.task.status}</Badge>;
      },
    },
  ], [today]);

  const table = useTable<DataGridFeatures, Node>({
    features: dataGridFeatures,
    data,
    columns,
    getRowId: (n) => n.id,
    getSubRows: (n) => n.subRows,
    enableRowSelection: (row) => row.original.kind === 'task',
    columnResizeMode: 'onChange',
    state: { expanded, rowSelection, columnPinning: { start: ['select', 'name'], end: [] } },
    onExpandedChange: setExpanded,
    onRowSelectionChange: setRowSelection,
  });
  const selected = Object.keys(rowSelection).length;

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b py-4">
        <CardTitle>{title}</CardTitle>
        <CardDescription>{selected > 0 ? `${selected} selected` : `${shown.length} of ${tasks.length} tasks`}</CardDescription>
        <CardAction className="flex items-center gap-2">{actions}</CardAction>
      </CardHeader>
      <div className="flex flex-wrap items-center gap-3 border-b px-(--card-spacing) py-2.5">
        <Tabs value={status} onValueChange={(v) => setStatus(v as typeof status)}>
          <TabsList>{STATUS_TABS.map((s) => <TabsTrigger key={s} value={s} className="px-2.5">{s}</TabsTrigger>)}</TabsList>
        </Tabs>
        <div className="relative ml-auto w-56">
          <SearchIcon aria-hidden className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search tasks" placeholder="Search tasks" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-8" />
        </div>
        <Tabs value={view} onValueChange={(v) => onView(v as ViewMode)}>
          <TabsList>
            <TabsTrigger value="list" className="px-2.5">List</TabsTrigger>
            <TabsTrigger value="board" className="px-2.5">Board</TabsTrigger>
            <TabsTrigger value="timeline" className="px-2.5">Timeline</TabsTrigger>
            <TabsTrigger value="calendar" className="px-2.5">Calendar</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <CardContent className="px-0">
        <DataGrid
          table={table}
          recordCount={shown.length}
          emptyMessage="No tasks match"
          onRowClick={(n: Node) => { if (n.kind === 'task') onOpen(n.task); }}
          tableLayout={{ headerSticky: true, headerBackground: true, rowBorder: true, columnsResizable: true, width: 'fixed' }}
        >
          <div className="max-h-[calc(100dvh-16rem)] w-full overflow-auto">
            <DataGridTable />
          </div>
        </DataGrid>
      </CardContent>
    </Card>
  );
};

export default TasksGrid;
