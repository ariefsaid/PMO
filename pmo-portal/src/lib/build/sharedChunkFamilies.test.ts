/**
 * What Home and a record page must never import (#3526). The shared chunks are computed from this graph (startupGraph.ts, #3757),
 * so an import that brings the table library or the charts to Home also brings that whole chunk.
 */
import { describe, expect, it } from 'vitest';
import { closure, staticImports } from './importGraph.testkit';

const TABLE = /^@tanstack\/(react-)?table/;
const startup = closure('startupApp.tsx');
const own = (page: string) => [...closure(page)].filter((file) => !startup.has(file));
const importers = (files: string[], pack: RegExp) => files.filter((file) => staticImports(file).some((spec) => pack.test(spec)));

describe('shared chunk families', () => {
  it.each(['pages/ExecutiveDashboard.tsx', 'src/components/dashboard/hub/company/CompanyDashboard.tsx'])('%s opens without the table library or the charts', (page) => {
    const files = own(page);
    expect(files.length).toBeGreaterThan(5);
    expect(importers(files, TABLE)).toEqual([]);
    expect(importers(files, /^recharts/)).toEqual([]);
  });

  it('the company dashboard opens without the data grid, the fields barrel or its later cards', () => {
    const files = own('src/components/dashboard/hub/company/CompanyDashboard.tsx');
    for (const part of ['blocks/fields/index.ts', 'components/reui/data-grid', 'blocks/DataTable', 'hub/company/OverviewCards.tsx', 'hub/company/FinanceBlocks.tsx', 'dashboard/charts.tsx']) {
      expect(files.some((file) => file.includes(part)), part).toBe(false);
    }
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
