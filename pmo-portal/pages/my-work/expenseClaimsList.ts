import type { TFunction } from 'i18next';
import { Constants } from '@/src/lib/supabase/database.types';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import type { ExpenseClaimListRow, ExpenseKind } from '@/src/lib/db/expenseClaims';
import { expenseKindLabel, expenseStatusLabel } from '../expenses/expenseLabels';
import type { ListBaseline, ListFilterOption, ListSortSpec } from './listBaseline';
import { textMatches } from './listBaseline';

export const EXPENSE_CLAIMS_LIST_ID = 'expense-claims';

export function expenseClaimSearchMatches(row: ExpenseClaimListRow, query: string): boolean {
  return textMatches([row.claim_number, row.title], query);
}

export function expenseClaimSorts(t: TFunction): ListSortSpec<ExpenseClaimListRow>[] {
  return [
    { key: 'claim_number', label: t('expenses.columns.number', 'Number'), kind: 'text', value: (r) => r.claim_number },
    { key: 'title', label: t('expenses.columns.title', 'Title'), kind: 'text', value: (r) => r.title },
    { key: 'created_at', label: t('expenses.columns.date', 'Date'), kind: 'date', value: (r) => r.created_at },
    { key: 'amount', label: t('expenses.columns.amount', 'Amount'), kind: 'number', value: (r) => Number(r.amount) },
    { key: 'status', label: t('expenses.columns.status', 'Status'), kind: 'text', value: (r) => expenseStatusLabel(r.status, t) },
  ];
}

export function expenseClaimsBaseline(t: TFunction): ListBaseline<ExpenseClaimListRow> {
  const statuses: ListFilterOption[] = Constants.public.Enums.expense_claim_status.map((status) => ({
    value: status,
    label: expenseStatusLabel(status, t),
  }));
  const categories: ListFilterOption[] = Constants.public.Enums.budget_category.map((category) => ({
    value: category,
    label: budgetCategoryLabel(category, t),
  }));
  const kinds: ListFilterOption[] = (['claim', 'advance'] as ExpenseKind[]).map((kind) => ({
    value: kind,
    label: expenseKindLabel(kind, t),
  }));
  return {
    listId: EXPENSE_CLAIMS_LIST_ID,
    title: t('expenses.title', 'Expenses'),
    search: {
      label: t('expenses.search', 'Search expenses'),
      fields: ['claim number', 'title'],
      where: 'server',
    },
    views: [
      { key: 'all', label: t('expenses.views.all', 'All expenses') },
      { key: 'claims', label: t('expenses.views.claims', 'Claims'), includes: (r) => r.kind === 'claim' },
      { key: 'advances', label: t('expenses.views.advances', 'Advances'), includes: (r) => r.kind === 'advance' },
    ],
    filters: [
      { key: 'status', label: t('expenses.filters.status', 'Status'), control: 'select', where: 'server', options: statuses },
      { key: 'kind', label: t('expenses.filters.kind', 'Type'), control: 'select', where: 'server', options: kinds },
      { key: 'budgetCategory', label: t('expenses.filters.category', 'Budget category'), control: 'select', where: 'server', options: categories },
    ],
    sorts: expenseClaimSorts(t),
    defaultSort: { key: 'created_at', dir: 'desc' },
    groups: [
      { key: 'project', label: t('expenses.columns.project', 'Project'), of: (r) => r.project?.name ?? t('expenses.overhead', 'Overhead') },
      { key: 'status', label: t('expenses.columns.status', 'Status'), of: (r) => expenseStatusLabel(r.status, t) },
      { key: 'kind', label: t('expenses.columns.kind', 'Type'), of: (r) => expenseKindLabel(r.kind, t) },
    ],
    defaultGroup: null,
    layouts: [{ layout: 'table', label: t('projects.view.table', 'Table') }],
    newAction: { label: t('expenses.actions.newClaim', 'New claim') },
    export: {
      entity: t('expenses.title', 'Expenses'),
      fields: ['claim_number', 'kind', 'title', 'claimant', 'project', 'budget_category', 'amount', 'currency', 'status'],
    },
    import: { entity: null, reason: 'Claims and advances have transactional lines, evidence and approval routes; a flat import has no supported safe input contract.' },
    columns: {
      fields: ['claim_number', 'kind', 'title', 'claimant', 'project', 'budget_category', 'amount', 'status'],
      hideable: ['claim_number', 'kind', 'claimant', 'project', 'budget_category', 'amount', 'status'],
    },
    exceptions: [
      { control: 'layout', reason: 'The claims screen has one table layout; its transactional details open on the record page.' },
    ],
  };
}
