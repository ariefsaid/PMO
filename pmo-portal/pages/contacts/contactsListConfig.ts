import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import type { ContactRow } from '@/src/lib/db/contacts';
import { compareListBlockText, type ListBlockConfig } from '@/src/lib/listBlock/listBlockConfig';

export interface ContactsListBlockInput {
  t: TFunction;
  /** The company filter as the working set holds it ('' = every company). */
  companyId: string;
  companyOptions: readonly { value: string; label: string }[];
  search: string;
  rows: ContactRow[];
  columns: Column<ContactRow>[];
  exportColumns: Column<ContactRow>[];
  companyName: (companyId: string | null) => string;
  canImport: boolean;
  fetchAllRows: () => Promise<ContactRow[]>;
}

/**
 * The Contacts directory's half of the list block (#3286). The company picker keeps its place, search
 * stays server-side over name and email, and each row keeps the company name Export prints.
 */
export function contactsListBlockConfig(input: ContactsListBlockInput): ListBlockConfig<ContactRow> {
  const { t, columns, exportColumns } = input;
  const companyName = (contact: ContactRow) => input.companyName(contact.company_id);
  return {
    viewKey: 'contacts',
    title: t('contacts.title', 'Contacts'),
    search: {
      placeholder: t('contacts.search.placeholder', 'Search contacts…'),
      ariaLabel: t('contacts.search.ariaLabel', 'Search contacts'),
      surface: 'contacts-list',
      module: 'contacts',
      // Server-side (listContactsPage): name and email are matched inside the page read.
      server: true,
      keys: ['full_name', 'email'],
      matches: () => true,
    },
    filters: [
      {
        key: 'company',
        label: t('contacts.filters.companyLabel', 'Filter by company'),
        kind: 'reference',
        options: [{ value: 'All', label: t('contacts.filters.allCompanies', 'All companies') }, ...input.companyOptions],
        value: input.companyId || 'All',
        // The company narrowing happens inside the server page read.
        server: true,
      },
    ],
    sorts: [
      { key: 'name', label: t('contacts.columns.name', 'Name'), compare: (a, b) => compareListBlockText(a.full_name, b.full_name) },
      { key: 'company', label: t('contacts.columns.company', 'Company'), compare: (a, b) => compareListBlockText(companyName(a), companyName(b)) },
      { key: 'email', label: t('contacts.columns.email', 'Email'), compare: (a, b) => compareListBlockText(a.email, b.email) },
    ],
    groups: [
      { value: 'none', label: t('contacts.group.none', 'None') },
      { value: 'company', label: t('contacts.columns.company', 'Company'), groupBy: (contact) => companyName(contact) },
    ],
    layouts: [{ value: 'table', label: t('contacts.view.table', 'Table'), icon: 'table' }],
    columns,
    export: {
      entity: 'Contacts',
      // The phone column is a display convenience; the file keeps name, company and email (PGA02-004).
      columns: exportColumns,
      rows: input.rows,
      fetchRows: input.fetchAllRows,
    },
    imports: input.canImport
      ? [{ entity: 'contact', label: t('contacts.import', 'Import') }]
      : [],
    exceptions: [],
  };
}
