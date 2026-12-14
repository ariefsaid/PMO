import { repositories } from '../repositories';
import type { ExpenseClaimFilters } from '../db/expenseClaims';
export const expensePageQuery = (orgId: string | undefined, filters: ExpenseClaimFilters, page: number) => ({
  queryKey: ['expense-claims', orgId, filters, 'pages', page] as const,
  queryFn: () => repositories.expenseClaim.page(filters, page),
});
