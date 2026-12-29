import { TableFrame } from '@/src/components/templates/table';
/**
 * The compact Tasks list frame, built only from library parts: a shadcn Card holding the title and the
 * header actions, the status tabs with their counts (shadcn Tabs, ReUI Badge), one toolbar row (the
 * "Task contains" search as a shadcn ButtonGroup, the Mine / All scope, the ReUI filter chips, the
 * Settings menu for grouping and columns, the layout tabs), the bulk bar in place of the toolbar while
 * rows are ticked, the grouped grid (MilestoneGroupedList, the ReUI data grid) and a "Showing x of y"
 * footer. The frame owns no data: TasksTab hands it every value and callback.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { SettledText } from '@/src/components/templates/table/SettledText';
import { SearchXIcon, Settings2Icon, UserIcon, UsersIcon } from 'lucide-react';
import { Card } from '@/src/components/shadcn/card';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { ButtonGroup, ButtonGroupText } from '@/src/components/shadcn/button-group';
import { Button } from '@/src/components/shadcn/button';
import { Input } from '@/src/components/shadcn/input';
import { NativeSelect, NativeSelectOption } from '@/src/components/shadcn/native-select';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/src/components/shadcn/dropdown-menu';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { TaskStatus } from '@/src/lib/db/tasks';
import type { GroupMode, TaskScope, ViewMode } from './taskViewModel';
import { TASK_SUMMARY_STATUSES } from './tasksListView';

export interface TasksGridColumnChoice { key: string; label: string; locked?: boolean }

export interface TasksGridProps {
  title: string;
  /** While the tasks load the counts are unknown, so the frame shows placeholders rather than zeros. */
  loading?: boolean;
  /** Tasks in the current scope (Mine / All and the archived disclosure), before the filters. */
  total: number | undefined;
  /** Tasks the filters and the search keep. */
  shown: number;
  actions?: React.ReactNode;
  /** The status tabs: one count per status over the tasks in scope; picking one filters the list. */
  statusCounts: Record<TaskStatus, number>;
  status: TaskStatus | 'all';
  onStatus: (status: TaskStatus | 'all') => void;
  search: string;
  /** Runs once typing settles. */
  onSearch: (value: string) => void;
  /** Change it to drop typed text that has not settled yet. */
  searchResetKey?: number;
  scope: TaskScope;
  onScope: (scope: TaskScope) => void;
  /** The ReUI filter chips (work order, assignee, status). */
  filters: React.ReactNode;
  groupMode: GroupMode;
  /** Absent where only one grouping makes sense (a work order's own Tasks tab). */
  onGroupMode?: (mode: GroupMode) => void;
  columns: TasksGridColumnChoice[];
  hiddenColumns: ReadonlySet<string>;
  onToggleColumn: (key: string) => void;
  view: ViewMode;
  onView: (view: ViewMode) => void;
  /** Present while rows are ticked; it takes the toolbar's place. */
  bulkBar?: React.ReactNode;
  /** Shown instead of the grid's empty body when the filters keep nothing. */
  onClearFilters: () => void;
  children: React.ReactNode;
}

