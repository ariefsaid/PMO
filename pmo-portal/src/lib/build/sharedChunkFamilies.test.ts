/**
 * Shared route chunks by consumer family (#3526). Home must not download the list, form or project-record shared code,
 * so no module Home imports may sit in `app-shared-table` or `app-shared`, and the core chunk may import nothing from them.
 */
import { describe, expect, it } from 'vitest';
import { closure, resolveSpec, staticImports } from './importGraph.testkit';
import { sharedChunkFor } from './vendorChunk';

const chunkOf = (file: string) => sharedChunkFor(file);

describe('shared chunk families', () => {
  const home = [...closure('pages/ExecutiveDashboard.tsx')];
  const startup = closure('startupApp.tsx');

  it('Home loads only the core shared chunk', () => {
    const used = new Set(home.filter((f) => !startup.has(f)).map(chunkOf).filter(Boolean));
    expect([...used].every((c) => c === 'app-shared-core')).toBe(true);
  });

  it('the core chunk imports nothing from another shared chunk, so Home never pulls one in', () => {
    const coreFiles = home.filter((f) => chunkOf(f) === 'app-shared-core');
    expect(coreFiles.length).toBeGreaterThan(5);
    for (const file of coreFiles) {
      for (const spec of staticImports(file)) {
        const target = resolveSpec(file, spec);
        const chunk = target ? chunkOf(target) : undefined;
        expect(chunk === undefined || chunk === 'app-shared-core', `${file} -> ${spec}`).toBe(true);
      }
    }
  });

  it('the company dashboard opens without the data grid, the fields barrel, the charts or recharts', () => {
    const files = [...closure('src/components/dashboard/hub/company/CompanyDashboard.tsx')].filter((f) => !startup.has(f));
    const tails = files.map((f) => f.slice(f.indexOf('/src/') + 1));
    expect(files.filter((f) => ['app-shared-table', 'app-shared'].includes(chunkOf(f) ?? ''))).toEqual([]);
    for (const part of ['blocks/fields/index.ts', 'components/reui/data-grid', 'blocks/DataTable', 'hub/company/OverviewCards.tsx', 'hub/company/FinanceBlocks.tsx', 'dashboard/charts.tsx']) {
      expect(tails.some((f) => f.includes(part)), part).toBe(false);
    }
  });

  it('the project record route does not load the list table chunk', () => {
    const detail = [...closure('pages/project-detail/ProjectDetail.tsx')].filter((f) => !startup.has(f));
    expect(detail.map(chunkOf)).not.toContain('app-shared-table');
  });
});

describe('opening a route does not load tools it only offers on request (#3526)', () => {
  it('the Procurement list loads no import descriptor or workbook reader until an import starts', () => {
    const files = [...closure('pages/Procurement.tsx')].map((f) => f.slice(f.indexOf('/src/') + 1));
    for (const part of ['src/lib/import/index.ts', 'src/lib/import/crewDescriptor.ts', 'src/lib/import/readWorkbookGrid.ts', 'src/lib/import/procurementDescriptor.ts']) {
      expect(files.some((f) => f.endsWith(part)), part).toBe(false);
    }
  });

  it.each(['pages/Companies.tsx', 'pages/Contacts.tsx'])('%s does not load the xlsx XML parser (saxes) until a file is read', (page) => {
    const loaders = [...closure(page)].filter((f) => staticImports(f).includes('saxes'));
    expect(loaders).toEqual([]);
  });

  it('the rail loads the overdue badge without the revenue write actions', () => {
    const files = [...closure('src/components/shell/Rail.tsx')];
    expect(files.some((f) => f.endsWith('/src/hooks/useRevenue.ts'))).toBe(false);
  });
});
