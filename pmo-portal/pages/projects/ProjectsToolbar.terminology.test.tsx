import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { projectsToolbar } from './ProjectsToolbar';

const modules = vi.hoisted(() => ({ export: 0, import: 0, filter: 0 }));
vi.mock('./ProjectsExportButton', () => {
  modules.export++;
  return { ProjectsExportButton: ({ entity }: { entity: string }) => <span data-testid="export-entity">{entity}</span> };
});
vi.mock('./ProjectFilterBuilder', () => { modules.filter++; return { ProjectFilterBuilder: () => <span>Project filters ready</span> }; });
vi.mock('@/src/components/import', () => { modules.import++; return { ImportButton: () => null }; });

// A narrow screen, where the filter sits in a drawer. The wide screen has its own test below.
vi.hoisted(() => { window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as never; });

describe('project export wording', () => {
  it('loads transfer actions when opened and uses the translated organisation label', async () => {
    const model = { all: [], clientCompanies: [], projectManagers: [], budgetImportBatchId: 'batch', filtered: [], filterLabels: {}, filter: 'All', view: 'table', search: '', setWorkingSet: vi.fn(), setSearch: vi.fn(), onViewChange: vi.fn(), refetch: vi.fn() };
    const t = ((key: string, fallback: string) => key === 'projects.title' ? 'Engagements' : fallback) as never;
    const closed = projectsToolbar({ model: model as never, prepareExport: async () => ({ rows: [], columns: [] }), t, canViewMoney: false, moreOpen: false, setMoreOpen: vi.fn() });
    const { rerender } = render(<>{closed.exportImport.content}</>);
    expect(modules).toEqual({ export: 0, import: 0, filter: 0 });
    const toolbar = projectsToolbar({ model: model as never, prepareExport: async () => ({ rows: [], columns: [] }), t, canViewMoney: false, moreOpen: true, setMoreOpen: vi.fn() });
    rerender(<>{toolbar.exportImport.content}</>);
    expect((await screen.findByTestId('export-entity')).textContent).toBe('Engagements');
    expect(modules).toEqual({ export: 1, import: 1, filter: 0 });
  });
  it('does not load the filter builder on a narrow screen until its slot is rendered', async () => {
    const model = { workingSet: { client: 'client-1' }, all: [], filtered: [], filterLabels: {}, filter: 'All', view: 'table', search: '' };
    const toolbar = projectsToolbar({ model: model as never, prepareExport: async () => ({ rows: [], columns: [] }), t: ((_key: string, fallback: string) => fallback) as never, canViewMoney: false, moreOpen: false, setMoreOpen: vi.fn() });
    expect(toolbar.activeFilterCount).toBe(1);
    expect(modules.filter).toBe(0);
    render(<>{toolbar.filterBuilder}</>);
    expect(await screen.findByText('Project filters ready')).toBeInTheDocument();
    expect(modules.filter).toBe(1);
  });
  it('loads the filter builder with the page on a wide screen, where the toolbar shows it at once', async () => {
    vi.resetModules();
    let loads = 0;
    vi.doMock('./ProjectFilterBuilder', () => { loads++; return { ProjectFilterBuilder: () => null }; });
    window.matchMedia = ((query: string) => ({ matches: query === '(min-width: 1280px)', media: query, addEventListener: () => {}, removeEventListener: () => {} })) as never;
    await import('./ProjectsToolbar');
    await vi.waitFor(() => expect(loads).toBe(1));
  });
});
