/**
 * PERF-1130 oracle: the procurement list's figures as the browser computed them before the server did
 * (pages/Procurement.tsx `all` / `needsYouRows` / `filtered` / tab money / filter options, ProcurementKpiRow,
 * ProcurementBlock scope / order / stage band). It composes the screen's own helpers, so a differential test can
 * hold `procurement_list_rows` / `_page` / `_figures` (migration 2877) to them row for row.
 * Not imported by production code.
 */
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { PROCUREMENT_LIFECYCLE_ORDER } from '@/src/lib/db/procurementLifecycle';
import { pendingProcurementApprovals } from '@/src/lib/selectors/approvals';
import { supplierInvoiceDate } from '@/src/lib/finance/financePosition';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { needsYou, type NeedsYouResult } from '@/pages/procurement/blocks/needsYou';
import { withLinkedDocuments } from '../procurementMoney';
import { matchesSearch, matchesStage, totalsByCurrency, type CurrencyTotal } from '../listModel';
import { deriveProcurementRow, groupErpDocumentsByProcurement, type ProcurementErpDocument } from '../rowDerivations';
import { PROCUREMENT_STAGES, stageForStatus, type StageKey } from '../stage';

export interface OracleViewer {
  role: string | null;
  userId: string | null;
  mayOrder: boolean;
  mayReadAllCases: boolean;
  /** useMaySeePrices: the block reads accounting documents only when true. */
  maySeePrices: boolean;
}

export interface OracleFilters {
  tab?: 'all' | 'needs-you';
  statusMode?: 'exact' | 'group';
  status?: string;
  q?: string;
  project?: string;
  supplier?: string;
  raisedBy?: string;
  category?: string;
  stage?: StageKey | '';
}

export interface OracleSort { key: string; dir: 'asc' | 'desc' }

const OPEN = new Set(['Draft', 'Requested', 'Approved', 'Vendor Quoted', 'Quote Selected']);
const ORDERED = new Set(['Ordered', 'Received', 'Vendor Invoiced']);
const RANK = new Map<string, number>(PROCUREMENT_LIFECYCLE_ORDER.map((status, index) => [status, index]));

function matchesStatus(status: string, filters: OracleFilters): boolean {
  if (filters.statusMode === 'exact') return status === (filters.status ?? '');
  switch (filters.status || 'All') {
    case 'Needs approval': return status === 'Requested';
    case 'Open': return OPEN.has(status);
    case 'Ordered': return ORDERED.has(status);
    case 'Vendor Invoiced': return status === 'Vendor Invoiced';
    case 'Paid': return status === 'Paid';
    default: return true;
  }
}

function matchesCategory(row: ProcurementWithRefs, category: string | undefined): boolean {
  if (!category) return true;
  return category === 'none' ? !row.budget_category : row.budget_category === category;
}

