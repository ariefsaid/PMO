import { ProjectFilterBuilder } from './ProjectFilterBuilder';
import type { TFunction } from 'i18next';
import type { ListExportImportConfig, ListLayoutConfig, ListShowingConfig, ListSearchConfig, ListViewsConfig } from '@/src/components/templates/ListPage';
import type { IconName } from '@/src/components/blocks/Icon';
import { ProjectsExportButton } from './ProjectsExportButton';
import { ImportButton } from '@/src/components/import';
import { trackFilterApplied } from '@/src/lib/analytics';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { useProjectListModel, StatusFilter } from './useProjectListModel';
import type { ProjectView } from '@/src/hooks/useProjectView';

import type { Column } from '@/src/components/templates/table';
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
    importDescriptor,
    budgetImportDescriptor,
    refetch,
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

  const exportImportContent = (
    <>
      <ProjectsExportButton
        prepare={prepareExport}
        disabled={exportDisabled || filtered.length === 0}
        entity={t('projects.title', 'Projects')}
        label={t('projects.export', 'Export')}
        onExport={() => setMoreOpen(false)}
      />
      {/* ImportButton is internally permission-gated (returns null for a non-create real role).
          Opening its wizard must NOT close/unmount this disclosure — DD-BIMP-3. */}
      <ImportButton
        entity="project"
        descriptor={importDescriptor}
        onImported={() => void refetch()}
        label={t('projects.import', 'Import')}
      />
      <ImportButton
        entity="budgetLine"
        label={t('projects.importBudgets', 'Import budgets')}
        descriptor={budgetImportDescriptor}
        onImported={() => void refetch()}
      />
    </>
  );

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
      semantics: 'tabs',
    },
    filterBuilder: <ProjectFilterBuilder model={model} t={t} canViewMoney={canViewMoney} />,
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
