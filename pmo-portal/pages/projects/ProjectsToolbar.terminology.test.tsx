import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { projectsToolbar } from './ProjectsToolbar';

const modules = vi.hoisted(() => ({ export: 0, import: 0 }));
vi.mock('./ProjectsExportButton', () => {
  modules.export++;
  return { ProjectsExportButton: ({ entity }: { entity: string }) => <span data-testid="export-entity">{entity}</span> };
});
vi.mock('./ProjectFilterBuilder', () => ({ ProjectFilterBuilder: () => null }));
vi.mock('@/src/components/import', () => { modules.import++; return { ImportButton: () => null }; });

describe('project export wording', () => {
  it('loads transfer actions when opened and uses the translated organisation label', async () => {
    const model = { all: [], clientCompanies: [], projectManagers: [], budgetImportBatchId: 'batch', filtered: [], filterLabels: {}, filter: 'All', view: 'table', search: '', setWorkingSet: vi.fn(), setSearch: vi.fn(), onViewChange: vi.fn(), refetch: vi.fn() };
    const t = ((key: string, fallback: string) => key === 'projects.title' ? 'Engagements' : fallback) as never;
    const closed = projectsToolbar({ model: model as never, prepareExport: async () => ({ rows: [], columns: [] }), t, canViewMoney: false, moreOpen: false, setMoreOpen: vi.fn() });
    const { rerender } = render(<>{closed.exportImport.content}</>);
    expect(modules).toEqual({ export: 0, import: 0 });
    const toolbar = projectsToolbar({ model: model as never, prepareExport: async () => ({ rows: [], columns: [] }), t, canViewMoney: false, moreOpen: true, setMoreOpen: vi.fn() });
    rerender(<>{toolbar.exportImport.content}</>);
    expect((await screen.findByTestId('export-entity')).textContent).toBe('Engagements');
    expect(modules).toEqual({ export: 1, import: 1 });
  });
});
