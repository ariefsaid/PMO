import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import type { CompanyListRow } from '@/src/lib/db/companies';
import type { CompanyTypeFilter } from '@/src/lib/listWorkingSet';
import { compareListBlockText, type ListBlockConfig } from '@/src/lib/listBlock/listBlockConfig';

export const COMPANY_TYPE_FILTERS: CompanyTypeFilter[] = ['All', 'Internal', 'Client', 'Vendor'];

export interface CompaniesListBlockInput {
  t: TFunction;
  typeLabels: Record<string, string>;
  value: CompanyTypeFilter;
  search: string;
  /** The server page on screen. */
  rows: CompanyListRow[];
  total: number;
  columns: Column<CompanyListRow>[];
  canImport: boolean;
  /** Read the WHOLE matching directory at click time — the page holds one page, export delivers all. */
  fetchAllRows: () => Promise<CompanyListRow[]>;
}

/**
 * The Companies / Suppliers directory's half of the list block (#3286). Type stays the segment, search
 * stays server-side over name and short name, and Export still delivers every matching company rather
 * than the visible page.
 */
export function companiesListBlockConfig(input: CompaniesListBlockInput): ListBlockConfig<CompanyListRow> {
  const { t, typeLabels, value, columns } = input;
  return {
    viewKey: 'companies',
    title: value === 'Vendor' ? t('shell.nav.vendors', 'Suppliers') : t('companies.title', 'Companies'),
    search: {
      placeholder: t('companies.search.placeholder', 'Search companies…'),
      ariaLabel: t('companies.search.ariaLabel', 'Search companies'),
      surface: 'companies-list',
      module: 'companies',
      // Server-side (listCompaniesPage): an org's directory is read one page at a time.
      server: true,
      keys: ['name', 'short_name'],
      matches: () => true,
    },
    filters: [
      {
        key: 'type',
        label: t('companies.filters.ariaLabel', 'Filter by type'),
        kind: 'segment',
        options: COMPANY_TYPE_FILTERS.map((filter) => ({
          value: filter,
          label: filter === 'All' ? t('companies.filters.all', 'All') : typeLabels[filter],
        })),
        value,
      },
    ],
    sorts: [
      { key: 'name', label: t('companies.columns.name', 'Company'), compare: (a, b) => compareListBlockText(a.name, b.name) },
      { key: 'type', label: t('companies.columns.type', 'Type'), compare: (a, b) => compareListBlockText(typeLabels[a.type], typeLabels[b.type]) },
    ],
    groups: [
      { value: 'none', label: t('companies.group.none', 'None') },
      { value: 'type', label: t('companies.columns.type', 'Type'), groupBy: (company) => typeLabels[company.type] ?? company.type },
    ],
    layouts: [{ value: 'table', label: t('companies.view.table', 'Table'), icon: 'table' }],
    columns,
    export: {
      entity: 'Companies',
      columns,
      rows: input.rows,
      // One server page is on screen; the file must hold the whole matching directory.
      fetchRows: input.fetchAllRows,
    },
    imports: input.canImport
      ? [{ entity: 'company', label: t('companies.import', 'Import') }]
      : [],
    exceptions: [],
  };
}
