import React from 'react';
import type { TFunction } from 'i18next';
import { ListFilterChips, type ListFilterDef } from '../../lists/ListFilterChips';
import type { ListGroupConfig, ListLayoutConfig, ListSearchConfig, ListShowingConfig, ListViewsConfig } from '@/src/components/templates/ListPage';
import {
  TASK_LAYOUT_ARIA_LABEL, taskFilterStateOfValues, taskFilterValues, taskGroupOptions,
  taskLayoutOptions, taskScopeOptions, type TaskListViewState,
} from './tasksListView';
import type { GroupMode, TaskScope, ViewMode } from './taskViewModel';

import type { ListColumnsConfig } from '@/src/components/templates/table';
/**
 * The project Tasks tab's toolbar, as the assembled list block's configuration (#3278).
 *
 * The block draws the header, the summary strip, the search, the view pills, the filter chips, the
 * Group control, the Columns chooser and "Showing n of N". This module supplies those props; the two
 * pieces only the task register has — the header menus and the bulk selection bar — live beside it
 * in TasksToolbar.tsx.
 */

/** The layout switch's icons, one per layout. */
const LAYOUT_ICONS: Record<ViewMode, 'table' | 'cols' | 'chart-column' | 'cal'> = {
  list: 'table',
  board: 'cols',
  timeline: 'chart-column',
  calendar: 'cal',
};

export interface TasksBlockConfig {
  layouts: ListLayoutConfig<ViewMode>;
  viewsConfig: ListViewsConfig<TaskScope>;
  searchConfig: ListSearchConfig;
  filterBuilder: React.ReactNode;
  groupConfig: ListGroupConfig<GroupMode>;
  columnsConfig?: ListColumnsConfig;
  showing: ListShowingConfig;
  mobileOptionsLabel: string;
  mobileToolbarTestId: string;
  desktopToolbarTestId: string;
  mobileCountTestId: string;
}

export interface TasksToolbarInputs {
  t: TFunction;
  view: ViewMode;
  onView: (view: ViewMode) => void;
  scope: TaskScope;
  onScope: (scope: TaskScope) => void;
  filter: TaskListViewState;
  onFilter: (next: TaskListViewState) => void;
  /** The page's filter fields; the shared chip builder draws them. */
  filterDefs: ListFilterDef[];
  searchText: string;
  onSearchText: (value: string) => void;
  searchResetKey: number;
  groupMode: GroupMode;
  onGroupMode: (mode: GroupMode) => void;
  columnsConfig?: ListColumnsConfig;
  shown: number;
  total: number;
}

/** The block props for the task register's toolbar. */
export function tasksToolbar({
  t, view, onView, scope, onScope, filter, onFilter, filterDefs,
  searchText, onSearchText, searchResetKey, groupMode, onGroupMode, columnsConfig, shown, total,
}: TasksToolbarInputs): TasksBlockConfig {
  return {
    layouts: {
      options: taskLayoutOptions(t).map((option) => ({ ...option, icon: LAYOUT_ICONS[option.value] })),
      value: view,
      onChange: onView,
      ariaLabel: t('project:projectDetail.tasks.viewAriaLabel', TASK_LAYOUT_ARIA_LABEL),
      semantics: 'toggle',
    },
    viewsConfig: {
      options: taskScopeOptions(t),
      value: scope,
      onChange: onScope,
      ariaLabel: t('project:projectDetail.tasks.scopeAriaLabel', 'Task scope'),
      semantics: 'toggle',
    },
    searchConfig: {
      value: searchText,
      onChange: onSearchText,
      settled: true,
      resetKey: searchResetKey,
      placeholder: t('project:projectDetail.tasks.searchPlaceholder', 'Search tasks…'),
      ariaLabel: t('project:projectDetail.tasks.search', 'Search tasks'),
      searchSurface: 'project-tasks',
      module: 'projects',
      resultCount: shown,
    },
    filterBuilder: (
      <ListFilterChips
        defs={filterDefs}
        values={taskFilterValues(filter)}
        onChange={(next) => onFilter(taskFilterStateOfValues(next))}
        testId="tasks-filter-chips"
      />
    ),
    groupConfig: {
      options: taskGroupOptions(t),
      value: groupMode,
      onChange: onGroupMode,
      label: t('project:projectDetail.tasks.groupBy.label', 'Group by'),
      hidden: view !== 'list',
    },
    columnsConfig: view === 'list' || view === 'timeline' ? columnsConfig : undefined,
    showing: { shown, total },
    mobileOptionsLabel: t('ui:table.options', 'Options'),
    mobileToolbarTestId: 'tasks-mobile-toolbar',
    desktopToolbarTestId: 'tasks-toolbar-row',
    mobileCountTestId: 'tasks-mobile-count',
  };
}
