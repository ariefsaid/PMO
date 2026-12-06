import React from 'react';
import { useTranslation } from 'react-i18next';
import { scrollBehavior } from '@/src/lib/motion';
import { Menu } from '@/src/components/shadcn/menu';
import { cn } from '@/src/components/ui/cn';
import { menuItemClass, menuPopupClass, menuPopupOrigin } from '@/src/components/ui/menuStyles';
import {
  Button, Checkbox, DateField, Icon, SelectField,
} from '@/src/components/ui';
import type { TaskStatus } from '@/src/lib/db/tasks';
import { STATUS_OPTIONS, type BulkAction } from './taskViewModel';
import type { ProfileRow } from '@/src/lib/db/profiles';

/**
 * The two pieces of the Tasks tab that are not the list block's props: the header's secondary menus
 * (archived rows, the ClickUp setup link, task groups, Add group) and the bulk selection bar. The
 * block's own configuration is produced beside this file (tasksBlockConfig.tsx).
 */

/**
 * The header's secondary controls: the ⋯ menu (archived rows, the ClickUp setup card, the task-group
 * manager) and Add group (a task group or a phase). Both are permission-gated by the tab.
 */
export const TasksHeaderMenus: React.FC<{
  toolbarMenuOpen: boolean;
  setToolbarMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  showArchived: boolean;
  setShowArchived: React.Dispatch<React.SetStateAction<boolean>>;
  onClearSelection: () => void;
  /** Absent inside a work order, whose tab has no project setup card to scroll to (#3282). */
  integrationsRef?: React.RefObject<HTMLDivElement | null>;
  onManageTaskGroups?: () => void;
  onNewGroup?: () => void;
  onNewPhase?: () => void;
}> = ({ toolbarMenuOpen, setToolbarMenuOpen, showArchived, setShowArchived, onClearSelection, integrationsRef, onManageTaskGroups, onNewGroup, onNewPhase }) => {
  const { t } = useTranslation('project');
  return (
  <>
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
            {integrationsRef && (
              <Menu.Item onClick={() => integrationsRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' })} className={menuItemClass}>
                {t('projectDetail.tasks.clickUpSettings', 'ClickUp list and sync')}
              </Menu.Item>
            )}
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
  </>
  );
};

/**
 * The bulk selection bar: what is selected, the four actions the selection allows, and the one
 * confirm row for the chosen action. Rendered between the toolbar and the body (list layout only).
 */
export const TasksBulkBar: React.FC<{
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
  onClearSelection: () => void;
  selectedActiveCount: number;
  assignableProfiles: ProfileRow[];
}> = ({
  selectedCount, canBulkStatus, canBulkEdit, canBulkArchive, bulkAction, setBulkAction, canApplyBulk,
  bulkStatus, setBulkStatus, bulkAssignee, setBulkAssignee, bulkDueDate, setBulkDueDate, bulkClearDueDate,
  setBulkClearDueDate, bulkPending, onApplyBulk, onClearSelection, selectedActiveCount, assignableProfiles,
}) => {
  const { t } = useTranslation('project');
  return selectedCount === 0 ? null : (
  <div className="mb-3.5 flex flex-col gap-2">
    <div role="group" aria-label={t('projectDetail.tasks.bulk.actions', 'Bulk task actions')} className="flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-border bg-secondary/30 px-3 py-2">
      <span aria-live="polite" className="mr-1 text-sm font-medium text-foreground">{t('projectDetail.tasks.bulk.selected', '{{count}} selected', { count: selectedCount })}</span>
      {canBulkStatus && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'status'} onClick={() => { setBulkStatus(''); setBulkAction((current) => current === 'status' ? null : 'status'); }}>{t('projectDetail.tasks.bulk.changeStatus', 'Change status')}</Button>}
      {canBulkEdit && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'assignee'} onClick={() => { setBulkAssignee(''); setBulkAction((current) => current === 'assignee' ? null : 'assignee'); }}>{t('projectDetail.tasks.bulk.reassign', 'Reassign')}</Button>}
      {canBulkEdit && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'due'} onClick={() => { setBulkDueDate(''); setBulkClearDueDate(false); setBulkAction((current) => current === 'due' ? null : 'due'); }}>{t('projectDetail.tasks.bulk.changeDueDate', 'Change due date')}</Button>}
      {canBulkArchive && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'archive'} onClick={() => setBulkAction((current) => current === 'archive' ? null : 'archive')}>{t('projectDetail.tasks.bulk.archive', 'Archive')}</Button>}
      <Button variant="ghost" size="sm" onClick={onClearSelection}>{t('projectDetail.tasks.bulk.clearSelection', 'Clear selection')}</Button>
    </div>
    {bulkAction && canApplyBulk && <div className="flex min-w-0 flex-wrap items-end gap-2 rounded-md border border-border bg-card px-3 py-2.5">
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
        options={[{ value: '', label: t('projectDetail.tasks.bulk.chooseAssignee', 'Choose an assignee') }, { value: '__unassigned__', label: t('projectDetail.tasks.unassigned', 'Unassigned') }, ...assignableProfiles.filter((profile) => profile.status !== 'disabled').map((profile) => ({ value: profile.id, label: profile.full_name }))]}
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
  );
};

/**
 * The header's primary Create as a split button (#3194): the main part opens the new-task form, the
 * chevron menu offers Create task and — where the role may apply templates — Create from template.
 * Rendered by the tab in the list block's primaryAction slot; hidden when neither right is present.
 */
export const TasksCreateAction: React.FC<{
  canCreate: boolean;
  onNewTask: () => void;
  /** Passed only where `can('apply', 'taskTemplate')` (#3194 FR-TTPL-050). */
  onCreateFromTemplate?: () => void;
}> = ({ canCreate, onNewTask, onCreateFromTemplate }) => {
  const { t } = useTranslation('project');
  if (!canCreate && !onCreateFromTemplate) return null;
  return (
    <div className="flex" role="group" aria-label={t('projectDetail.tasks.create', 'Create')}>
      {/* The accessible name keeps the visible word (WCAG 2.5.3) and says what the main part does. */}
      <Button variant="primary" className="rounded-r-none" onClick={canCreate ? onNewTask : onCreateFromTemplate}
        aria-label={canCreate ? t('projectDetail.tasks.createNewTask', 'Create new task') : t('projectDetail.tasks.createFromTemplate', 'Create from template')}>
        <Icon name="plus" />{t('projectDetail.tasks.create', 'Create')}
      </Button>
      <Menu.Root>
        <Menu.Trigger render={<Button variant="primary" className="-ml-px rounded-l-none px-2" />} aria-label={t('projectDetail.tasks.createOptions', 'Create options')}>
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
    </div>
  );
};
