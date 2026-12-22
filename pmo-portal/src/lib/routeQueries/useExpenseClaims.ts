import { repositories } from '../repositories';
import type { ExpenseClaimFilters } from '../db/expenseClaims';
export const expensePageQuery = (orgId: string | undefined, filters: ExpenseClaimFilters, page: number, pageSize?: number) => ({
  queryKey: (pageSize ? ['expense-claims', orgId, filters, 'pages', page, pageSize] : ['expense-claims', orgId, filters, 'pages', page]) as readonly unknown[],
  queryFn: () => pageSize ? repositories.expenseClaim.page(filters, page, pageSize) : repositories.expenseClaim.page(filters, page),
});
