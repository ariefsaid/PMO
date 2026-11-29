import { supabase } from '@/src/lib/supabase/client';
import type { Json } from '@/src/lib/supabase/database.types';
import { AppError } from '@/src/lib/appError';
import type { CurrencyTotal } from '@/src/lib/procurement/listModel';
import type { ProcurementErpDocument } from '@/src/lib/procurement/rowDerivations';
import type { StageKey, ProcurementStage } from '@/src/lib/procurement/stage';
import { attachApprovalRoutes } from './approvalRoutes';
import type { ProcurementWithRefs } from './procurements';

/**
 * PERF-1130: the company procurement list is computed on the server (migration 2877). The browser reads one page of
 * rows (`procurement_list_page`) and the figures (`procurement_list_figures`) instead of every purchase. Security
 * invoker: RLS and the price-masked views decide rows and amounts exactly as the list's own reads did. org_id is never sent.
 */
export interface ProcurementListFilters {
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

export interface ProcurementListSort { key: string; dir: 'asc' | 'desc' }

/** A drawn row: the list read's row shape plus its linked accounting documents (what the browser derives each cell from). */
export type ProcurementPageRow = ProcurementWithRefs & { linkedDocuments: ProcurementErpDocument[] };

export interface ProcurementListPage { total: number; rows: ProcurementPageRow[] }

export interface ProcurementStageFigure {
  stage: ProcurementStage;
  count: number;
  forYou: number;
  totals: Array<{ currency: string; value: number }>;
}

export interface ProcurementListFigures {
  allCount: number;
  needsYouCount: number;
  /** Rows matching the page's filters (the Board, Grouped and Export set). */
  shown: number;
  /** Null when the caller may not see prices. */
  needsYouMoney: CurrencyTotal[] | null;
  unpaid: { count: number; oldestInvoiceDate: string | null; totals: CurrencyTotal[] | null };
  ordered: { count: number; totals: CurrencyTotal[] | null };
  options: {
    projects: Array<{ value: string; name: string; short_name: string | null }>;
    suppliers: Array<{ value: string; label: string }>;
    raisedBy: Array<{ value: string; label: string }>;
    categories: string[];
    hasUncategorized: boolean;
  };
  /** The table's set (ProcurementBlock): its count, stage band and the first row's currency. */
  table: { total: number; /** Every row the table may show, before filters. */ scopeCount: number; firstCurrency: string | null; anyCategorized: boolean; stages: ProcurementStageFigure[] };
}

type RawRow = ProcurementWithRefs & { erp_documents?: ProcurementErpDocument[] | null };

/** One page of matching rows (`limit` null = every matching row: Export, select-all, Board and Grouped read this way). */
export async function getProcurementListPage(
  filters: ProcurementListFilters & { scope?: 'page'; id?: string; categoryLabels?: Record<string, string> },
  sort?: ProcurementListSort,
  offset = 0,
  limit: number | null = 50,
): Promise<ProcurementListPage> {
  const { data, error } = await supabase.rpc('procurement_list_page', {
    p_filters: filters as unknown as Json,
    p_sort: sort?.key,
    p_dir: sort?.dir ?? 'asc',
    p_offset: offset,
    // PostgREST passes an omitted argument as its default (50); null reads every matching row.
    p_limit: limit as number,
  });
  if (error) throw new AppError(error.message, error.code);
  const page = data as unknown as { total: number; rows: RawRow[] };
  const rows = page.rows.map(({ erp_documents: linkedDocuments, ...row }) => ({ ...row, linkedDocuments: linkedDocuments ?? [] }) as ProcurementPageRow);
  return { total: Number(page.total), rows: await attachApprovalRoutes(rows) };
}

export async function getProcurementListFigures(filters: ProcurementListFilters): Promise<ProcurementListFigures> {
  const { data, error } = await supabase.rpc('procurement_list_figures', { p_filters: filters as unknown as Json });
  if (error) throw new AppError(error.message, error.code);
  return data as unknown as ProcurementListFigures;
}
