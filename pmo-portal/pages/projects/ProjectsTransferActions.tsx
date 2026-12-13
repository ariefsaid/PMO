import React, { useMemo } from 'react';
import type { TFunction } from 'i18next';
import { ProjectsExportButton } from './ProjectsExportButton';
import { ImportButton } from '@/src/components/import';
import { makeProjectImportDescriptor, makeBudgetImportDescriptor } from '@/src/lib/import';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { Column } from '@/src/components/templates/table';
import type { useProjectListModel } from './useProjectListModel';

export default function ProjectsTransferActions({ model, prepareExport, t, disabled, onExport }: {
  model: ReturnType<typeof useProjectListModel>;
  prepareExport: () => Promise<{ rows: ProjectWithRefs[]; columns: Column<ProjectWithRefs>[] }>;
  t: TFunction;
  disabled: boolean;
  onExport: () => void;
}) {
  const { clientCompanies, projectManagers, all, budgetImportBatchId, refetch } = model;
  const project = useMemo(() => makeProjectImportDescriptor(clientCompanies, projectManagers.map((m) => ({ id: m.id, name: m.full_name }))), [clientCompanies, projectManagers]);
  const budget = useMemo(() => makeBudgetImportDescriptor(all.map((p) => ({ id: p.id, name: p.name })), budgetImportBatchId), [all, budgetImportBatchId]);
  return <>
    <ProjectsExportButton prepare={prepareExport} disabled={disabled} entity={t('projects.title', 'Projects')} label={t('projects.export', 'Export')} onExport={onExport} />
    <ImportButton entity="project" descriptor={project} onImported={() => void refetch()} label={t('projects.import', 'Import')} />
    <ImportButton entity="budgetLine" descriptor={budget} onImported={() => void refetch()} label={t('projects.importBudgets', 'Import budgets')} />
  </>;
}
