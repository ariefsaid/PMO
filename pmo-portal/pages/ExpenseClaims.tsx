import { expensePageFilters } from '@/src/lib/expenses/expensePageFilters';
import { RecordHeaderIcon } from '@/src/components/templates/RecordHeader';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import React, { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
import { useDebouncedUrlFilters } from '@/src/hooks/useDebouncedUrlFilters';
import { ListPage } from '@/src/components/templates/ListPage';
import { Card } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportAllButton, withCurrencyColumn } from '@/src/components/export';
import { usePermission } from '@/src/auth/usePermission';
import { useExpenseClaimPages, useExpenseClaimMutations } from '@/src/hooks/useExpenseClaims';
import { EXPENSE_PAGE_SIZE, listAllExpenseClaimRows } from '@/src/lib/db/expenseClaims';
import { Constants } from '@/src/lib/supabase/database.types';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { formatCurrency } from '@/src/lib/format';
import {
  type ExpenseClaimFilters,
  type ExpenseClaimListRow, type ExpenseKind,
} from '@/src/lib/db/expenseClaims';
import { ExpenseClaimFormWithChoices } from './expenses/ExpenseClaimFormWithChoices';
import { AdvanceAgingCard } from './expenses/AdvanceAgingCard';
import { expenseKindLabel, expenseStatusLabel } from './expenses/expenseLabels';
import { EXPENSE_CLAIMS_LIST_ID } from './my-work/expenseClaimsList';
import { ListFilterChips } from './lists/ListFilterChips';

import { DataTable, useColumnVisibility, type Column } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
/**
 * Expenses — claims and cash advances (#775, FR-EXP-060..062). Reads are RLS-scoped: an Engineer sees their own,
 * approval rank sees the org's. Filters are server-side; the list pages 200 at a time and reads "Showing x of y" (#843).
 */
