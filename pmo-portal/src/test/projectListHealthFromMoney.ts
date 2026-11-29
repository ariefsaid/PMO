import type { ProjectListHealth } from '@/src/lib/db/projectMoney';

type MoneyReading = {
  actuals?: { currency?: string; total?: string | null; excludesRestrictedRows?: boolean } | null;
  activeBudgetCurrency?: string | null;
  hasActiveBudget?: boolean;
  budgetPosition?: { currency?: string | null; budgetCurrency?: string | null; usedPercent?: string | null; atRisk?: boolean | null } | null;
};

/**
 * The list-wide health read (project_list_health) that a page test would get for the same projects its mocked money
 * collection describes: one place derives it so the test's own figures drive the risk ordering and filters.
 */
export function healthFromMoney(money: Record<string, unknown>, delivery: Record<string, { deliveryPct?: number | null } | undefined> = {}): Record<string, ProjectListHealth> {
  const ids = [...new Set([...Object.keys(money), ...Object.keys(delivery)])];
  return Object.fromEntries(ids.map((id) => {
    const r = (money[id] ?? {}) as MoneyReading;
    const bp = r.budgetPosition ?? null;
    const used = bp?.usedPercent == null ? null : Number(bp.usedPercent);
    return [id, {
      currency: bp?.currency ?? r.actuals?.currency ?? null,
      budgetCurrency: bp?.budgetCurrency ?? r.activeBudgetCurrency ?? null,
      atRisk: bp?.atRisk === true,
      overBudget: used !== null && used > 100,
      hasBudget: r.hasActiveBudget === true,
      hasBudgetUsed: used !== null,
      hasActual: r.actuals?.total != null,
      hasDelivery: delivery[id]?.deliveryPct != null,
      restricted: r.actuals?.excludesRestrictedRows === true,
    }];
  }));
}
