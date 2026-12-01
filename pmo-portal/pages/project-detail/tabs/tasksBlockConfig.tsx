import React from 'react';
import type { TFunction } from 'i18next';
import { Filters } from '@/src/components/reui/filters/filters';
import type { FilterField, FilterQuery } from '@/src/components/reui/filters/filters-types';
import type {
  ListColumnsConfig, ListGroupConfig, ListLayoutConfig, ListSearchConfig, ListShowingConfig, ListViewsConfig,
} from '@/src/components/ui';
import {
  TASK_LAYOUT_ARIA_LABEL, taskFilterQuery, taskFilterStateOf, taskGroupOptions,
  taskLayoutOptions, taskScopeOptions, type TaskListViewState,
} from './tasksListView';
import type { GroupMode, TaskScope, ViewMode } from './taskViewModel';
import { builderLabels } from '../../projects/ProjectFilterBuilder';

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
  filterFields: FilterField<string>[];
  onClearFilters: () => void;
  hasFilters: boolean;
  searchText: string;
  onSearchText: (value: string) => void;
  groupMode: GroupMode;
  onGroupMode: (mode: GroupMode) => void;
  columnsConfig?: ListColumnsConfig;
  shown: number;
  total: number;
}

/** The block props for the task register's toolbar. */
export function tasksToolbar({
  t, view, onView, scope, onScope, filter, onFilter, filterFields, onClearFilters, hasFilters,
  searchText, onSearchText, groupMode, onGroupMode, columnsConfig, shown, total,
}: TasksToolbarInputs): TasksBlockConfig {
  const query = taskFilterQuery(filter);
  return {
    layouts: {
      options: taskLayoutOptions(t).map((option) => ({ ...option, icon: LAYOUT_ICONS[option.value] })),
      value: view,
      onChange: onView,
      ariaLabel: t('project:projectDetail.tasks.viewAriaLabel', TASK_LAYOUT_ARIA_LABEL),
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
      placeholder: t('project:projectDetail.tasks.searchPlaceholder', 'Search tasks…'),
      ariaLabel: t('project:projectDetail.tasks.search', 'Search tasks'),
      searchSurface: 'project-tasks',
      module: 'projects',
      resultCount: shown,
    },
    filterBuilder: (
      <div data-testid="tasks-filter-builder" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <Filters<string>
          fields={filterFields}
          query={query}
          size="sm"
          labels={builderLabels(t)}
          onBeforeQueryChange={(next) => {
            // One rule per field: the address holds one value per chip.
            const ids = next.rules.map((rule) => (rule.type === 'rule' ? rule.path[0] : ''));
            return new Set(ids).size === ids.length;
          }}
          onQueryChange={(next: FilterQuery<string>) => onFilter(taskFilterStateOf(next))}
        />
        {hasFilters && (
          <button type="button" onClick={onClearFilters}
            className="touch-target shrink-0 whitespace-nowrap text-sm font-semibold text-primary-text underline-offset-2 hover:underline">
            {t('project:projectDetail.tasks.clearFilters', 'Clear filters')}
          </button>
        )}
      </div>
    ),
    groupConfig: {
      options: taskGroupOptions(t),
      value: groupMode,
      onChange: onGroupMode,
      label: t('project:projectDetail.tasks.groupBy.label', 'Group by'),
      hidden: view !== 'list',
    },
    columnsConfig: view === 'list' ? columnsConfig : undefined,
    showing: { shown, total },
    mobileOptionsLabel: t('ui:table.options', 'Options'),
    mobileToolbarTestId: 'tasks-mobile-toolbar',
    desktopToolbarTestId: 'tasks-toolbar-row',
    mobileCountTestId: 'tasks-mobile-count',
  };
}