const ExpenseClaims: React.FC = () => {
  const { t } = useTranslation(['common', 'expenseClaims']);
  const navigate = useNavigate();
  const may = usePermission();
  const { toast } = useToast();
  // #1461: the dashboard 'Expense claims returned' figure counts Rejected claims and drills with
  // `?status=Rejected`, so the list opens exactly that set. R2: status/kind/category are all
  // URL-owned (the same hook as Contacts/Incidents), so Back/refresh and a shared link restore
  // them; defaults stay out of the URL (empty = all).
  const VALID_STATUSES = Constants.public.Enums.expense_claim_status;
  const { values, setFilters, clear: clearFilters, search: searchInput, setSearch } = useDebouncedUrlFilters(['status', 'kind', 'category', 'page', 'q'], { page: '' });
  const search = values.q ?? '';
  const status = (VALID_STATUSES as readonly string[]).includes(values.status) ? values.status : '';
  const kind = values.kind === 'claim' || values.kind === 'advance' ? values.kind : '';
  const category = values.category;
  const hasActiveFilters = Boolean(status || kind || category || search.trim());
  // A changed filter is a different result set: it starts again at page 1 (#843).
  const setKind = (next: string) => setFilters({ kind: next, page: '' });
  const page = parsePageParam(values.page);
  const [pageSize, setPageSize] = usePageSize(EXPENSE_PAGE_SIZE);
  const setPage = useCallback((next: number, options?: { replace?: boolean }) => setFilters({ page: next > 1 ? String(next) : '' }, options), [setFilters]);
  const filters = useMemo<ExpenseClaimFilters>(
    () => expensePageFilters({ status, kind, category, search }),
    [status, kind, category, search],
  );
  const { data, total, isPending, isError, refetch } = useExpenseClaimPages(filters, page, ...(pageSize === EXPENSE_PAGE_SIZE ? [] : [pageSize] as const));
  useClampPage(page, total, pageSize, setPage);
  const listFailed = isError || !data;
  const { create } = useExpenseClaimMutations();
  const [formKind, setFormKind] = useState<ExpenseKind | null>(null);
  const canCreate = may('create', 'expenseClaim');
  const rows = data?.rows;

  // Memoised (#2102): the table's row memo keys on this array's identity, so a toast, a menu or
  // any unrelated re-render must not rebuild it. Only a language change can.
  const columns = useMemo<Column<ExpenseClaimListRow>[]>(() => [
    { key: 'title', header: t('expenses.columns.title', 'Title'), kind: 'primary', minSize: 170,
      lead: () => <RecordHeaderIcon variant="quiet"><Icon name="expenses" /></RecordHeaderIcon>,
      cell: (r) => <span className="block min-w-0 break-words"><span className="block font-semibold" title={r.title}>{r.title}</span><span className="block text-xs font-normal text-muted-foreground">{r.claim_number && <span className="2xl:hidden">{r.claim_number}</span>}{r.claim_number && <span className="xl:hidden 2xl:hidden"> · </span>}<span className="xl:hidden">{expenseKindLabel(r.kind, t)}</span></span></span>, exportValue: (r) => r.title, sortValue: (r) => r.title },
    { key: 'claim_number', header: t('expenses.columns.number', 'Number'), colClassName: 'hidden 2xl:table-cell', minSize: 100, maxSize: 112,
      cell: (r) => <span className="whitespace-nowrap">{r.claim_number ?? '—'}</span>,
      exportValue: (r) => r.claim_number ?? '', sortValue: (r) => r.claim_number },
    { key: 'kind', header: t('expenses.columns.kind', 'Type'), colClassName: 'hidden xl:table-cell', minSize: 84, cell: (r) => expenseKindLabel(r.kind, t), exportValue: (r) => r.kind, sortValue: (r) => r.kind },
    { key: 'claimant', header: t('expenses.columns.claimant', 'Claimant'), minSize: 96,
      cell: (r) => r.claimant?.full_name ?? '—', exportValue: (r) => r.claimant?.full_name ?? '', sortValue: (r) => r.claimant?.full_name },
    { key: 'project', header: t('expenses.columns.project', 'Project'), minSize: 120, maxSize: 160,
      cell: (r) => r.project ? <span title={r.project.name}>{projectDisplayName(r.project)}</span> : t('expenses.overhead', 'Overhead'), exportValue: (r) => r.project?.name ?? '', sortValue: (r) => r.project?.name ?? t('expenses.overhead', 'Overhead') },
    { key: 'budget_category', header: t('expenses.columns.category', 'Budget category'), minSize: 100, maxSize: 130,
      cell: (r) => (r.budget_category ? budgetCategoryLabel(r.budget_category, t) : '—'), exportValue: (r) => r.budget_category ?? '', sortValue: (r) => r.budget_category },
    { key: 'amount', header: t('expenses.columns.amount', 'Amount'), align: 'num', minSize: 90,
      cell: (r) => <span className="tabular-nums">{formatCurrency(Number(r.amount), r.currency, { precision: 'minor' })}</span>,
      exportValue: (r) => Number(r.amount), sortValue: (r) => Number(r.amount) },
    { key: 'status', header: t('expenses.columns.status', 'Status'), minSize: 120,
      cell: (r) => <StatusPill record="expense" state={r.status} />,
      exportValue: (r) => r.status, sortValue: (r) => r.status },
  ], [t]);
  const columnVisibility = useColumnVisibility(EXPENSE_CLAIMS_LIST_ID, columns);
  const [groupBy, setGroupBy] = useState<'none' | 'status' | 'project' | 'kind'>('none');
  const expenseView = kind === 'claim' ? 'claims' : kind === 'advance' ? 'advances' : 'all';
  const groupOptions = [
    { value: 'none', label: t('ui:listPage.noGrouping', 'No grouping') },
    { value: 'status', label: t('expenses.columns.status', 'Status') },
    { value: 'project', label: t('expenses.columns.project', 'Project') },
    { value: 'kind', label: t('expenses.columns.kind', 'Type') },
  ];
  const exportColumns = useMemo(() => withCurrencyColumn(columns, 'amount', (row) => row.currency), [columns]);
  const exportMenu = <ExportAllButton
    fetchRows={() => listAllExpenseClaimRows(filters)}
    columns={exportColumns}
    hasRows={(total ?? rows?.length ?? 0) > 0}
    entity={t('expenses.title', 'Expenses')}
  />;

  return (
    <ListPage
      title={t('expenses.title', 'Expenses')}
      count={total ?? rows?.length}
      primaryAction={
        canCreate && (
          <Link to="/expenses/new" className={buttonClasses('primary')}>
            <Icon name="plus" />
            {t('expenses.actions.newClaim', 'New claim')}
          </Link>
        )
      }
      headerSecondaryActions={canCreate && <Button variant="outline" onClick={() => setFormKind('advance')}><Icon name="plus" />{t('expenseClaims:actions.requestAdvance', 'Request advance')}</Button>}
      summary={<AdvanceAgingCard />}
      searchConfig={{
        value: searchInput,
        onChange: setSearch,
        placeholder: t('expenseClaims:list.search.placeholder', 'Search expenses…'),
        ariaLabel: t('expenseClaims:list.search.label', 'Search expenses'),
        searchSurface: 'expense-claims-list',
        module: 'expenses',
        resultCount: total,
      }}
      viewsConfig={{
        options: [
          { value: 'all', label: t('expenseClaims:list.views.all', 'All expenses') },
          { value: 'claims', label: t('expenseClaims:list.views.claims', 'Claims') },
          { value: 'advances', label: t('expenseClaims:list.views.advances', 'Advances') },
        ],
        value: expenseView,
        onChange: (next) => setKind(next === 'claims' ? 'claim' : next === 'advances' ? 'advance' : ''),
        ariaLabel: t('expenseClaims:list.views.label', 'Expense views'),
        semantics: 'tabs',
      }}
      filterBuilder={<ListFilterChips
        defs={[
          { key: 'status', label: t('expenses.filters.status', 'Status'), kind: 'select', options: VALID_STATUSES.map((value) => ({ value, label: expenseStatusLabel(value, t) })) },
          { key: 'category', label: t('expenses.filters.category', 'Budget category'), kind: 'select', options: Constants.public.Enums.budget_category.map((value) => ({ value, label: budgetCategoryLabel(value, t) })) },
        ]}
        values={{ status, category }}
        onChange={(next) => setFilters({ status: next.status ?? '', category: next.category ?? '', page: '' })}
      />}
      groupConfig={{
        label: t('ui:listPage.groupBy', 'Group by'),
        value: groupBy,
        onChange: (value) => setGroupBy(value as typeof groupBy),
        options: groupOptions.map((option) => ({ ...option, label: `${t('ui:listPage.groupBy', 'Group by')}: ${option.label}` })),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={!isPending && !listFailed ? { shown: rows?.length ?? 0, total: total ?? rows?.length ?? 0 } : undefined}
      exportImport={{ label: t('ui:table.export', 'Export'), content: exportMenu }}
    >
      {isPending && <ListState variant="loading" shape="table" columns={6} rows={6} />}
      {!isPending && listFailed && (
        <ListState
          variant="error"
          title={t('expenses.states.errorTitle', 'Expenses could not be loaded.')}
          sub={t('expenses.states.errorSub', 'The request failed. Check your connection and try again.')}
          onRetry={() => void refetch()}
        />
      )}
      {!isPending && !listFailed && data && (
        <>
          {(rows ?? []).length === 0 ? (
            <Card clip>
              {/* Ruling 1: the header carries the view's one filled action at every width, so the
                  empty-state copy of New claim is the quiet outline of the shared list state. */}
              <ListState
                variant="empty"
                actionVariant="outline"
                title={hasActiveFilters
                  ? t('expenseClaims:list.filteredEmptyTitle', 'No expenses match these filters.')
                  : t('expenses.table.emptyTitle', 'No expenses here yet')}
                sub={hasActiveFilters ? (
                  <Button variant="ghost" size="sm" className="text-primary-text underline underline-offset-2" onClick={clearFilters}>
                    {t('expenseClaims:actions.clearFilters', 'Clear all filters')}
                  </Button>
                ) : undefined}
                action={canCreate ? {
                  label: t('expenses.actions.newClaim', 'New claim'),
                  onClick: () => navigate('/expenses/new'),
                } : undefined}
              />
            </Card>
          ) : (
            <DataTable<ExpenseClaimListRow>
              rows={rows ?? []}
              columns={columns}
              rowKey={(r) => r.id}
              onActivate={(r) => navigate(`/expenses/${r.id}`)}
              rowHref={(r) => `/expenses/${r.id}`}
              rowLabel={(r) => t('expenses.table.rowLabel', 'Open {{title}}', { title: r.title })}
              tableId="expenseclaims-table"
              hiddenColumns={columnVisibility.hiddenColumns}
              groupBy={groupBy === 'none' ? undefined : (row) => groupBy === 'status'
                ? row.status
                : groupBy === 'project'
                  ? row.project?.name ?? t('expenses.overhead', 'Overhead')
                  : expenseKindLabel(row.kind, t)}
              groupHeaderSpan
              defaultSort={{ key: 'created_at', dir: 'desc' }}
              mobileCardTitle={(r) => (
                <span className="flex min-w-0 items-start justify-between gap-3">
                  <span className="min-w-0 break-words font-semibold">{r.title}</span>
                  <span className="shrink-0 tabular-nums">{formatCurrency(Number(r.amount), r.currency, { precision: 'minor' })}</span>
                </span>
              )}
              mobileCardDetails={(r) => (
                // Status sits in the line it qualifies (no row of its own); who and which number go last, quieter.
                <div className="min-w-0 space-y-1 text-control text-muted-foreground">
                  <p className="min-w-0 break-words">
                    <StatusPill record="expense" state={r.status} className="mr-2 align-middle" />
                    {[
                      r.project ? projectDisplayName(r.project) : t('expenses.overhead', 'Overhead'),
                      r.budget_category ? budgetCategoryLabel(r.budget_category, t) : null,
                      r.kind === 'advance' ? expenseKindLabel(r.kind, t) : null,
                    ].filter(Boolean).join(' · ')}
                  </p>
                  {(r.claim_number || r.claimant?.full_name) && <p className="min-w-0 break-words">{[r.claim_number, r.claimant?.full_name].filter(Boolean).join(' · ')}</p>}
                </div>
              )}
              total={total}
              pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }}
            />
          )}
        </>
      )}
      {formKind && (
        <ExpenseClaimFormWithChoices
          kind={formKind}
          onClose={() => setFormKind(null)}
          onSubmit={async (input) => {
            const claimId = (await create.mutateAsync(input)).id;
            toast(t('expenses.toast.created', 'Created'), input.title, 'success');
            setFormKind(null);
            navigate(`/expenses/${claimId}`);
          }}
        />
      )}
    </ListPage>
  );
};

export default ExpenseClaims;
