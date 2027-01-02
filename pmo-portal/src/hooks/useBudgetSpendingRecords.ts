import { useMemo } from 'react';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { useProjectProcurements } from '@/src/hooks/useProcurements';
import { useProjectWorkOrderNames } from '@/src/hooks/useWorkOrders';
import { usePermission } from '@/src/auth/usePermission';
import { repositories } from '@/src/lib/repositories';
import { workOrderFinanceRepository } from '@/src/lib/repositories/workOrderFinance';
import { useProjectFinances } from '@/src/hooks/useProjectFinances';
import { earlierLabour } from '@/src/lib/workOrderPlanVsActual';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { labourSpending, spendingRecords, timeCostRecords } from '@/src/lib/budget/spendingRecords';

/**
 * The records behind one budget category's spending (#3588). Every read is the person's own: claims and purchases through
 * their row access, amounts through the project money read. The caller mounts this only while a category is open.
 */
export function useBudgetSpendingRecords(projectId: string, category: string, pmoBasis: boolean) {
  const may = usePermission();
  const canSeeClaims = may('view', 'expenseClaim');
  const canSeePurchases = may('view', 'procurement');
  // The Budget tab's own finances reading, from the cache: it says whether labour is part of Spent, and since when.
  const finances = useProjectFinances(projectId, { enabled: false });
  const org = useOrgCurrencyState();
  const counted = category === 'Labor' ? finances.data?.actuals?.labour : undefined;
  const wantsTime = category === 'Labor' && !counted && may('view', 'labourCost');
  const claimFilters = { projectId, kind: 'claim' as const, ...(pmoBasis ? { status: 'Paid' as const } : {}) };
  const claims = useOrgQuery(['expense-claims', claimFilters, 'budget-records'], () => repositories.expenseClaim.listAll(claimFilters), { enabled: canSeeClaims });
  const purchases = useProjectProcurements(canSeePurchases ? projectId : null);
  const needsCosts = pmoBasis || wantsTime || Boolean(counted);
  // Under the project-finances root, so a payment refreshes these amounts together with Spent.
  const costs = useOrgQuery(['project-finances', projectId, 'cost-lines'], () => workOrderFinanceRepository.projectCostLines(projectId), { enabled: needsCosts });
  const workOrders = useProjectWorkOrderNames(projectId, wantsTime || Boolean(counted));

  const reads = [
    ...(canSeeClaims ? [claims] : []), ...(canSeePurchases ? [purchases] : []),
    ...(needsCosts ? [costs] : []), ...(wantsTime || counted ? [workOrders] : []),
  ];
  const records = useMemo(() => spendingRecords({
    category, pmoBasis, claims: claims.data ?? [], purchases: purchases.data ?? [], costLines: costs.data ?? [],
  }), [category, pmoBasis, claims.data, purchases.data, costs.data]);
  const time = useMemo(() => (wantsTime ? timeCostRecords(costs.data ?? [], workOrders.data ?? []) : []), [wantsTime, costs.data, workOrders.data]);
  const labour = useMemo(() => (counted ? {
    from: counted.from, unknown: counted.unknown, unpricedHours: Number(counted.unpriced_hours),
    ...labourSpending(costs.data ?? [], workOrders.data ?? []),
    // The total is the finances' own figure, so it stays right for a reader whose cost lines are refused.
    ...(counted.amount === null ? {} : { amount: Number(counted.amount) }),
    // Rates are in the organisation's currency, also when no cost line of this project says so.
    ...(org.isResolved ? { currency: org.currency } : {}),
    earlier: earlierLabour(costs.data ?? []),
  } : null), [counted, costs.data, workOrders.data, org.isResolved, org.currency]);
  return {
    records,
    time,
    /** Labour in Spent, by work order; null while the organisation does not count it. */
    labour,
    isPending: reads.some((read) => read.isPending),
    isError: reads.some((read) => read.isError),
    refetch: () => { for (const read of reads) if (read.isError) void read.refetch(); },
  };
}
