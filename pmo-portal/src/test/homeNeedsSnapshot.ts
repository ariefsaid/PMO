import type { HomeNeedsSnapshot } from '@/src/lib/db/homeNeeds';

/** A settled server response; individual specs override the facts their behavior needs. */
export function homeNeedsSnapshot(sources: Record<string, unknown> = {}, failed: string[] = [], counts: Record<string, number> = {}): HomeNeedsSnapshot {
  const values: Record<string, unknown> = {
    approvals: [], organizationDay: '2026-10-27', dashboard: { projects_at_risk: 0 },
    salesInvoices: [], supplierTotals: [], workOrders: { totals: [], incompleteCount: 0 }, budgetReview: [],
    pmProjects: [], pmBudgetPositions: {}, projectTasks: [], ownTimesheets: [], myTasks: [], expenseClaims: { rows: [] },
    manpower: [], billingSteps: [], woSteps: [], closeout: [], materialAlerts: [], ...sources,
  };
  for (const key of failed) delete values[key];
  return { sources: values, failed, counts } as HomeNeedsSnapshot;
}
