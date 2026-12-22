/** Reporting contracts: management pack, snapshots, financial statements, FX. */
import type { Tables } from '@/src/lib/supabase/database.types';
import type { ManagementPackFacts, ManagementPackRange, ProjectProgressInput } from '@/src/lib/db/managementPack';
import type { FinanceHubFigures } from '@/src/lib/db/financeHub';
import type { ErpActualsSnapshotRow, ErpAgingSnapshotRow } from '@/src/lib/db/erpSnapshots';
import type { FinancialStatementCatalogue, FinancialStatementRead } from '@/src/lib/financialStatements';
import type { FinancialStatementCatalogueOptions, GetFinancialStatementInput } from '@/src/lib/db/financialStatements';

export type FxRateRow = Tables<'fx_rates'>;

export type FxRateInput = { rate_date: string; rate: number };

export type FxRateMatch = Pick<FxRateRow, 'rate' | 'rate_date'>;

/** `total` is the whole history (not the page), so the pager can state a position; null when the count could not be read. */
export type FxRatePage = { rows: FxRateRow[]; nextCursor: string | null; total: number | null };

export type FxCommitCounts = { new: number; changed: number; unchanged: number };

export interface FxRatesRepository {
  list(before?: string, pageSize?: number): Promise<FxRatePage>;
  existing(dates: string[]): Promise<Pick<FxRateRow, 'rate_date' | 'rate'>[]>;
  onDate(base: string, quote: string, onDate: string): Promise<FxRateMatch | null>;
  upsert(rows: FxRateInput[]): Promise<FxCommitCounts>;
  context(): Promise<{ currency: string; timezone: string }>;
}

/** #765 — the monthly management pack (ADR-0076). */
export interface ReportsRepository {
  /** Facts for the pack from ONE SECURITY INVOKER RPC; RLS scopes the org. */
  managementPack(range: ManagementPackRange): Promise<ManagementPackFacts>;
  /** Record a project's month-end percent complete (one entry per project per month). */
  recordProgress(input: ProjectProgressInput): Promise<void>;
  /** #1988 — the Finance hub's three figures from ONE narrow invoker RPC. */
  figures(): Promise<FinanceHubFigures>;
}

/** Authorized financial statement read envelopes; all scope enforcement remains server-side. */
export interface FinancialStatementsRepository {
  catalogue(options?: FinancialStatementCatalogueOptions): Promise<FinancialStatementCatalogue>;
  get(input: GetFinancialStatementInput, catalogue?: FinancialStatementCatalogue): Promise<FinancialStatementRead>;
  /** "Refresh now": the server derives org and role from the session. */
  refreshNow(): Promise<'accepted' | 'coalesced' | 'unavailable'>;
}

/** Read-only accounting snapshot surface (Slice 7, ADR-0048). RLS-scoped; no write path. */
export interface ErpSnapshotsRepository {
  actuals(): Promise<ErpActualsSnapshotRow[]>;
  apAging(): Promise<ErpAgingSnapshotRow[]>;
  arAging(): Promise<ErpAgingSnapshotRow[]>;
}