/** The browser's figures for one viewer, one filter set and one table sort. `rows` are what the list read returned. */
export function browserProcurementList(
  rows: ProcurementWithRefs[],
  erpDocuments: ProcurementErpDocument[],
  viewer: OracleViewer,
  filters: OracleFilters = {},
  sort?: OracleSort,
  categoryLabel: (category: string | null) => string = (category) => category ?? 'Uncategorized',
) {
  const { role, userId } = viewer;
  // Procurement.tsx: page-level linked documents are read unless the viewer is an Engineer.
  const pageRows = withLinkedDocuments(rows, role === 'Engineer' ? undefined : erpDocuments) ?? [];
  const all = viewer.mayOrder || viewer.mayReadAllCases ? pageRows
    : role === 'Engineer' ? (userId ? pageRows.filter((row) => row.requested_by_id === userId) : [])
      : role === 'Project Manager' ? (userId ? pageRows.filter((row) => row.requested_by_id === userId || row.project?.project_manager_id === userId) : [])
        : pageRows;

  const needsYouRows = all.flatMap((row) => {
    const result = needsYou(row, { role, userId });
    return result ? [{ row, result }] : [];
  }).sort((a, b) => a.result.since.getTime() - b.result.since.getTime());
  const needsById = new Map<string, { row: ProcurementWithRefs; result: NeedsYouResult }>(needsYouRows.map((item) => [item.row.id, item]));

  const passes = (row: ProcurementWithRefs) => (filters.tab !== 'needs-you' || needsById.has(row.id))
    && matchesStatus(row.status, filters)
    && matchesSearch(row, filters.q ?? '')
    && (!filters.project || row.project_id === filters.project)
    && (!filters.supplier || row.vendor_id === filters.supplier)
    && (!filters.raisedBy || row.requested_by_id === filters.raisedBy)
    && matchesCategory(row, filters.category)
    && matchesStage(row, filters.stage || null);

  const since = (row: ProcurementWithRefs) => needsById.get(row.id)?.result.since.getTime() ?? 0;
  const baseOrder = (a: ProcurementWithRefs, b: ProcurementWithRefs) => (filters.tab === 'needs-you'
    ? since(a) - since(b)
    : new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const tabRows = filters.tab === 'needs-you' ? needsYouRows.map(({ row }) => row) : all;
  const filtered = tabRows.filter(passes).sort(baseOrder);

  const reasons = new Map(needsYouRows.map(({ row, result }) => [row.id, result.reason]));
  const unpaidRows = all.filter((row) => row.status === 'Vendor Invoiced');
  const orderedRows = all.filter((row) => row.status === 'Ordered' || row.status === 'Received');
  const oldestInvoiceDate = unpaidRows.map((row) => supplierInvoiceDate(row)).filter((value): value is string => Boolean(value)).sort()[0] ?? null;

  // ProcurementBlock (company mode): its own read, the Engineer own-scope, the page's row filter and order.
  const ownScoped = role === 'Engineer' && !viewer.mayOrder;
  const allIds = new Set(all.map((row) => row.id));
  const scopedRows = rows.filter((row) => !ownScoped || row.requested_by_id === userId);
  const blockErp = groupErpDocumentsByProcurement(viewer.maySeePrices ? erpDocuments : []);
  const derivation = new Map(scopedRows.map((row) => [row.id, deriveProcurementRow(row, blockErp.get(row.id) ?? [])]));
  const tableRows = scopedRows.filter((row) => allIds.has(row.id) && passes(row)).sort(baseOrder);
  let sortedTable = tableRows;
  if (sort) {
    const direction = sort.dir === 'asc' ? 1 : -1;
    const value = (row: ProcurementWithRefs): number | string => {
      const derived = derivation.get(row.id)!;
      switch (sort.key) {
        case 'title': return row.title;
        case 'category': return categoryLabel(row.budget_category);
        case 'value': return derived.money.mostReal?.amount ?? 0;
        case 'stage': return (RANK.get(row.status) ?? 99) * 1_000_000 + derived.age;
        case 'age': return derived.age;
        case 'owner': return row.requested_by?.full_name ?? '';
        case 'project': return row.project ? projectDisplayName(row.project) : '';
        default: return row.updated_at;
      }
    };
    const values = new Map(tableRows.map((row) => [row.id, value(row)]));
    sortedTable = [...tableRows].sort((a, b) => {
      const left = values.get(a.id);
      const right = values.get(b.id);
      const comparison = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right));
      return comparison * direction;
    });
  }
  const stages = PROCUREMENT_STAGES.map((stage) => {
    const stageRows = tableRows.filter((row) => stageForStatus(row.status) === stage);
    const totals = new Map<string, number>();
    if (viewer.maySeePrices) {
      for (const row of stageRows) {
        const amount = derivation.get(row.id)!.money.mostReal?.amount;
        if (amount === undefined) continue;
        const currency = row.currency || '—';
        totals.set(currency, (totals.get(currency) ?? 0) + amount);
      }
    }
    return {
      stage,
      count: stageRows.length,
      forYou: pendingProcurementApprovals(stageRows, userId, role === 'Admin').length,
      totals: [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, value]) => ({ currency, value })),
    };
  });

  const distinct = (entries: Array<{ value: string | null; label: string | null | undefined }>) => {
    const options = new Map<string, string>();
    for (const entry of entries) if (entry.value && entry.label) options.set(entry.value, entry.label);
    return [...options].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  };
  const money = (totals: CurrencyTotal[]) => (viewer.maySeePrices ? totals : null);

  return {
    all,
    needsYouRows,
    filtered,
    derivation,
    figures: {
      allCount: all.length,
      needsYouCount: needsYouRows.length,
      shown: filtered.length,
      needsYouMoney: money(totalsByCurrency(needsYouRows.map(({ row }) => row), role, 'needs-you', reasons)),
      unpaid: { count: unpaidRows.length, oldestInvoiceDate, totals: money(totalsByCurrency(unpaidRows, role, 'pay')) },
      ordered: { count: orderedRows.length, totals: money(totalsByCurrency(orderedRows, role, 'most-real')) },
      options: {
        projects: distinct(all.map((row) => ({ value: row.project_id, label: row.project ? projectDisplayName(row.project) : null }))),
        suppliers: distinct(all.map((row) => ({ value: row.vendor_id, label: row.vendor?.name }))),
        raisedBy: distinct(all.map((row) => ({ value: row.requested_by_id, label: row.requested_by?.full_name }))),
        categories: [...new Set(all.map((row) => row.budget_category).filter((value): value is NonNullable<typeof value> => Boolean(value)))].sort(),
        hasUncategorized: all.some((row) => !row.budget_category),
      },
      table: {
        total: tableRows.length,
        scopeCount: scopedRows.filter((row) => allIds.has(row.id)).length,
        firstCurrency: tableRows[0]?.currency ?? null,
        anyCategorized: tableRows.some((row) => Boolean(row.budget_category)),
        stages,
      },
    },
    tableIds: sortedTable.map((row) => row.id),
    pageIds: filtered.map((row) => row.id),
  };
}
