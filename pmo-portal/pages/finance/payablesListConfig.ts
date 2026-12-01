import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import type { FinancePosition } from '@/src/lib/finance/financePosition';
import { compareListBlockNumber, compareListBlockText, listBlockTextMatches, type ListBlockConfig } from '@/src/lib/listBlock/listBlockConfig';

type PayableRow = FinancePosition['payables'][number];

export interface PayablesListBlockInput {
  t: TFunction;
  rows: PayableRow[];
  /** The same rows after "Overdue only" (supplier invoices past 90 days). */
  overdueRows: PayableRow[];
  columns: Column<PayableRow>[];
  search: string;
  overdueActive: boolean;
  /** True while any read the table depends on is still in flight. */
  loading: boolean;
  /** Name the search and the sort read; the page resolves the project manager through its own projects map. */
  projectManagerName: (row: PayableRow) => string;
}

/**
 * The Payables list's half of the list block (#3286). Search reads supplier, procurement, project and the
 * project manager; the Overdue-only toggle keeps its outlined form; Export writes exactly the rows on screen.
 */
export function payablesListBlockConfig(input: PayablesListBlockInput): ListBlockConfig<PayableRow> {
  const { t } = input;
  const searchKeys = ['vendor.name', 'procurement.title', 'procurement.code', 'project.name', 'project.pm'];
  return {
    viewKey: 'payables',
    title: t('financeHub:hub.payablesTitle', 'Payables'),
    search: {
      placeholder: t('financeHub:hub.searchPayables', 'Search payables'),
      ariaLabel: t('financeHub:hub.searchPayables', 'Search payables'),
      surface: 'finance-payables',
      module: 'finance',
      // The payables position is read whole and searched in the browser.
      server: false,
      keys: searchKeys,
      matches: (row, query) =>
        listBlockTextMatches(row.procurement.vendor?.name, query)
        || listBlockTextMatches(row.procurement.title, query)
        || listBlockTextMatches(row.procurement.code, query)
        || listBlockTextMatches(row.procurement.project?.name, query)
        || listBlockTextMatches(row.procurement.project?.short_name, query)
        || listBlockTextMatches(input.projectManagerName(row), query),
    },
    filters: [
      {
        key: 'overdue',
        label: t('uxs05.overdueOnly', 'Overdue only'),
        kind: 'toggle',
        value: input.overdueActive ? 'true' : '',
      },
    ],
    sorts: [
      { key: 'supplier', label: t('financeHub:hub.supplier', 'Supplier'), compare: (a, b) => compareListBlockText(a.procurement.vendor?.name, b.procurement.vendor?.name) },
      { key: 'procurement', label: t('financeHub:hub.fix.payables.procurement', 'Procurement'), compare: (a, b) => compareListBlockText(a.procurement.title, b.procurement.title) },
      { key: 'project', label: t('financeHub:hub.project', 'Project'), compare: (a, b) => compareListBlockText(a.procurement.project?.name, b.procurement.project?.name) },
      { key: 'age', label: t('financeHub:hub.invoiceAge', 'Invoice age'), compare: (a, b) => compareListBlockNumber(a.ageDays, b.ageDays) },
      { key: 'amount', label: t('financeHub:hub.amount', 'Amount'), compare: (a, b) => compareListBlockNumber(a.amount, b.amount) },
    ],
    groups: [
      { value: 'none', label: t('financeHub:hub.groupNone', 'None') },
      { value: 'supplier', label: t('financeHub:hub.supplier', 'Supplier'), groupBy: (row) => row.procurement.vendor?.name ?? t('financeHub:hub.unknownSupplier', 'Supplier not recorded') },
      { value: 'age', label: t('financeHub:hub.invoiceAge', 'Invoice age'), groupBy: (row) => ageBandLabel(row.ageDays, t) },
    ],
    columns: input.columns,
    export: {
      entity: 'Payables',
      columns: input.columns,
      rows: input.rows,
      disabled: input.loading,
    },
    exceptions: [
      { control: 'import', reason: 'A payable is a supplier bill raised from its purchase (procurement), not a spreadsheet row: creating one here would skip the purchase it belongs to.' },
      { control: 'layout', reason: 'Payables is a table only: the ageing and the amount columns carry the decision.' },
    ],
    imports: [],
  };
}

/** The 0–30 / 31–90 / over-90 bands the page colours, as group headings. */
export function ageBandLabel(ageDays: number | null, t: TFunction): string {
  if (ageDays === null) return t('financeHub:hub.ageUnknown', 'Age unknown');
  if (ageDays <= 30) return t('financeHub:hub.ageBand30', 'Up to 30 days');
  if (ageDays <= 90) return t('financeHub:hub.ageBand90', '31 to 90 days');
  return t('financeHub:hub.ageBandOver90', 'Over 90 days');
}
