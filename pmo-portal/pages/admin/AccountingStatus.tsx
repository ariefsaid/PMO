import React from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { useAuth } from '@/src/auth/useAuth';
import { Constants } from '@/src/lib/supabase/database.types';
import { useExpensePostingReadiness } from '@/src/hooks/useExpensePostingReadiness';
import { listBudgetCategoryAccountMap, listBudgetPostingAccountCatalogue } from '@/src/lib/repositories/budgetProjection';
import type { CategoryAccountMapRow } from '@/src/lib/repositories/budgetProjection';

const BUDGET_CATEGORIES = Constants.public.Enums.budget_category;
const linkClass = 'touch-target inline-flex items-center font-medium text-primary-text underline underline-offset-2';

/**
 * Accounting setup's one finding line (screen rules "Words"): what is not ready, each clause linking to
 * where it is fixed. Omitted when nothing is off. Reads the cache entries the panels below already fill
 * (disabled observers start no request); the one chart failure and its Retry live here, not in each panel.
 */
export default function AccountingStatus() {
  const { t } = useTranslation();
  const orgId = useAuth().currentUser?.org_id;
  const readiness = useExpensePostingReadiness();
  const budgetMap = useQuery<CategoryAccountMapRow[]>({
    queryKey: ['budget-category-account-map'],
    queryFn: listBudgetCategoryAccountMap,
    enabled: false,
  });
  const chart = useQuery({
    queryKey: ['uxs11', 'account-catalogue', orgId],
    queryFn: listBudgetPostingAccountCatalogue,
    enabled: false,
  });

  const mapped = new Set((budgetMap.data ?? []).map((row) => row.category));
  const unmapped = budgetMap.data ? BUDGET_CATEGORIES.filter((category) => !mapped.has(category)).length : 0;
  const postingOff = readiness.state === 'inactive';
  if (unmapped === 0 && !postingOff && !chart.isError) return null;

  return (
    <p role="status" className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-control">
      {unmapped > 0 && (
        <Link to="/administration/accounting#budget-account-map" className={linkClass}>
          {t('administration:admin.accountingFinding.categories', { count: unmapped, defaultValue_one: '{{count}} category not mapped', defaultValue_other: '{{count}} categories not mapped' })}
        </Link>
      )}
      {postingOff && (
        <Link to="/administration/integrations#erp-setup-domains" className={linkClass}>
          {t('administration:admin.accountingFinding.expensePostingOff', 'Expense posting off')}
        </Link>
      )}
      {chart.isError && (
        <span className="inline-flex items-center gap-2">
          {t('uxs10.catalogueError', 'The account chart is unavailable.')}
          <Button type="button" variant="outline" size="sm" onClick={() => void chart.refetch()}>
            {t('admin.retry', 'Retry')}
          </Button>
        </span>
      )}
    </p>
  );
}
