/** Small home/approvals implementation; importing it performs no data read. */
import {
  listExpenseClaims,
  listExpenseClaimsPage,
  countExpenseClaims,
  listAllExpenseClaimRows,
  getExpenseClaim,
  listExpenseClaimLines,
  createExpenseClaim,
  updateExpenseClaim,
  addExpenseLine,
  updateExpenseLine,
  removeExpenseLine,
  transitionExpenseClaim,
  recordExpenseAdvanceReturn,
  getExpenseAdvanceOutstanding,
  getExpenseClaimRoutes,
  getExpenseAdvanceAging,
  getExpenseAdvanceAgingTotals,
  getOwnAdvanceFloatIds,
  listEveryExpenseClaim,
  searchOwnExpenseAdvances,
  searchClaimPurchases,
  listClaimPurchases,
} from '@/src/lib/db/expenseClaims';
import { wrap } from './repositoryErrors';
import type { supabase } from '@/src/lib/supabase/client';
import type { ExpenseClaimRepository } from './contracts/expenses';

export const sessionExpenseReads = { page: (client: typeof supabase, filters: Parameters<typeof listExpenseClaimsPage>[0], page: number, pageSize?: number) => wrap(() => listExpenseClaimsPage(filters, page, client, pageSize)) };

/** The claimant's own unsettled-advance reads that carry each advance's float (claim form). */
export const ownAdvanceReads = {
  floats: (claimantId: string, advanceIds: string[]) => wrap(() => getOwnAdvanceFloatIds(claimantId, advanceIds)),
  search: (opts: Parameters<typeof searchOwnExpenseAdvances>[0]) => wrap(() => searchOwnExpenseAdvances(opts)),
};

/** The purchases that a claim line can name, and the names of those that it does. */
export const claimPurchaseReads = {
  search: (projectId: string, term: string, offset: number) => wrap(() => searchClaimPurchases(projectId, term, offset)),
  named: (ids: string[]) => wrap(() => listClaimPurchases(ids)),
};

export const expenseClaimRepository: ExpenseClaimRepository = {
  list: (filters) => wrap(() => listExpenseClaims(filters)),
  page: (filters, page, pageSize) => wrap(() => pageSize ? listExpenseClaimsPage(filters, page, undefined, pageSize) : listExpenseClaimsPage(filters, page)),
  listAll: (filters) => wrap(() => listAllExpenseClaimRows(filters)),
  listEvery: (filters) => wrap(() => listEveryExpenseClaim(filters)),
  count: (filters) => wrap(() => countExpenseClaims(filters)),
  get: (id) => wrap(() => getExpenseClaim(id)),
  lines: (claimId) => wrap(() => listExpenseClaimLines(claimId)),
  create: (input) => wrap(() => createExpenseClaim(input)),
  update: (id, kind, patch) => wrap(() => updateExpenseClaim(id, kind, patch)),
  addLine: (claimId, input) => wrap(() => addExpenseLine(claimId, input)),
  updateLine: (id, input) => wrap(() => updateExpenseLine(id, input)),
  removeLine: (id) => wrap(() => removeExpenseLine(id)),
  transition: (id, to, opts) => wrap(() => transitionExpenseClaim(id, to, opts)),
  recordReturn: (id, amount, reference) => wrap(() => recordExpenseAdvanceReturn(id, amount, reference)),
  outstanding: (advanceId) => wrap(() => getExpenseAdvanceOutstanding(advanceId)),
  routes: (ids) => wrap(() => getExpenseClaimRoutes(ids)),
  aging: (opts) => wrap(() => getExpenseAdvanceAging(opts)),
  agingTotals: () => wrap(() => getExpenseAdvanceAgingTotals()),
};
