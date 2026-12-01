import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import type { JournalListRow } from '@/src/lib/db/journals';
import { compareListBlockNumber, compareListBlockText, listBlockTextMatches, type ListBlockConfig } from '@/src/lib/listBlock/listBlockConfig';
import { journalKindLabel } from './journalWords';

export interface JournalsListBlockInput {
  t: TFunction;
  rows: JournalListRow[];
  columns: Column<JournalListRow>[];
  from: string;
  to: string;
  search: string;
}

/**
 * The Journals list's half of the list block (#3286). Its two filters are the date range (from/to, which
 * the month default fills) and the search over memo, ledger reference and kind; Export writes the rows on
 * screen with the same columns the table prints.
 */
export function journalsListBlockConfig(input: JournalsListBlockInput): ListBlockConfig<JournalListRow> {
  const { t } = input;
  return {
    viewKey: 'journals',
    title: t('journals:list.title', 'Journals'),
    search: {
      placeholder: t('journals:list.searchPlaceholder', 'Search journals…'),
      ariaLabel: t('journals:list.searchAria', 'Search journals'),
      surface: 'journals-list',
      module: 'journals',
      // The month's journals are read whole and searched in the browser.
      server: false,
      keys: ['memo', 'ledger_name', 'kind'],
      matches: (journal, query) =>
        listBlockTextMatches(journal.memo, query)
        || listBlockTextMatches(journal.ledger_name, query)
        || listBlockTextMatches(journal.kind ? journalKindLabel(t, journal.kind) : null, query),
    },
    filters: [
      {
        key: 'period',
        label: t('journals:list.period', 'Period'),
        kind: 'dateRange',
        // The month window the read is made for; a date range IS the read, so the page owns it.
        value: `${input.from}..${input.to}`,
        server: true,
      },
    ],
    sorts: [
      { key: 'memo', label: t('journals:list.memo', 'Memo'), compare: (a, b) => compareListBlockText(a.memo ?? a.ledger_name, b.memo ?? b.ledger_name) },
      { key: 'date', label: t('journals:list.date', 'Date'), compare: (a, b) => compareListBlockText(a.date, b.date) },
      { key: 'kind', label: t('journals:form.kind', 'Kind'), compare: (a, b) => compareListBlockText(a.kind ? journalKindLabel(t, a.kind) : a.origin === 'outside-pmo' ? t('journals:list.outside', 'Outside PMO') : null, b.kind ? journalKindLabel(t, b.kind) : b.origin === 'outside-pmo' ? t('journals:list.outside', 'Outside PMO') : null) },
      { key: 'ledger', label: t('journals:detail.ledgerRef', 'Ledger reference'), compare: (a, b) => compareListBlockText(a.ledger_name, b.ledger_name) },
      { key: 'total', label: t('journals:list.total', 'Total'), compare: (a, b) => compareListBlockNumber(Number(a.total), Number(b.total)) },
      { key: 'status', label: t('journals:list.status', 'Status'), compare: (a, b) => compareListBlockText(a.status, b.status) },
    ],
    groups: [
      { value: 'none', label: t('journals:list.groupNone', 'None') },
      { value: 'kind', label: t('journals:form.kind', 'Kind'), groupBy: (journal) => (journal.kind ? journalKindLabel(t, journal.kind) : journal.origin === 'outside-pmo' ? t('journals:list.outside', 'Outside PMO') : t('journals:list.other', 'Other')) },
      { value: 'status', label: t('journals:list.status', 'Status'), groupBy: (journal) => journal.status },
    ],
    columns: input.columns,
    export: {
      entity: 'Journals',
      columns: input.columns,
      rows: input.rows,
    },
    exceptions: [
      { control: 'import', reason: 'A journal is drafted and then approved by a second Finance member (SoD); an imported entry would bypass both the maker and the approver.' },
      { control: 'layout', reason: 'Journals is a table only: debits and credits have to line up to be read.' },
    ],
    imports: [],
  };
}
