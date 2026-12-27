import React from 'react';
import type { TFunction } from 'i18next';
import type { ListExportImportConfig, ListLayoutConfig, ListShowingConfig, ListSearchConfig, ListViewsConfig } from '@/src/components/templates/ListPage';
import type { IconName } from '@/src/components/blocks/Icon';
import { trackFilterApplied } from '@/src/lib/analytics';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { useProjectListModel, StatusFilter } from './useProjectListModel';
import type { ProjectView } from '@/src/hooks/useProjectView';

import type { Column } from '@/src/components/templates/table';
import { workingSetToQuery } from '@/src/lib/projects/projectFilterQuery';
// The wide toolbar shows the filter at once, so its code comes with the page. Asked for only when drawn, it showed "Loading…" for
// 0.8 s after the list was ready (#3785). A phone opens the filter in a drawer and loads it then.
const ProjectFilterBuilder = lazyWithPreload(() => import('./ProjectFilterBuilder').then((module) => ({ default: module.ProjectFilterBuilder })));
if (typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1280px)').matches) ProjectFilterBuilder.preload().catch(() => undefined);
// eslint-disable-next-line react-refresh/only-export-components -- a lazy part, not an export; HMR-only lint concern
const ProjectsTransferActions = React.lazy(() => import('./ProjectsTransferActions'));
const FILTERS: StatusFilter[] = ['All', 'My Projects', 'Ongoing', 'Completed', 'at-risk'];

interface ProjectsToolbarInputs {
  model: ReturnType<typeof useProjectListModel>;
  prepareExport: () => Promise<{ rows: ProjectWithRefs[]; columns: Column<ProjectWithRefs>[] }>;
  t: TFunction;
  canViewMoney: boolean;
  moreOpen: boolean;
  setMoreOpen: (open: boolean) => void;
}

export interface ProjectsListConfig {
  layouts: ListLayoutConfig<ProjectView>;
  exportImport: ListExportImportConfig;
  searchConfig: ListSearchConfig;
  viewsConfig: ListViewsConfig<StatusFilter>;
  filterBuilder: React.ReactNode;
  activeFilterCount: number;
  deferMobileFilterBuilder: boolean;
  showing: ListShowingConfig;
  mobileOptionsLabel: string;
  mobileToolbarTestId: string;
  desktopToolbarTestId: string;
  mobileCountTestId: string;
}

/**
 * Config-driven inputs for the assembled `ListPage` block on `/projects` (#3278).
 * Projects no longer composes its own desktop or mobile toolbar markup.
 */
export function projectsToolbar({
  model,
  prepareExport,
  t,
  canViewMoney,
  moreOpen,
  setMoreOpen,
}: ProjectsToolbarInputs): ProjectsListConfig {
  const {
    isEngineer,
    setWorkingSet,
    search,
    setSearch,
    filter,
    view,
    onViewChange,
    filtered,
    filterLabels,
    tasksPending,
    tasksError,
  } = model;
  const exportDisabled = isEngineer && filter === 'My Projects' && (tasksPending || tasksError);

  const viewOptions: { value: ProjectView; label: string; icon: IconName }[] = [
    { value: 'table', label: t('projects.view.table', 'Table'), icon: 'table' },
    { value: 'cards', label: t('projects.view.cards', 'Cards'), icon: 'cards' },
    { value: 'calendar', label: t('projects.view.calendar', 'Calendar'), icon: 'cal' },
    { value: 'kanban', label: t('projects.view.board', 'Board'), icon: 'cols' },
  ];

  // Keep this disclosure open while an import wizard is active (DD-BIMP-3).
  const exportImportContent = moreOpen ? <React.Suspense fallback={<span role="status">{t('common:ui.listState.loading', 'Loading…')}</span>}>
    <ProjectsTransferActions model={model} prepareExport={prepareExport} t={t} disabled={exportDisabled || filtered.length === 0} onExport={() => setMoreOpen(false)} />
  </React.Suspense> : null;

  return {
    layouts: {
      options: viewOptions,
      value: view,
      onChange: onViewChange,
      ariaLabel: t('projects.view.ariaLabel', 'Projects view'),
    },
    exportImport: {
      label: t('projects:exportImport', 'Export and import'),
      icon: 'export',
      open: moreOpen,
      onOpenChange: setMoreOpen,
      content: exportImportContent,
    },
    searchConfig: {
      value: search,
      onChange: setSearch,
      placeholder: t('projects.search.placeholder', 'Search projects…'),
      ariaLabel: t('projects.search.ariaLabel', 'Search projects'),
      searchSurface: 'projects-list',
      module: 'projects',
      resultCount: filtered.length,
    },
    viewsConfig: {
      options: FILTERS.map((f) => ({ value: f, label: filterLabels[f] })),
      value: filter,
      onChange: (v) => {
        setWorkingSet((ws) => ({ ...ws, filter: v }));
        trackFilterApplied('status', FILTERS.length, 'projects');
      },
      ariaLabel: t('projects.filters.ariaLabel', 'Status filter'),
      semantics: 'menu',
    },
    filterBuilder: <React.Suspense fallback={<span role="status">{t('common:ui.listState.loading', 'Loading…')}</span>}><ProjectFilterBuilder model={model} t={t} canViewMoney={canViewMoney} /></React.Suspense>,
    activeFilterCount: workingSetToQuery(model.workingSet ?? {}, canViewMoney).rules.length,
    deferMobileFilterBuilder: true,
    showing: {
      shown: filtered.length,
      total: model.all.length,
    },
    mobileOptionsLabel: t('projects:listOptions', 'Options'),
    mobileToolbarTestId: 'projects-mobile-toolbar',
    desktopToolbarTestId: 'projects-toolbar-row',
    mobileCountTestId: 'projects-mobile-count',
  };
}
