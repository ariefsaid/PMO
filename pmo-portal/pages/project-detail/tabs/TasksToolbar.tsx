import React from 'react';
import { scrollBehavior } from '@/src/lib/motion';
import { Menu } from '@/src/components/ui/menu';
import { cn } from '@/src/components/ui/cn';
import { menuItemClass, menuPopupClass, menuPopupOrigin } from '@/src/components/ui/menuStyles';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Checkbox,
  Icon,
  SearchMini,
  SelectField,
  ViewToggle,
} from '@/src/components/ui';
import type { TaskStatus } from '@/src/lib/db/tasks';
import { STATUSES, STATUS_OPTIONS, type GroupMode, type ViewMode, type TaskScope, type BulkAction } from './taskViewModel';
import type { ProfileRow } from '@/src/lib/db/profiles';
import { DateField } from '@/src/components/ui/DateField';


/** A select wide enough for its longest option label (the control clips its own label otherwise); the row wraps when it must. */
const fitTo = (labels: string[]): React.CSSProperties => ({
  minWidth: `min(calc(${Math.max(...labels.map((l) => l.length))}ch + 3.5rem), 28rem, 100%)`,
});

/** The tasks toolbar: heading, more-options menu, filters, search, view toggle and the bulk bars. */
const TasksToolbar: React.FC<{
  heading: string;
  toolbarMenuOpen: boolean;
  setToolbarMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  showArchived: boolean;
  setShowArchived: React.Dispatch<React.SetStateAction<boolean>>;
  onClearSelection: () => void;
  integrationsRef: React.RefObject<HTMLDivElement | null>;
  /** #2679: offered only to a manager; opens the task group manager (the panel is otherwise hidden until a group exists). */
  onManageTaskGroups?: () => void;
  canCreate: boolean;
  onNewTask: () => void;
  /** #3194 FR-TTPL-050: passed only where `can('apply', 'taskTemplate')`; adds Create from template to the Create menu. */
  onCreateFromTemplate?: () => void;
  /** #2807: add a task group / a phase without leaving the task view. Omitted when the role may not. */
  onNewGroup?: () => void;
  onNewPhase?: () => void;
  scope: TaskScope;
  setTaskScope: (scope: TaskScope) => void;
  workOrderFilter: string;
  onWorkOrderFilter: (value: string) => void;
  workOrderOptions: { value: string; label: string }[];
  /** #3192: how the list is grouped; the control shows only on the list view. */
  groupMode: GroupMode;
  onGroupMode: (mode: GroupMode) => void;
  statusFilter: TaskStatus | 'all';
  onStatusFilter: (value: TaskStatus | 'all') => void;
  assigneeFilter: string;
  onAssigneeFilter: (value: string) => void;
  searchText: string;
  onSearchText: (value: string) => void;
  view: ViewMode;
  setTaskView: (view: ViewMode) => void;
  state: 'loading' | 'empty' | 'error' | undefined;
  assignableProfiles: ProfileRow[];
  selectedCount: number;
  canBulkStatus: boolean;
  canBulkEdit: boolean;
  canBulkArchive: boolean;
  bulkAction: BulkAction;
  setBulkAction: React.Dispatch<React.SetStateAction<BulkAction>>;
  canApplyBulk: boolean;
  bulkStatus: TaskStatus | '';
  setBulkStatus: React.Dispatch<React.SetStateAction<TaskStatus | ''>>;
  bulkAssignee: string;
  setBulkAssignee: React.Dispatch<React.SetStateAction<string>>;
  bulkDueDate: string;
  setBulkDueDate: React.Dispatch<React.SetStateAction<string>>;
  bulkClearDueDate: boolean;
  setBulkClearDueDate: React.Dispatch<React.SetStateAction<boolean>>;
  bulkPending: boolean;
  onApplyBulk: () => void;
  selectedActiveCount: number;
}> = ({
  heading,
  toolbarMenuOpen,
  setToolbarMenuOpen,
  showArchived,
  setShowArchived,
  onClearSelection,
  integrationsRef,
  onManageTaskGroups,
  canCreate,
  onNewTask,
  onCreateFromTemplate,
  onNewGroup,
  onNewPhase,
  scope,
  setTaskScope,
  workOrderFilter,
  onWorkOrderFilter,
  workOrderOptions,
  groupMode,
  onGroupMode,
  statusFilter,
  onStatusFilter,
  assigneeFilter,
  onAssigneeFilter,
  searchText,
  onSearchText,
  view,
  setTaskView,
  state,
  assignableProfiles,
  selectedCount,
  canBulkStatus,
  canBulkEdit,
  canBulkArchive,
  bulkAction,
  setBulkAction,
  canApplyBulk,
  bulkStatus,
  setBulkStatus,
  bulkAssignee,
  setBulkAssignee,
  bulkDueDate,
  setBulkDueDate,
  bulkClearDueDate,
  setBulkClearDueDate,
  bulkPending,
  onApplyBulk,
  selectedActiveCount,
}) => {
  const { t } = useTranslation('project');
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const allStatuses = t('projectDetail.tasks.filter.allStatuses', 'All statuses');
  const allWorkOrders = t('tasks:workOrderFilter.all', 'All work orders');
  const noWorkOrder = t('tasks:workOrderFilter.none', 'No work order');
  const allAssignees = t('projectDetail.tasks.filter.allAssignees', 'All assignees');
  const unassignedLabel = t('projectDetail.tasks.filter.unassigned', 'Unassigned');
  const groupLabels = [t('projectDetail.tasks.groupBy.phase', 'By phase'), t('projectDetail.tasks.groupBy.workOrder', 'By work order')];
  const statusWidth = fitTo([allStatuses, ...STATUSES]);
  const workOrderWidth = fitTo([allWorkOrders, noWorkOrder, ...workOrderOptions.map((o) => o.label)]);
  const assigneeWidth = fitTo([allAssignees, unassignedLabel, ...assignableProfiles.map((p) => p.full_name)]);
  const groupWidth = fitTo(groupLabels);
  return (
    <>
      <div className="mb-3.5 flex flex-col gap-3 p-[var(--panel-inset)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-page font-bold tracking-[-0.02em]">{heading}</h2>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {state !== 'loading' && state !== 'error' && state !== 'empty' && <ViewToggle<ViewMode>
            options={[
              { value: 'list', label: t('projectDetail.tasks.view.list', 'List') },
              { value: 'board', label: t('projectDetail.tasks.view.board', 'Board') },
              { value: 'timeline', label: t('projectDetail.tasks.view.timeline', 'Timeline') },
              { value: 'calendar', label: t('projectDetail.tasks.view.calendar', 'Calendar') },
            ]}
            value={view}
            onChange={setTaskView}
            ariaLabel={t('projectDetail.tasks.viewAriaLabel', 'Task view')}
          />}
            <Menu.Root open={toolbarMenuOpen} onOpenChange={setToolbarMenuOpen}>
              <Menu.Trigger render={<Button variant="outline" size="sm" />} aria-label={t('projectDetail.tasks.moreOptions', 'More task options')}>
                <span aria-hidden="true">⋯</span>
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={12} className="z-50">
                  <Menu.Popup className={cn(menuPopupClass, 'min-w-[190px]')} style={menuPopupOrigin}>
                    <Menu.CheckboxItem checked={showArchived} onCheckedChange={() => { setShowArchived((value) => !value); onClearSelection(); }} className={menuItemClass}>
                      {showArchived ? t('projectDetail.tasks.hideArchived', 'Hide archived') : t('projectDetail.tasks.showArchived', 'Show archived')}
                    </Menu.CheckboxItem>
                    <Menu.Item onClick={() => integrationsRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' })} className={menuItemClass}>
                      {t('projectDetail.tasks.clickUpSettings', 'ClickUp list and sync')}
                    </Menu.Item>
                    {onManageTaskGroups && (
                      <Menu.Item onClick={onManageTaskGroups} className={menuItemClass}>
                        {t('projectDetail.tasks.taskGroups.menu', 'Task groups')}
                      </Menu.Item>
                    )}
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
            {(onNewGroup || onNewPhase) && <Menu.Root>
              <Menu.Trigger render={<Button variant="outline" size="sm" />}>
                <Icon name="folder" />{t('projectDetail.tasks.addGrouping', 'Add group')}
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={12} className="z-50">
                  <Menu.Popup className={cn(menuPopupClass, 'min-w-[190px]')} style={menuPopupOrigin}>
                    {onNewGroup && <Menu.Item onClick={onNewGroup} className={menuItemClass}>
                      {t('projectDetail.tasks.newTaskGroup', 'Task group')}
                    </Menu.Item>}
                    {onNewPhase && <Menu.Item onClick={onNewPhase} className={menuItemClass}>
                      {t('projectDetail.tasks.newPhase', 'Phase')}
                    </Menu.Item>}
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>}
            {(canCreate || onCreateFromTemplate) && <div className="flex" role="group" aria-label={t('projectDetail.tasks.create', 'Create')}>
              {/* The accessible name keeps the visible word (WCAG 2.5.3) and says what the main part does. */}
              <Button variant="outline" size="sm" className="rounded-r-none" onClick={canCreate ? onNewTask : onCreateFromTemplate}
                aria-label={canCreate ? t('projectDetail.tasks.createNewTask', 'Create new task') : t('projectDetail.tasks.createFromTemplate', 'Create from template')}>
                <Icon name="plus" />{t('projectDetail.tasks.create', 'Create')}
              </Button>
              <Menu.Root>
                <Menu.Trigger render={<Button variant="outline" size="sm" className="-ml-px rounded-l-none px-2" />} aria-label={t('projectDetail.tasks.createOptions', 'Create options')}>
                  <Icon name="chev" className="rotate-90" />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={12} className="z-50">
                    <Menu.Popup className={cn(menuPopupClass, 'min-w-[190px]')} style={menuPopupOrigin}>
                      {canCreate && <Menu.Item onClick={onNewTask} className={menuItemClass}>
                        {t('projectDetail.tasks.createTask', 'Create task')}
                      </Menu.Item>}
                      {onCreateFromTemplate && <Menu.Item onClick={onCreateFromTemplate} className={menuItemClass}>
                        {t('projectDetail.tasks.createFromTemplate', 'Create from template')}
                      </Menu.Item>}
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            </div>}
          </div>
        </div>

        <Button variant="outline" className="sm:hidden" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>{t('ui:filters', 'Filters')}</Button>
        <div className={cn('min-w-0 flex-wrap items-center gap-2 sm:flex', filtersOpen ? 'flex' : 'hidden')}>
          <ViewToggle<TaskScope>
            className="shrink-0"
            options={[
              { value: 'mine', label: t('projectDetail.tasks.scope.mine', 'Mine') },
              { value: 'all', label: t('projectDetail.tasks.scope.all', 'All') },
            ]}
            value={scope}
            onChange={setTaskScope}
            ariaLabel={t('projectDetail.tasks.scopeAriaLabel', 'Task scope')}
            semantics="toggle"
          />
          <div className="min-w-0 flex-1 sm:basis-0" style={statusWidth}>
            <SelectField
              id="tasks-filter-status"
              hideLabel
              label={t('projectDetail.tasks.filter.status', 'Filter by status')}
              value={statusFilter}
              onChange={(value) => onStatusFilter(value as TaskStatus | 'all')}
              options={[
                { value: 'all', label: allStatuses },
                ...STATUSES.map((status) => ({ value: status, label: status })),
              ]}
            />
          </div>
          <div className="min-w-0 basis-full sm:basis-0 sm:flex-1" style={workOrderWidth}>
            <SelectField id="tasks-filter-work-order" hideLabel
              label={t('tasks:workOrderFilter.label', 'Filter by work order')} value={workOrderFilter} onChange={onWorkOrderFilter}
              options={[{ value: 'all', label: allWorkOrders }, { value: 'none', label: noWorkOrder }, ...workOrderOptions]} />
          </div>
          <div className="min-w-0 basis-full sm:basis-0 sm:flex-1" style={assigneeWidth}>
            <SelectField
              id="tasks-filter-assignee"
              hideLabel
              label={t('projectDetail.tasks.filter.assignee', 'Filter by assignee')}
              value={assigneeFilter}
              onChange={onAssigneeFilter}
              options={[
                { value: 'all', label: allAssignees },
                { value: 'unassigned', label: unassignedLabel },
                ...assignableProfiles.map((profile) => ({ value: profile.id, label: profile.full_name })),
              ]}
            />
          </div>
          {view === 'list' && <div className="min-w-0 basis-full sm:basis-0 sm:flex-1" style={groupWidth}>
            <SelectField id="tasks-group-by" hideLabel
              label={t('projectDetail.tasks.groupBy.label', 'Group by')} value={groupMode} onChange={(value) => onGroupMode(value as GroupMode)}
              options={[
                { value: 'phase', label: groupLabels[0] },
                { value: 'workOrder', label: groupLabels[1] },
              ]} />
          </div>}
          <div className="min-w-0 basis-full sm:min-w-40 xl:basis-auto xl:flex-1">
            {/* F6: the shared list-toolbar search (SearchMini) — same shell, magnifier and
                searchbox role the FilterBar/DataTable toolbars give. TextField has no leading
                icon, and inventing a second search look is exactly what the picture sitting caught. */}
            <SearchMini
              aria-label={t('projectDetail.tasks.search', 'Search tasks')}
              placeholder={t('projectDetail.tasks.searchPlaceholder', 'Search tasks…')}
              value={searchText}
              onChange={(event) => onSearchText(event.target.value)}
              containerClassName="w-full min-w-0"
            />
          </div>
          
        </div>
        {view === 'list' && selectedCount > 0 && <div role="group" aria-label={t('projectDetail.tasks.bulk.actions', 'Bulk task actions')} className="flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-border bg-secondary/30 px-3 py-2">
          <span aria-live="polite" className="mr-1 text-sm font-medium text-foreground">{t('projectDetail.tasks.bulk.selected', '{{count}} selected', { count: selectedCount })}</span>
          {canBulkStatus && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'status'} onClick={() => { setBulkStatus(''); setBulkAction((current) => current === 'status' ? null : 'status'); }}>{t('projectDetail.tasks.bulk.changeStatus', 'Change status')}</Button>}
          {canBulkEdit && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'assignee'} onClick={() => { setBulkAssignee(''); setBulkAction((current) => current === 'assignee' ? null : 'assignee'); }}>{t('projectDetail.tasks.bulk.reassign', 'Reassign')}</Button>}
          {canBulkEdit && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'due'} onClick={() => { setBulkDueDate(''); setBulkClearDueDate(false); setBulkAction((current) => current === 'due' ? null : 'due'); }}>{t('projectDetail.tasks.bulk.changeDueDate', 'Change due date')}</Button>}
          {canBulkArchive && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'archive'} onClick={() => setBulkAction((current) => current === 'archive' ? null : 'archive')}>{t('projectDetail.tasks.bulk.archive', 'Archive')}</Button>}
          <Button variant="ghost" size="sm" onClick={onClearSelection}>{t('projectDetail.tasks.bulk.clearSelection', 'Clear selection')}</Button>
        </div>}
        {view === 'list' && bulkAction && canApplyBulk && selectedCount > 0 && <div className="flex min-w-0 flex-wrap items-end gap-2 rounded-md border border-border bg-card px-3 py-2.5">
          {bulkAction === 'status' && <SelectField
            hideLabel
            label={t('projectDetail.tasks.bulk.statusLabel', 'New status for selected tasks')}
            value={bulkStatus}
            onChange={(value) => setBulkStatus(value as TaskStatus | '')}
            options={[{ value: '', label: t('projectDetail.tasks.bulk.chooseStatus', 'Choose a status') }, ...STATUS_OPTIONS]}
          />}
          {bulkAction === 'assignee' && <SelectField
            hideLabel
            label={t('projectDetail.tasks.bulk.assigneeLabel', 'Assignee for selected tasks')}
            value={bulkAssignee}
            onChange={setBulkAssignee}
            options={[{ value: '', label: t('projectDetail.tasks.bulk.chooseAssignee', 'Choose an assignee') }, { value: '__unassigned__', label: t('projectDetail.tasks.unassigned', 'Unassigned') }, ...assignableProfiles.map((profile) => ({ value: profile.id, label: profile.full_name }))]}
          />}
          {bulkAction === 'due' && <>
            <DateField
              label={t('projectDetail.tasks.bulk.dueDateLabel', 'Due date for selected tasks')}
              value={bulkDueDate}
              onChange={(value) => { setBulkDueDate(value); setBulkClearDueDate(false); }}
              disabled={bulkClearDueDate}
            />
            <label className="inline-flex items-center gap-2 pb-2 text-sm text-muted-foreground">
              <Checkbox checked={bulkClearDueDate} onChange={(checked) => { setBulkClearDueDate(checked); if (checked) setBulkDueDate(''); }} label={t('projectDetail.tasks.bulk.clearDueDate', 'Clear due date')} />
            </label>
          </>}
          {bulkAction === 'archive' && <p className="mr-auto text-sm text-muted-foreground">{t('projectDetail.tasks.bulk.archiveHelp', 'Archive {{count}} active selected tasks.', { count: selectedActiveCount })}</p>}
          <Button variant="primary" size="sm" disabled={bulkPending || (bulkAction === 'status' && !bulkStatus) || (bulkAction === 'assignee' && !bulkAssignee) || (bulkAction === 'due' && !bulkDueDate && !bulkClearDueDate)} onClick={onApplyBulk}>
            {bulkPending ? t('projectDetail.tasks.bulk.applying', 'Applying…') : t('projectDetail.tasks.bulk.apply', 'Apply')}
          </Button>
          <Button variant="ghost" size="sm" disabled={bulkPending} onClick={() => setBulkAction(null)}>{t('projectDetail.tasks.bulk.cancel', 'Cancel')}</Button>
        </div>}
      </div>
    </>
  );
};

export default TasksToolbar;
