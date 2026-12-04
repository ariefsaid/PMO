import type { ExpenseClaimListRow } from '@/src/lib/db/expenseClaims';
import { textMatches } from './listSearch';

export const EXPENSE_CLAIMS_LIST_ID = 'expense-claims';

export function expenseClaimSearchMatches(row: ExpenseClaimListRow, query: string): boolean {
  return textMatches([row.claim_number, row.title], query);
}
