import React from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDownIcon, EllipsisIcon, FolderIcon, PlusIcon } from 'lucide-react';
import { scrollBehavior } from '@/src/lib/motion';
import { Button } from '@/src/components/shadcn/button';
import { ButtonGroup } from '@/src/components/shadcn/button-group';
import { Checkbox } from '@/src/components/shadcn/checkbox';
import { Input } from '@/src/components/shadcn/input';
import { NativeSelect, NativeSelectOption } from '@/src/components/shadcn/native-select';
import { Combobox, personOption, type ComboboxOption } from '@/src/components/blocks/fields';
import { usePersonRoleLabel } from '@/src/hooks/usePersonRoleLabel';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/src/components/shadcn/dropdown-menu';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import type { TaskStatus } from '@/src/lib/db/tasks';
import { STATUS_OPTIONS, type BulkAction } from './taskViewModel';
import type { ProfileRow } from '@/src/lib/db/profiles';

/** The bulk reassign choice that clears the assignee of every selected task (written as null). */
export const BULK_UNASSIGNED = '__unassigned__';

/**
 * The Tasks tab's own controls beside the list: the header's secondary menus (archived rows, the
 * ClickUp setup link, task groups, Add group), the bulk selection bar and the split Create. All are
 * built from library parts (shadcn Button, ButtonGroup, DropdownMenu, NativeSelect, Input, Checkbox).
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
  // On a phone Add group sits in the ⋯ menu, so the title and Create share one row.
  const phone = !useIsDesktop(640);
  const canGroup = Boolean(onNewGroup || onNewPhase);
  const groupItems = <>
    {onNewGroup && <DropdownMenuItem onClick={onNewGroup}>{t('projectDetail.tasks.newTaskGroup', 'Task group')}</DropdownMenuItem>}
    {onNewPhase && <DropdownMenuItem onClick={onNewPhase}>{t('projectDetail.tasks.newPhase', 'Phase')}</DropdownMenuItem>}
  </>;
  return (
  <>
    <DropdownMenu open={toolbarMenuOpen} onOpenChange={setToolbarMenuOpen}>
      <DropdownMenuTrigger render={<Button variant="outline" size="icon" />} aria-label={t('projectDetail.tasks.moreOptions', 'More task options')}>
        <EllipsisIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-48">
        <DropdownMenuCheckboxItem checked={showArchived} onCheckedChange={() => { setShowArchived((value) => !value); onClearSelection(); }}>
          {showArchived ? t('projectDetail.tasks.hideArchived', 'Hide archived') : t('projectDetail.tasks.showArchived', 'Show archived')}
        </DropdownMenuCheckboxItem>
        {integrationsRef && (
          <DropdownMenuItem onClick={() => integrationsRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' })}>
            {t('projectDetail.tasks.clickUpSettings', 'ClickUp list and sync')}
          </DropdownMenuItem>
        )}
        {onManageTaskGroups && (
          <DropdownMenuItem onClick={onManageTaskGroups}>
            {t('projectDetail.tasks.taskGroups.menu', 'Task groups')}
          </DropdownMenuItem>
        )}
        {phone && canGroup && <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t('projectDetail.tasks.addGrouping', 'Add group')}</DropdownMenuLabel>
            {groupItems}
          </DropdownMenuGroup>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
    {!phone && canGroup && <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        <FolderIcon aria-hidden />{t('projectDetail.tasks.addGrouping', 'Add group')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-48">
        {groupItems}
      </DropdownMenuContent>
    </DropdownMenu>}
  </>
  );
};

/**
 * The bulk selection bar: what is selected, the four actions the selection allows, and the one
 * confirm row for the chosen action. Rendered in place of the toolbar while a row is ticked.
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
  /** The people read's state, so the picker shows loading or a retryable error, never a quietly short list. */
  peopleStatus?: 'loading' | 'error';
  onRetryPeople?: () => void;
}> = ({
  selectedCount, canBulkStatus, canBulkEdit, canBulkArchive, bulkAction, setBulkAction, canApplyBulk,
  bulkStatus, setBulkStatus, bulkAssignee, setBulkAssignee, bulkDueDate, setBulkDueDate, bulkClearDueDate,
  setBulkClearDueDate, bulkPending, onApplyBulk, onClearSelection, selectedActiveCount, assignableProfiles,
  peopleStatus, onRetryPeople,
}) => {
  const { t } = useTranslation('project');
  const clearDueId = React.useId();
  // One option set for the bulk reassign picker: the Unassigned choice, then every assignable person
  // as the shared person option (#3560), searchable by name or email, detailed by their job role (#3193).
  const roleLabel = usePersonRoleLabel();
  const assigneeChoices: ComboboxOption[] = React.useMemo(() => [
    { value: BULK_UNASSIGNED, label: t('projectDetail.tasks.unassigned', 'Unassigned') },
    ...assignableProfiles
      .filter((profile) => profile.status !== 'disabled')
      .map((profile) => personOption(
        { id: profile.id, name: profile.full_name, email: profile.email, context: [roleLabel(profile)] },
        t('projectDetail.tasks.unnamedPerson', 'Unnamed person'),
      )),
  ], [assignableProfiles, roleLabel, t]);
  const chosenAssignee = assigneeChoices.find((o) => o.value === bulkAssignee) ?? null;
  if (selectedCount === 0) return null;
  const choice = (action: Exclude<BulkAction, null>, reset: () => void) => () => {
    reset();
    setBulkAction((current) => current === action ? null : action);
  };
  return (
  <div className="flex flex-col gap-2">
    <div role="group" aria-label={t('projectDetail.tasks.bulk.actions', 'Bulk task actions')} className="flex min-w-0 flex-wrap items-center gap-2">
      <span aria-live="polite" className="me-1 text-sm font-medium">{t('projectDetail.tasks.bulk.selected', '{{count}} selected', { count: selectedCount })}</span>
      {canBulkStatus && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'status'} onClick={choice('status', () => setBulkStatus(''))}>{t('projectDetail.tasks.bulk.changeStatus', 'Change status')}</Button>}
      {canBulkEdit && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'assignee'} onClick={choice('assignee', () => setBulkAssignee(''))}>{t('projectDetail.tasks.bulk.reassign', 'Reassign')}</Button>}
      {canBulkEdit && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'due'} onClick={choice('due', () => { setBulkDueDate(''); setBulkClearDueDate(false); })}>{t('projectDetail.tasks.bulk.changeDueDate', 'Change due date')}</Button>}
      {canBulkArchive && <Button variant="outline" size="sm" aria-pressed={bulkAction === 'archive'} onClick={choice('archive', () => undefined)}>{t('projectDetail.tasks.bulk.archive', 'Archive')}</Button>}
      <Button variant="ghost" size="sm" onClick={onClearSelection}>{t('projectDetail.tasks.bulk.clearSelection', 'Clear selection')}</Button>
    </div>
    {bulkAction && canApplyBulk && <div className="flex min-w-0 flex-wrap items-center gap-2">
      {bulkAction === 'status' && <NativeSelect
        size="sm"
        aria-label={t('projectDetail.tasks.bulk.statusLabel', 'New status for selected tasks')}
        value={bulkStatus}
        onChange={(e) => setBulkStatus(e.target.value as TaskStatus | '')}
      >
        <NativeSelectOption value="">{t('projectDetail.tasks.bulk.chooseStatus', 'Choose a status')}</NativeSelectOption>
        {STATUS_OPTIONS.map((o) => <NativeSelectOption key={o.value} value={o.value}>{o.label}</NativeSelectOption>)}
      </NativeSelect>}
      {bulkAction === 'assignee' && <Combobox searchSurface="person-picker" module="tasks"
        label={t('projectDetail.tasks.bulk.assigneeLabel', 'Assignee for selected tasks')}
        hideLabel
        className="w-64"
        value={bulkAssignee || null}
        selectedOption={chosenAssignee}
        loadOptions={async () => assigneeChoices}
        statusOverride={peopleStatus}
        onRetry={onRetryPeople}
        onChange={(v) => setBulkAssignee(v)}
        clearable
        onClear={() => setBulkAssignee('')}
        placeholder={
          peopleStatus === 'loading'
            ? t('projectDetail.tasks.form.loadingPeople', 'Loading people…')
            : t('projectDetail.tasks.bulk.chooseAssignee', 'Choose an assignee')
        }
        searchPlaceholder={t('projectDetail.tasks.bulk.searchPeople', 'Search people…')}
        noun="person"
      />}
      {bulkAction === 'due' && <>
        <Input
          type="date"
          aria-label={t('projectDetail.tasks.bulk.dueDateLabel', 'Due date for selected tasks')}
          value={bulkDueDate}
          onChange={(e) => { setBulkDueDate(e.target.value); setBulkClearDueDate(false); }}
          disabled={bulkClearDueDate}
          className="h-7 w-40"
        />
        <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox id={clearDueId} checked={bulkClearDueDate} onCheckedChange={(checked) => { setBulkClearDueDate(!!checked); if (checked) setBulkDueDate(''); }} />
          <label htmlFor={clearDueId}>{t('projectDetail.tasks.bulk.clearDueDate', 'Clear due date')}</label>
        </span>
      </>}
      {bulkAction === 'archive' && <p className="text-sm text-muted-foreground">{t('projectDetail.tasks.bulk.archiveHelp', 'Archive {{count}} active selected tasks.', { count: selectedActiveCount })}</p>}
      <Button size="sm" disabled={bulkPending || (bulkAction === 'status' && !bulkStatus) || (bulkAction === 'assignee' && !bulkAssignee) || (bulkAction === 'due' && !bulkDueDate && !bulkClearDueDate)} onClick={onApplyBulk}>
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
 * Hidden when neither right is present.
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
    <ButtonGroup aria-label={t('projectDetail.tasks.create', 'Create')}>
      {/* The accessible name keeps the visible word (WCAG 2.5.3) and says what the main part does. */}
      <Button onClick={canCreate ? onNewTask : onCreateFromTemplate}
        aria-label={canCreate ? t('projectDetail.tasks.createNewTask', 'Create new task') : t('projectDetail.tasks.createFromTemplate', 'Create from template')}>
        <PlusIcon aria-hidden />{t('projectDetail.tasks.create', 'Create')}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button size="icon" className="border-s border-primary-foreground/20" />} aria-label={t('projectDetail.tasks.createOptions', 'Create options')}>
          <ChevronDownIcon aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-48">
          {canCreate && <DropdownMenuItem onClick={onNewTask}>{t('projectDetail.tasks.createTask', 'Create task')}</DropdownMenuItem>}
          {onCreateFromTemplate && <DropdownMenuItem onClick={onCreateFromTemplate}>{t('projectDetail.tasks.createFromTemplate', 'Create from template')}</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  );
};
