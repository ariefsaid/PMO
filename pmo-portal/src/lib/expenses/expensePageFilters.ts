import { Constants } from '@/src/lib/supabase/database.types';
import { parsePageParam } from '@/src/hooks/usePageParam';
import type { BudgetCategory, ExpenseClaimFilters, ExpenseClaimStatus, ExpenseKind } from '@/src/lib/db/expenseClaims';

export function expensePageFilters(values: { status: string; kind: string; category: string; search: string }): ExpenseClaimFilters {
  const status = (Constants.public.Enums.expense_claim_status as readonly string[]).includes(values.status) ? values.status as ExpenseClaimStatus : undefined;
  const kind = values.kind === 'claim' || values.kind === 'advance' ? values.kind as ExpenseKind : undefined;
  return { ...(status ? { status } : {}), ...(kind ? { kind } : {}), ...(values.category ? { budgetCategory: values.category as BudgetCategory } : {}), ...(values.search.trim() ? { search: values.search.trim() } : {}) };
}
export function expenseRouteFilters(params: URLSearchParams) {
  return { filters: expensePageFilters({ status: params.get('status') ?? '', kind: params.get('kind') ?? '', category: params.get('category') ?? '', search: params.get('q') ?? '' }), page: parsePageParam(params.get('page') ?? '') };
}
