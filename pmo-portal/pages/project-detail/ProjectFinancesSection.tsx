import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Figure, TaxBasisLabel } from '@/src/components/blocks/figures';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { useProjectFinances } from '@/src/hooks/useProjectFinances';
import { useProjectsMoneyCollection } from '@/src/hooks/useProjectsMoneyCollection';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { attributedSplit, buildProjectMoneyPosition, deriveMargin, moneyUnits } from '@/src/lib/projectFinances';
import { useProjectCommittedSpend } from '@/src/hooks/useProcurements';
import { OtherCurrencyCommitments } from './OtherCurrencyCommitments';
import { isTaxTreatment } from '@/src/lib/taxTreatment';
import { ON_HAND_STATUSES } from '@/src/lib/db/projectTransitions';
import { formatExactMoney, formatDay } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import FxEquivalent from '@/src/components/fx/FxEquivalent';
import { LabourIncludedNote } from './LabourIncludedNote';
import { ProjectEquipmentPanel } from './ProjectEquipmentPanel';
import { FIGURE_LINE_CLASS } from '@/src/components/blocks/figures';

import { DataTable, type Column } from '@/src/components/templates/table';
export function ProjectFinancesSection({ project }: { project: ProjectWithRefs }) {
  const { t } = useTranslation('project');
  const may = usePermission();
  const { realRole } = useEffectiveRole();
  const canInspectAccounting = realRole === 'Finance' || realRole === 'Admin';
  const canManageAccounting = may('manage', 'orgAccounting');
  const query = useProjectFinances(project.id);
  const commitments = useProjectCommittedSpend(project.id, true);
  const collection = useProjectsMoneyCollection([project.id]);
  // C5: no padded .00, and a real fraction (0.11 outstanding) is never rounded away to 0. C6: a figure in the section's own currency is bare (the Money position heading and each
  // currency heading name it once); only a figure in another currency carries its code. C4: an unknown figure is
  // null, and the caller leaves it out rather than printing a placeholder.
  const money = (value: string | null, currency: string | null, sectionCurrency: string | null = project.currency): string | null => {
    if (value === null || !currency) return null;
    return formatExactMoney(value, currency, getNumberLocale(), {
      wholeUnits: true,
      omitCurrency: currency === sectionCurrency,
    });
  };
  const title = <h2 className="text-sm font-semibold">{t('projectFinances.title', 'Project finances')}</h2>;

  if (query.isPending) return (
    <section data-testid="project-finances" aria-label={t('projectFinances.title', 'Project finances')}>
      {title}
      <ListState variant="loading" shape="detail" rows={4} loadingLabel={t('projectFinances.loading', 'Loading project finances…')} loadingRole="status" />
    </section>
  );
  if (query.isError || !query.data) return (
    <section data-testid="project-finances" aria-label={t('projectFinances.title', 'Project finances')}>
      {title}
      <div role="alert">
        {t('projectFinances.error', 'Project finances could not be loaded.')}
        <Button variant="outline" onClick={() => void query.refetch()}>{t('projectFinances.retry', 'Retry')}</Button>
      </div>
    </section>
  );

  const data = query.data;
  const actuals = data.actuals;
  const collectionPosition = collection.data?.[project.id];
  const pmoActual = collectionPosition?.ledgerBasis === 'pmo' && collectionPosition.actuals.currency === project.currency
    ? collectionPosition.actuals : undefined;
  const pmoAmount = pmoActual?.total ?? undefined;
  const moneyPosition = buildProjectMoneyPosition({ ledgerBasis: commitments.ledgerBasis,
    pmoSpent: pmoAmount, pmoSpentPending: collection.isPending, pmoSpentError: collection.isError,
    pmoSpentComplete: pmoActual?.complete === true,
    projectCurrency: project.currency, actuals, contractValue: project.contract_value, activeBudget: undefined });
  const actualPosition = moneyPosition.actual;
  const mappedCategories = moneyPosition.coverage.mapped;
  const hasCoverage = moneyPosition.coverage.total > 0;
  const completeCoverage = moneyPosition.coverage.kind === 'complete';
  const needsCategorySetup = actualPosition.basis === 'erp' && actuals.categories.some((row) => !row.mapped);
  const knownCategories: typeof actuals.categories = [];
  if (actualPosition.basis === 'erp') {
    for (const row of actuals.categories) {
      const known = row.mapped && actuals.currency !== null &&
        formatExactMoney(row.amount, actuals.currency, getNumberLocale(), { wholeUnits: true }) !== null;
      if (known) knownCategories.push(row);
    }
  }
  const displayedSpending = actualPosition.amount ?? (actualPosition.basis === 'pmo' && !collection.isPending
    && !collection.isError && pmoAmount !== undefined && moneyUnits(pmoAmount) !== null ? pmoAmount : null);
  const spendingHasData = displayedSpending !== null
    || (actualPosition.basis === 'pmo' && (collection.isPending || collection.isError || !pmoActual))
    || knownCategories.length > 0
    || (actualPosition.basis === 'unavailable' && actuals.categories.length > 0);
  // #1271 AC-3: tagged vs rule-attributed cost, named only when some of the (complete, ERP-ledger) total is attributed.
  const split = actualPosition.basis === 'erp' && actualPosition.complete
    ? attributedSplit({ tagged: actuals.tagged_total, attributed: actuals.attributed_total })
    : null;
  const hasSettlement = data.invoices.some((bucket) => (moneyUnits(bucket.settled) ?? 0n) > 0n);
  const onHand = ON_HAND_STATUSES.includes(project.status as string);
  const cashReading = data.cash_received ?? { state: 'unavailable' as const, buckets: [], reason: 'not-reported' as const };
  // Project-currency cash is already Money position's "Cash received"; this drill-down adds only other currencies.
  const otherCurrencyCash = cashReading.state === 'known'
    ? cashReading.buckets.filter((bucket) => bucket.currency !== project.currency)
      .map(({ amount, currency }) => money(amount, currency)).filter((amount): amount is string => amount !== null)
    : [];
  const cashScope = t('uxs01.cashReceivedScope', "Receipt cash linked to this project's invoices");
  const settlementNote = t('projectFinances.settlementNote', 'Settled against invoices (cash, withholding and credits), not cash received.');
  const field = (label: string, value: string | null, basis?: React.ReactNode, labelTitle?: string) => value === null ? null : (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground" title={labelTitle}>{label}</dt>
      <dd className={FIGURE_LINE_CLASS}><Figure>{value}</Figure></dd>
      {basis && <dd>{basis}</dd>}
    </div>
  );
  const marginOut = {
    'different-currencies': t('projectDetail.money.marginOutCurrency', 'Gross margin is left out because spending and billed work use different currencies.'),
    'work-unavailable': t('projectDetail.money.marginOutWork', 'Gross margin is left out until billed-work revenue is complete.'),
    'actuals-unavailable': t('projectDetail.money.marginOutActuals', 'Gross margin is left out until spending is linked for every budget category.'),
    'restricted-rows': t('projectDetail.money.marginOutRestricted', 'Gross margin is hidden because some spending is restricted.'),
  };
  const recordedSpending = money(displayedSpending, actualPosition.currency);
  const categoryColumns: Column<(typeof actuals.categories)[number]>[] = [
    { key: 'category', header: t('projectFinances.category', 'Category'), kind: 'primary', rowHeader: true,
      cell: (row) => budgetCategoryLabel(row.category as Parameters<typeof budgetCategoryLabel>[0], t) },
    { key: 'amount', header: t('uxs01.recordedSpending', 'Recorded spending'), kind: 'money', align: 'num',
      cell: (row) => {
        const part = attributedSplit({ attributed: row.attributed_amount });
        return <span className="tabular-nums">
          {money(row.amount, actuals.currency, actuals.currency)}
          {part && <span className="block text-sm font-normal text-muted-foreground">
            {t('costAttribution:split.inline', 'incl. {{attributed}} attributed', { attributed: money(part.attributed, actuals.currency, actuals.currency) })}
          </span>}
        </span>;
      } },
  ];
  const hasInvoices = data.invoices.length > 0;

  return (
    <section
      className="min-w-0 space-y-4 border-y border-border py-4"
      data-testid="project-finances"
      aria-label={t('projectFinances.title', 'Project finances')}
    >
      {title}
      <dl className="grid min-w-0 gap-4 border-b border-border/70 pb-4 sm:grid-cols-3" data-testid="project-finance-position-details">
        <div className="min-w-0">
          <dt className="text-sm text-muted-foreground">{t('uxs01.contractRemainingAfterCost', 'Contract remaining after cost')}</dt>
          <dd className="break-words text-sm font-semibold tabular-nums">
            {money(moneyPosition.contractAfterCost, project.currency) ?? <span className="text-sm font-normal text-muted-foreground">{t('projectFinances.contractAfterCostPending', 'Shown once recorded spending is complete.')}</span>}
          </dd>
          <dd className="text-sm text-muted-foreground">{t('projectFinances.contractAfterCostSource', 'Contract value minus comparable recorded Actual.')}</dd>
        </div>
        {/* L6: Actual is the Recorded spending figure below (with its basis and freshness), so it is not repeated here. */}
        <div className="min-w-0">
          <dt className="text-sm text-muted-foreground">{t('projectDetail.money.contract', 'Contract')}</dt>
          <dd><FxEquivalent amount={project.contract_value} currency={project.currency} date={project.contract_date} compact /></dd>
          {isTaxTreatment(project.tax_treatment) && <dd><TaxBasisLabel treatment={project.tax_treatment} taxRate={project.tax_rate}
            taxBaseNumerator={project.tax_base_numerator} taxBaseDenominator={project.tax_base_denominator} showDetails testId="contract-detail-tax-basis" /></dd>}
        </div>
      </dl>
      {/* PD-C: with no invoices, one line replaces Cash received, Invoiced 0, Remaining = contract
          and the scope note. */}
      {!hasInvoices && <p className="text-sm text-muted-foreground" data-testid="project-no-invoices">
        {t('project:noLinkedInvoices', 'No invoices linked to this project yet')}
      </p>}
      {hasInvoices && onHand && <div className="min-w-0 space-y-2">
        <h3 className="text-sm font-semibold">{t('moneyDisplay.contractPosition', 'Contract invoice position')} · {project.currency}</h3>
        {/* #1471 FR-009/FR-010: past the contract value the section says by how much and lists the Contract invoices behind it
            (never a bare negative remaining); an incomparable contract shows an explained unavailable line, never a zero.
            Both sit outside the <dl>, which may hold only term/description groups. */}
        {data.contract_excess
          ? <div className="min-w-0" data-testid="contract-excess">
              <p role="status" className="text-sm font-semibold tabular-nums">
                {t('projectFinances.excessTitle', 'Invoiced above contract by {{amount}}', { amount: money(data.contract_excess.amount, project.currency) })}
              </p>
              {data.contract_invoiced !== null && <dl className="mt-1" data-testid="contract-excess-invoiced-field">
                <dt className="text-sm text-muted-foreground">{t('projectFinances.contractInvoiced', 'Invoiced against contract')}</dt>
                <dd className={FIGURE_LINE_CLASS} data-testid="contract-excess-invoiced"><Figure>{money(data.contract_invoiced, project.currency)}</Figure></dd>
              </dl>}
              {data.contract_excess.state === 'known'
                ? <ul className="mt-2 min-w-0 divide-y divide-border/70 text-sm" aria-label={t('projectFinances.excessInvoices', 'Contract invoices behind the excess')}>
                    {data.contract_excess.contributors.map((c) => (
                      <li key={c.invoice_id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-1.5">
                        <Link className="min-w-0 break-words font-medium text-primary-text underline underline-offset-2" to={`/sales-invoices/${c.invoice_id}`}>
                          {c.invoice_number ?? t('projectFinances.excessInvoiceNoNumber', 'Invoice')}
                        </Link>
                        <span className="tabular-nums">{money(c.contribution, project.currency)}</span>
                      </li>))}
                  </ul>
                : <p className="mt-1 text-sm text-muted-foreground">
                    {t('projectFinances.excessDetailUnavailable', 'The invoices behind this excess could not be verified.')}{' '}
                    <Button variant="outline" size="sm" onClick={() => void query.refetch()}>{t('projectFinances.retry', 'Retry')}</Button>
                  </p>}
            </div>
          : <>
              <dl className="grid min-w-0 gap-4 sm:grid-cols-3">
                {field(t('projectFinances.contractInvoiced', 'Invoiced against contract'), money(data.contract_invoiced, project.currency))}
                {data.remaining_to_invoice !== null && field(t('projectFinances.remaining', 'Remaining to invoice'), money(data.remaining_to_invoice, project.currency))}
              </dl>
              {data.remaining_to_invoice === null && <p className="text-sm text-muted-foreground" data-testid="contract-comparison-unavailable">
                {t('projectFinances.contractComparisonUnavailable', 'Contract comparison unavailable: the contract value is not recorded, or a contract invoice cannot be compared (currency or tax basis).')}
              </p>}
            </>}
        {isTaxTreatment(project.tax_treatment) && <TaxBasisLabel treatment={project.tax_treatment} showDetails={false} testId="project-finances-contract-basis" />}
      </div>}
      {hasInvoices && otherCurrencyCash.length > 0 && <dl className="grid min-w-0 gap-4 sm:grid-cols-3">
        {field(t('uxs01.cashReceived', 'Cash received'), otherCurrencyCash.join(' · '), <span className="text-sm text-muted-foreground">{cashScope}</span>)}
      </dl>}
      {data.invoices.map((bucket) => {
        const margin = deriveMargin(bucket, actuals, { basis: actualPosition.basis,
          readSucceeded: !query.isError, complete: actualPosition.complete });
        const balancesKnown = bucket.missing_outstanding === 0;
        const own = (value: string | null) => money(value, bucket.currency, bucket.currency);
        return (
          <div key={bucket.currency} className="min-w-0 space-y-2" data-testid={`project-finances-${bucket.currency}`}>
            <div>
              <h3 className="text-sm font-semibold">{bucket.currency}</h3>
              <p className="text-sm text-muted-foreground">{t('financeCopy.invoiceCount', '{{count}} invoices', { count: bucket.invoice_count })}</p>
            </div>
            <dl className="grid min-w-0 gap-4 sm:grid-cols-3">
              {field(t('projectFinances.invoiced', 'Invoiced'), own(bucket.invoiced))}
              {balancesKnown && field(t('projectFinances.settled', 'Settled'), own(bucket.settled), undefined, hasSettlement ? settlementNote : undefined)}
              {balancesKnown && field(t('projectFinances.outstanding', 'Outstanding'), own(bucket.outstanding))}
              {field(t('project:billedWork', 'Billed-work revenue'), own(bucket.work_revenue),
                undefined, t('project:billedWorkQualifier', 'Net of tax; advances excluded'))}
              {field(t('projectFinances.margin', 'Margin'), margin.reason ? marginOut[margin.reason] : own(margin.amount))}
            </dl>
            {/* C4: an unknown figure stays labelled with its reason and never becomes a placeholder amount. */}
            {!balancesKnown && <p className="text-sm text-muted-foreground">{t('project:invoiceBalanceUnavailable', 'Invoice balance is not available yet')}</p>}
            <div className="text-sm text-muted-foreground">
              {bucket.tax_basis === 'mixed'
                ? t('projectFinances.mixedTaxBases', 'Mixed tax bases')
                : <TaxBasisLabel treatment={bucket.tax_basis} showDetails={false} />}
            </div>
          </div>
        );
      })}
      {spendingHasData && <div className="min-w-0 space-y-2">
        <h3 className="text-sm font-semibold">
          {t('uxs01.recordedSpending', 'Recorded spending')}{actualPosition.currency ? ` · ${actualPosition.currency}` : ''}
        </h3>
        {/* PD-C: Recorded spending is the ONE home for coverage — shown only when partial — and
            its freshness is one inline "Updated" beside the amount. */}
        {(recordedSpending !== null || (actualPosition.basis === 'erp' && actualPosition.asOf)) && <p className={`flex flex-wrap items-baseline gap-x-2 font-semibold ${FIGURE_LINE_CLASS}`}>
          {money(displayedSpending, actualPosition.currency, actualPosition.currency)}
          {actualPosition.basis === 'erp' && actualPosition.asOf && <span className="whitespace-normal text-sm font-normal text-muted-foreground">
            {t('uxs01.updated', 'Updated {{date}}', { date: formatDay(actualPosition.asOf) })}
          </span>}
        </p>}
        {recordedSpending === null && completeCoverage && actualPosition.basis !== 'pmo'
          && <p className="text-sm text-muted-foreground">{t('uxs01.coverageUnavailable', 'Spending coverage unavailable')}</p>}
        {actualPosition.basis === 'pmo'
          ? <p className="text-sm text-muted-foreground">
            {collection.isPending
              ? t('uxs01.actualLoading', 'Loading Actual…')
              : collection.isError || !pmoActual
                ? t('uxs01.coverageUnavailable', 'Spending coverage unavailable')
                : pmoActual.complete !== true
                  ? t('projectFinances.pmoPartial', 'Partial position; other currencies or unavailable amounts are excluded.')
                  : t('project:pmoSpentCoverage', 'Paid purchases before tax, paid expense claims and internal equipment charges')}
          </p>
          : !completeCoverage && <p className="text-sm text-muted-foreground">
            {hasCoverage
              ? completeCoverage
                ? t('uxs01.completeCoverage', 'Complete category coverage')
                : t('uxs01.partialCoverage', 'Partial coverage · {{mapped}} of {{total}} categories recorded', { mapped: mappedCategories, total: actuals.categories.length })
              : t('uxs01.coverageUnavailable', 'Spending coverage unavailable')}
          </p>}
        <LabourIncludedNote labour={actuals.labour} currency={project.currency} />
        <OtherCurrencyCommitments positions={commitments.otherCurrencies} />
        {split && (
          <p className="text-sm text-muted-foreground" data-testid="spending-attributed-note">
            {split.tagged
              ? t('costAttribution:split.note', 'Includes {{attributed}} attributed by cost rules · {{tagged}} tagged in the ERP', {
                attributed: money(split.attributed, actualPosition.currency, actualPosition.currency), tagged: money(split.tagged, actualPosition.currency, actualPosition.currency) })
              : t('costAttribution:split.noteAttributedOnly', 'Includes {{attributed}} attributed by cost rules', {
                attributed: money(split.attributed, actualPosition.currency, actualPosition.currency) })}
          </p>
        )}
        {actualPosition.basis === 'erp' && !actualPosition.asOf &&
          <p className="text-sm text-muted-foreground">{t('project:noSpendingReading', "Spending hasn't been updated yet.")}</p>}
        {actualPosition.basis === 'erp' && actuals.excludes_restricted_rows && <p role="status">{t('projectFinances.restricted', 'Some spending is hidden by your access.')}</p>}
        {actualPosition.basis === 'erp' && knownCategories.length > 0 && <details className="min-w-0">
          <summary className="cursor-pointer text-sm font-medium">{t('uxs01.showCategoryDetails', 'Show category details')}</summary>
          {/* F10: the shared DataTable rather than a hand-rolled table. */}
          <div className="mt-2">
            <DataTable
              embedded
              rows={knownCategories}
              columns={categoryColumns}
              rowKey={(row) => row.category}
              accessibleName={t('uxs01.categoryDetails', 'Recorded spending by category')}
              tableId="project-finances-recorded-spending"
            />
          </div>
        </details>}
      </div>}
      {/* #1519 S6: equipment usage per asset, and for approval rank the allocated amount (FR-EQU-071). Renders nothing without usage. */}
      <ProjectEquipmentPanel projectId={project.id} currency={project.currency} equipmentChargeTotal={actuals.equipment_charge_total} />
      {needsCategorySetup && canInspectAccounting && (
        <p className="text-sm text-muted-foreground" data-testid="spending-setup-prompt">
          {canManageAccounting
            ? <>{t('project:spendingSetupPrompt', 'Recorded spending will appear after account setup is complete.')}{' '}
              <Link className="font-medium text-primary-text underline-offset-4 hover:underline" to="/administration/accounting#budget-account-map">
                {t('project:spendingSetupLink', 'Open spending setup')}
              </Link></>
            : t('project:spendingAdminHandoff', 'Ask an administrator to complete spending setup.')}
        </p>
      )}
      {hasInvoices && <p className="text-sm text-muted-foreground" data-testid="project-invoicing-scope">
        {t('project:invoiceScope', 'Only invoices linked to this project are included.')}
      </p>}
    </section>
  );
}
