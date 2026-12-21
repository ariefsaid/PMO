import { toAppError } from '@/src/lib/appError';
import { supabase } from '@/src/lib/supabase/client';
import { throwIfAborted } from '@/src/lib/supabase/abortedFetch';
import type { Database } from '@/src/lib/supabase/database.types';
import type { ExactMoney } from '@/src/lib/projectFinances';

export interface ProjectListHealth { currency: string | null; budgetCurrency: string | null; atRisk: boolean; overBudget: boolean; hasBudget: boolean; hasBudgetUsed: boolean; hasActual: boolean; hasDelivery: boolean; restricted: boolean }

export async function getProjectListHealth(): Promise<Record<string, ProjectListHealth>> {
  const { data, error } = await supabase.rpc('project_list_health');
  if (error) throw toAppError(error);
  const rows = (data ?? {}) as Record<string, { currency: string | null; budget_currency: string | null; at_risk: boolean; over_budget: boolean; has_budget: boolean; has_budget_used: boolean; has_actual: boolean; has_delivery: boolean; restricted: boolean }>;
  return Object.fromEntries(Object.entries(rows).map(([id, row]) => [id, { currency: row.currency, budgetCurrency: row.budget_currency, atRisk: row.at_risk, overBudget: row.over_budget, hasBudget: row.has_budget, hasBudgetUsed: row.has_budget_used, hasActual: row.has_actual, hasDelivery: row.has_delivery, restricted: row.restricted }]));
}

export interface ProjectMoneyCategory {
  category: string;
  mapped: boolean;
  amount: string | null;
}

export interface ProjectMoneyActuals {
  currency: string;
  total: string | null;
  asOf: string | null;
  excludesRestrictedRows: boolean;
  complete?: boolean;
  /**
   * PMO basis only (0700, #1739): the project's open commitment — the unpaid remainder of its committed purchases,
   * the Budget tab's Committed figure. `null`/absent on an ERP-ledger read or a pre-0700 payload.
   */
  committedTotal?: string | null;
  /** Whether every committed purchase was readable in the project currency; false withholds the commitment. */
  committedComplete?: boolean;
  categories: ProjectMoneyCategory[];
}

export interface ProjectMoneyRead {
  ledgerBasis: 'erp' | 'pmo';
  actuals: ProjectMoneyActuals;
  activeBudgetAmount: string | null;
  activeBudgetCurrency: string | null;
  hasActiveBudget: boolean;
  /** Canonical S03 project budget position, joined by the repository for shared list consumers. */
  budgetPosition?: CanonicalBudgetReading;
}

/** Set-based project budget reading from project_budget_positions (0859). */
export interface CanonicalBudgetReading {
  projectId: string;
  ledgerBasis: 'erp' | 'pmo';
  currency: string | null;
  budgetCurrency: string | null;
  activeBudgetAmount: ExactMoney | null;
  spent: ExactMoney | null;
  openCommitment: ExactMoney | null;
  consumption: ExactMoney | null;
  complete: boolean;
  usedRatio: string | null;
  usedPercent: string | null;
  consumptionVariance: ExactMoney | null;
  riskEligible: boolean;
  atRisk: boolean | null;
}

/** Batched, canonical project Actual + Active-budget read for the visible collection. */
export async function getProjectsMoneyCollection(ids: string[], signal?: AbortSignal): Promise<Record<string, ProjectMoneyRead>> {
  if (ids.length === 0) return {};
  throwIfAborted(signal);
  const call = supabase.rpc('get_projects_money_collection', { p_project_ids: ids });
  const { data, error } = await (signal ? call.abortSignal(signal) : call);
  if (error) throw toAppError(error);

  const result: Record<string, ProjectMoneyRead> = {};
  for (const row of (data ?? []) as Array<{
    project_id: string | null;
    ledger_basis: 'erp' | 'pmo';
    actuals: {
      currency?: string | null;
      total?: string | null;
      as_of?: string | null;
      excludes_restricted_rows?: boolean | null;
      complete?: boolean | null;
      committed_total?: string | null;
      committed_complete?: boolean | null;
      categories?: Array<{ category: string; mapped: boolean; amount: string | null }> | null;
    } | null;
    active_budget_amount: string | null;
    active_budget_currency: string | null;
    has_active_budget: boolean;
  }>) {
    if (!row.project_id || !row.actuals) continue;
    result[row.project_id] = {
      ledgerBasis: row.ledger_basis,
      actuals: {
        currency: row.actuals.currency ?? 'USD',
        total: row.actuals.total ?? null,
        asOf: row.actuals.as_of ?? null,
        excludesRestrictedRows: row.actuals.excludes_restricted_rows ?? false,
        complete: row.actuals.complete ?? false,
        committedTotal: row.actuals.committed_total ?? null,
        committedComplete: row.actuals.committed_complete ?? false,
        categories: (row.actuals.categories ?? []).map((category) => ({
          category: category.category,
          mapped: category.mapped,
          amount: category.amount ?? null,
        })),
      },
      activeBudgetAmount: row.active_budget_amount ?? null,
      activeBudgetCurrency: row.active_budget_currency ?? null,
      hasActiveBudget: row.has_active_budget,
    };
  }
  return result;
}

/** Batched canonical consumption/risk facts; decimal fields stay strings and category coverage stays separate. */
export async function getProjectBudgetPositions(ids: string[], signal?: AbortSignal): Promise<Record<string, CanonicalBudgetReading>> {
  if (ids.length === 0) return {};
  throwIfAborted(signal);
  const call = supabase.rpc('project_budget_positions', { p_project_ids: ids });
  const { data, error } = await (signal ? call.abortSignal(signal) : call);
  if (error) throw toAppError(error);

  return parseBudgetPositions(data ?? []);
}

export function parseBudgetPositions(rows: Database['public']['Functions']['project_budget_positions']['Returns']): Record<string, CanonicalBudgetReading> {
  const result: Record<string, CanonicalBudgetReading> = {};
  for (const row of rows) {
    if (!row.project_id || (row.ledger_basis !== 'erp' && row.ledger_basis !== 'pmo')) continue;
    result[row.project_id] = {
      projectId: row.project_id,
      ledgerBasis: row.ledger_basis,
      currency: row.currency ?? null,
      budgetCurrency: row.budget_currency ?? null,
      activeBudgetAmount: row.active_budget_amount ?? null,
      spent: row.spent ?? null,
      openCommitment: row.open_commitment ?? null,
      consumption: row.consumption ?? null,
      complete: row.complete === true,
      usedRatio: row.used_ratio ?? null,
      usedPercent: row.used_percent ?? null,
      consumptionVariance: row.consumption_variance ?? null,
      riskEligible: row.risk_eligible === true,
      atRisk: row.at_risk === true ? true : row.at_risk === false ? false : null,
    };
  }
  return result;
}

/** The caller's own projects for money (actor_money_projects, 2751): managed, deputy of, or standing in for the manager. */
export async function getMoneyProjectIds(): Promise<string[]> {
  const { data, error } = await supabase.rpc('actor_money_projects');
  if (error) throw toAppError(error);
  return data ?? [];
}