const TasksGrid: React.FC<TasksGridProps> = ({
  title, loading = false, total, shown, actions, statusCounts, status, onStatus, search, onSearch, searchResetKey, scope, onScope, filters,
  groupMode, onGroupMode, columns, hiddenColumns, onToggleColumn, view, onView, bulkBar, onClearFilters, children,
}) => {
  const { t } = useTranslation('project');
  const { t: tStatus } = useTranslation('status');
  // Phone (approved list page): the search, then one row of controls, so the first task shows on the first screen.
  const phone = !useIsDesktop(640);
  const views: Array<{ value: ViewMode; label: string }> = [
    { value: 'list', label: t('projectDetail.tasks.view.list', 'List') },
    { value: 'board', label: t('projectDetail.tasks.view.board', 'Board') },
    { value: 'timeline', label: t('projectDetail.tasks.view.timeline', 'Timeline') },
    { value: 'calendar', label: t('projectDetail.tasks.view.calendar', 'Calendar') },
  ];
  const countsReady = !loading && total !== undefined;
  const allCount = TASK_SUMMARY_STATUSES.reduce((sum, s) => sum + (statusCounts[s] ?? 0), 0);

  return (
    <Card className="gap-0 bg-muted/50 py-0">
      <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
        <div className="min-h-9 min-w-fit flex-1">
          <h2 className="text-sm font-semibold leading-5">{title}</h2>
          {loading
            ? <Skeleton aria-hidden className="mt-1 h-3 w-14" />
            : countsReady && <p className="text-xs leading-4 text-muted-foreground">
              {t('projectDetail.tasks.taskCount', { count: total, defaultValue_one: '{{count}} task', defaultValue_other: '{{count}} tasks' })}
            </p>}
        </div>
        <div data-testid="list-page-header-controls" className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>
      <TableFrame topSeam className="min-w-0">
        <div className="overflow-x-auto border-b px-3">
          <ViewToggle semantics="toggle" showZeroCounts value={status} onChange={onStatus} ariaLabel={t('projectDetail.tasks.statusTabs', 'Tasks by status')}
            options={[
              { value: 'all', label: t('projectDetail.tasks.scopeTab.all', 'All tasks'), count: !countsReady ? undefined : allCount },
              ...TASK_SUMMARY_STATUSES.map((s) => ({ value: s, label: statusLabel('task', s, tStatus), count: !countsReady ? undefined : statusCounts[s] ?? 0, testId: `tasks-tile-${s.toLowerCase().replace(/\s+/g, '-')}` })),
            ]} />
        </div>
        <div className="border-b px-3 py-2.5">
          {bulkBar ?? <div data-testid="tasks-toolbar-row" className="flex flex-wrap items-center gap-2">
            <ButtonGroup className="max-sm:w-full">
              {!phone && <ButtonGroupText className="bg-background">{t('projectDetail.tasks.column.task', 'Task')}</ButtonGroupText>}
              {!phone && <ButtonGroupText className="bg-background font-normal text-muted-foreground">{t('projectDetail.tasks.searchContains', 'contains')}</ButtonGroupText>}
              <SettledText key={searchResetKey} value={search} onSettled={onSearch}>{(text, setText) => <Input
                type="search"
                aria-label={t('projectDetail.tasks.search', 'Search tasks')}
                placeholder={t('projectDetail.tasks.searchPlaceholder', 'Search tasks…')}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="w-44 max-sm:w-auto"
              />}</SettledText>
            </ButtonGroup>
            {phone ? <NativeSelect className="order-1 min-w-24 flex-1" aria-label={t('projectDetail.tasks.scopeAriaLabel', 'Task scope')} value={scope} onChange={(e) => onScope(e.target.value as TaskScope)}>
              <NativeSelectOption value="mine">{t('projectDetail.tasks.scope.mine', 'Mine')}</NativeSelectOption>
              <NativeSelectOption value="all">{t('projectDetail.tasks.scope.all', 'All')}</NativeSelectOption>
            </NativeSelect> : <ButtonGroup aria-label={t('projectDetail.tasks.scopeAriaLabel', 'Task scope')}>
              <Button variant="outline" aria-pressed={scope === 'mine'} onClick={() => onScope('mine')} className="aria-pressed:bg-muted">
                <UserIcon aria-hidden />{t('projectDetail.tasks.scope.mine', 'Mine')}
              </Button>
              <Button variant="outline" aria-pressed={scope === 'all'} onClick={() => onScope('all')} className="aria-pressed:bg-muted">
                <UsersIcon aria-hidden />{t('projectDetail.tasks.scope.all', 'All')}
              </Button>
            </ButtonGroup>}
            {filters}
            <div className={phone ? 'order-2' : 'ms-auto flex items-center gap-2'}>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size={phone ? 'icon' : 'default'} />} aria-label={t('projectDetail.tasks.settings', 'Settings')}>
                  <Settings2Icon aria-hidden />{!phone && t('projectDetail.tasks.settings', 'Settings')}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-52">
                  {phone && <>
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>{t('projectDetail.tasks.viewAriaLabel', 'Task view')}</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={view} onValueChange={(v) => onView(v as ViewMode)}>
                        {views.map((v) => <DropdownMenuRadioItem key={v.value} value={v.value}>{v.label}</DropdownMenuRadioItem>)}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                  </>}
                  {onGroupMode && <>
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>{t('projectDetail.tasks.groupBy.label', 'Group by')}</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={groupMode} onValueChange={(v) => onGroupMode(v as GroupMode)}>
                        <DropdownMenuRadioItem value="phase">{t('projectDetail.tasks.groupBy.phase', 'By phase')}</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="workOrder">{t('projectDetail.tasks.groupBy.workOrder', 'By work order')}</DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                  </>}
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>{t('projectDetail.tasks.columns', 'Columns')}</DropdownMenuLabel>
                    {columns.map((c) => <DropdownMenuCheckboxItem key={c.key} disabled={c.locked} checked={!hiddenColumns.has(c.key)} onCheckedChange={() => onToggleColumn(c.key)}>
                      {c.label}
                    </DropdownMenuCheckboxItem>)}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              {!phone && <ViewToggle semantics="toggle" variant="segmented" value={view} onChange={onView} ariaLabel={t('projectDetail.tasks.viewAriaLabel', 'Task view')} options={views} />}
            </div>
          </div>}
        </div>
        {countsReady && shown === 0 && total > 0 && <div className="flex flex-col items-center gap-2 border-b px-3 py-8 text-center">
          <SearchXIcon aria-hidden className="size-5 text-muted-foreground" />
          <p className="text-sm font-medium">{t('projectDetail.tasks.filteredEmptyTitle', 'No tasks match these filters.')}</p>
          <p className="text-sm text-muted-foreground">{t('projectDetail.tasks.filteredEmptySub', 'Try another status, assignee, or search term.')}</p>
          <Button variant="outline" size="sm" onClick={onClearFilters}>{t('projectDetail.tasks.clearFilters', 'Clear all filters')}</Button>
        </div>}
        {children}
        {countsReady && <div className="border-t px-3 py-2 text-xs text-muted-foreground">
          {t('projectDetail.tasks.showing', {
            shown, total, count: total,
            defaultValue_one: 'Showing {{shown}} of {{total}} task',
            defaultValue_other: 'Showing {{shown}} of {{total}} tasks',
          })}
        </div>}
      </TableFrame>
    </Card>
  );
};

export default TasksGrid;
