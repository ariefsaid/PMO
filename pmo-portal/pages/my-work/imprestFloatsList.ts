import type { TFunction } from 'i18next';
import type { ImprestFloatListRow } from '@/src/lib/db/imprest';
import type { ListBaseline, ListFilterOption, ListSortSpec } from './listBaseline';
import { textMatches } from './listBaseline';

export const IMPREST_FLOATS_LIST_ID = 'imprest-floats';

export function imprestSearchMatches(row: ImprestFloatListRow, query: string): boolean {
  return textMatches([row.project?.name, row.custodian?.full_name], query);
}

export function imprestFloatSorts(t: TFunction): ListSortSpec<ImprestFloatListRow>[] {
  return [
    { key: 'project', label: t('imprest:list.columns.project', 'Project'), kind: 'text', value: (r) => r.project?.name },
    { key: 'custodian', label: t('imprest:list.columns.custodian', 'Custodian'), kind: 'text', value: (r) => r.custodian?.full_name },
    { key: 'float_amount', label: t('imprest:position.float', 'Limit'), kind: 'number', value: (r) => Number(r.float_amount) },
    { key: 'created_at', label: t('imprest:list.columns.created', 'Created'), kind: 'date', value: (r) => r.created_at },
  ];
}

export function imprestFloatsBaseline(input: {
  t: TFunction;
  projects: readonly ListFilterOption[];
  custodians: readonly ListFilterOption[];
}): ListBaseline<ImprestFloatListRow> {
  const { t, projects, custodians } = input;
  return {
    listId: IMPREST_FLOATS_LIST_ID,
    title: t('imprest:list.title', 'Site cash'),
    search: { label: t('imprest:list.search', 'Search site cash'), fields: ['project', 'custodian'], where: 'server' },
    views: [{ key: 'active', label: t('imprest:list.views.active', 'Active site cash') }],
    filters: [
      { key: 'project', label: t('imprest:establish.project', 'Project'), control: 'select', where: 'server', options: projects },
      { key: 'custodian', label: t('imprest:list.columns.custodian', 'Custodian'), control: 'select', where: 'server', options: custodians },
    ],
    sorts: imprestFloatSorts(t),
    defaultSort: { key: 'created_at', dir: 'desc' },
    groups: [
      { key: 'project', label: t('imprest:list.columns.project', 'Project'), of: (r) => r.project?.name ?? t('common:unknown', 'Unknown project') },
      { key: 'custodian', label: t('imprest:list.columns.custodian', 'Custodian'), of: (r) => r.custodian?.full_name ?? t('common:unknown', 'Unknown custodian') },
    ],
    defaultGroup: 'project',
    layouts: [{ layout: 'table', label: t('projects.view.table', 'Table') }],
    newAction: { label: t('imprest:establish.submit', 'Set up site cash') },
    export: {
      entity: t('imprest:list.title', 'Site cash'),
      fields: ['project', 'custodian', 'last_count', 'float_amount', 'cash_book', 'advances_out', 'receipts_waiting', 'gap'],
    },
    import: { entity: null, reason: 'A float is established through its eligibility and approval RPC, not a spreadsheet.' },
    columns: {
      fields: ['project', 'custodian', 'last_count', 'float_amount', 'cash_book', 'advances_out', 'receipts_waiting', 'gap'],
      hideable: ['custodian', 'last_count', 'float_amount', 'cash_book', 'advances_out', 'receipts_waiting', 'gap'],
    },
    exceptions: [
      { control: 'layout', reason: 'The derived float position is one operational table; a second layout would need to preserve its live money figures and unknown states.' },
    ],
  };
}
