import { ProjectStatementCatalogueContext, type ProjectStatementCatalogueValue } from './ProjectStatementCatalogueContext';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { useContext, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FinancialStatementsSection, type FinancialStatementsSectionState } from '@/src/components/financial-statements/FinancialStatementsSection';
import { ProjectStatementTotals } from '@/src/components/financial-statements/ProjectStatementTotals';
import { StatementPeriodPicker, type StatementPeriodKind } from '@/src/components/financial-statements/StatementPeriodPicker';
import { OdooStatementsSection } from '@/src/components/financial-statements/OdooStatementsSection';
import { FormGrid } from '@/src/components/blocks/form';
import { useOdooLedgerMode } from '@/src/hooks/useOdooLedger';
import { LedgerModeNotice } from '@/src/components/odoo-ledger/LedgerModeNotice';
import { useFinancialStatement, useFinancialStatementCatalogue } from '@/src/hooks/useFinancialStatements';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import type { GetFinancialStatementInput } from '@/src/lib/db/financialStatements';
import type { FinancialStatementPair, FinancialStatementRead } from '@/src/lib/financialStatements';
import { formatDayRange } from '@/src/lib/format';

interface ProjectProfitLossSectionProps {
  projectId: string;
}

function latestSuppliedPair(
  periods: readonly FinancialStatementPair[],
  kind: StatementPeriodKind,
  today: string,
): FinancialStatementPair | null {
  const choices = periods.filter((pair) => pair.kind === kind).slice().sort((left, right) => left.currentStart.localeCompare(right.currentStart));
  if (choices.length === 0) return null;
  const begun = choices.filter((pair) => pair.currentStart <= today);
  return begun[begun.length - 1] ?? choices[choices.length - 1] ?? null;
}

function isTotalsRead(value: FinancialStatementRead | undefined): value is FinancialStatementRead & {
  state: 'complete';
  generation: NonNullable<FinancialStatementRead['generation']>;
  result: Extract<NonNullable<FinancialStatementRead['result']>, { viewKind: 'project_totals' }>;
} {
  return value?.state === 'complete' && value.generation !== null && value.generation !== undefined &&
    value.result?.viewKind === 'project_totals';
}

// PD-B: one context line — currency and the period shown. The prior range is already the
// "Previous" column and the capture window is provenance nobody acts on.
function totalsContext(read: FinancialStatementRead, currentLabel: string): string {
  if (!isTotalsRead(read)) return '';
  return [
    read.generation.currency,
    `${currentLabel}: ${formatDayRange(read.result.period.currentStart, read.result.period.currentEnd)}`,
  ].join(' · ');
}

const ErpnextProjectProfitLoss: React.FC<ProjectProfitLossSectionProps & { catalogueQuery: ProjectStatementCatalogueValue['catalogue'] }> = ({ projectId, catalogueQuery }) => {
  const { t } = useTranslation('project');
  const today = useOrgToday();
  const catalogue = catalogueQuery.data;
  const [periodKind, setPeriodKind] = useState<StatementPeriodKind>('month');
  const [periodStart, setPeriodStart] = useState<string | null>(null);
  const choices = useMemo(
    () => (catalogue?.state === 'complete' ? catalogue.periods : []).filter((pair) => pair.kind === periodKind),
    [catalogue, periodKind],
  );
  const initialPair = useMemo(() => latestSuppliedPair(catalogue?.periods ?? [], periodKind, today), [catalogue, periodKind, today]);
  const selectedPair = periodStart === null
    ? initialPair
    : choices.find((pair) => pair.currentStart === periodStart) ?? null;
  const projectScope = catalogue?.scopes.find((scope) =>
    scope.scopeKind === 'project' && scope.projectId === projectId &&
    scope.statements.includes('profit_and_loss') && scope.viewKinds.includes('project_totals'));
  const selection: GetFinancialStatementInput | null = catalogue?.state === 'complete' && projectScope && selectedPair
    ? {
        periodKind,
        periodStart: selectedPair.currentStart,
        statement: 'profit_and_loss',
        projectId,
        viewKind: 'project_totals',
      }
    : null;
  const readQuery = useFinancialStatement(selection, Boolean(catalogueQuery.eligible && selection), undefined, catalogue);
  const totalsRead = readQuery.data;
  const validRead = selection !== null && isTotalsRead(totalsRead);
  const unexpectedResult = selection !== null && totalsRead?.state === 'complete' && totalsRead.result !== null &&
    totalsRead.result.viewKind !== 'project_totals';

  let sectionState: FinancialStatementsSectionState;
  let onRetry = () => undefined;
  if (catalogueQuery.isPending && !catalogue) {
    sectionState = { kind: 'loading' };
  } else if (catalogueQuery.isError && !catalogue) {
    sectionState = { kind: 'error' };
    onRetry = () => { void catalogueQuery.refetch(); };
  } else if (!catalogue || catalogue.state === 'unavailable' || selection === null) {
    sectionState = { kind: 'unavailable' };
  } else if (unexpectedResult) {
    sectionState = { kind: 'error' };
    onRetry = () => { if (readQuery.eligible) void readQuery.refetch(); };
  } else if (validRead) {
    onRetry = () => { if (readQuery.eligible && selection) void readQuery.refetch(); };
    sectionState = {
      kind: 'complete',
      asOf: totalsRead.generation.asOf,
      hasActivity: totalsRead.result.hasActivity,
      delayed: totalsRead.generation.delayed,
      background: readQuery.isFetching ? 'pending' : readQuery.isError ? 'failed' : 'idle',
    };
  } else if (totalsRead?.state === 'unavailable') {
    sectionState = { kind: 'unavailable' };
  } else if (readQuery.isError) {
    sectionState = { kind: 'error' };
    onRetry = () => { if (readQuery.eligible) void readQuery.refetch(); };
  } else if (readQuery.isPending || readQuery.isFetching) {
    sectionState = { kind: 'loading' };
  } else {
    sectionState = { kind: 'unavailable' };
  }

  const currentLabel = t('financialStatements.current', 'Current period');
  const priorLabel = t('financialStatements.prior', 'Previous period');
  const currentColumnLabel = t('financialStatements.currentColumn', 'Current');
  const priorColumnLabel = t('financialStatements.priorColumn', 'Previous');
  const sectionLabels = {
    unavailable: t('financialStatements.unavailable', 'No statements yet'),
    unavailableDescription: t('financialStatements.unavailableDescription', 'Statements come from the accounting system.'),
    noActivity: t('financialStatements.noActivity', 'No activity in this period'),
    noActivityDescription: t('financialStatements.noActivityDescription', 'There was no activity in the selected period.'),
    error: t('financialStatements.error', 'Financial statements could not be loaded.'),
    errorDescription: t('financialStatements.errorDescription', 'The request failed. Check your connection and try again.'),
    retry: t('financialStatements.retry', 'Retry'),
    updated: t('financialStatements.updated', 'Updated'),
    delayed: t('financialStatements.delayed', 'Update delayed'),
    refreshing: t('financialStatements.refreshing', 'Refreshing statements…'),
  };

  // PD-B: statements that don't exist (or a default period with no activity) render nothing — and
  // nothing while we don't yet know. Only a failed read keeps its error + Retry. Once the viewer
  // picks a period themselves, the section stays so they can pick another.
  const viewerChosePeriod = periodStart !== null || periodKind !== 'month';
  if (sectionState.kind === 'unavailable') return null;
  if (sectionState.kind === 'complete' && !sectionState.hasActivity && !viewerChosePeriod) return null;
  if (sectionState.kind === 'loading' && !catalogue) return null;

  return (
    <div className="mt-6 min-w-0 border-t border-border/70 pt-4">
      {catalogue?.state === 'complete' && (
        <FormGrid className="mb-4 min-w-0">
          <StatementPeriodPicker
            kind={periodKind}
            periodStart={selectedPair?.currentStart ?? null}
            periods={choices.map((pair) => ({ kind: pair.kind, periodStart: pair.currentStart, label: `${formatDayRange(pair.currentStart, pair.currentEnd)} · ${priorLabel}: ${formatDayRange(pair.priorStart, pair.priorEnd)}` }))}
            labels={{
              kind: t('financialStatements.periodKind', 'Period type'),
              period: t('financialStatements.period', 'Period'),
              month: t('financialStatements.month', 'Month'),
              quarter: t('financialStatements.quarter', 'Quarter'),
              fiscalYear: t('financialStatements.fiscalYear', 'Fiscal year'),
              choosePeriod: t('financialStatements.choosePeriod', 'Choose a period'),
              noPeriods: t('financialStatements.noPeriods', 'No periods available'),
            }}
            onKindChange={(nextKind) => {
              setPeriodKind(nextKind);
              setPeriodStart(latestSuppliedPair(catalogue.periods, nextKind, today)?.currentStart ?? null);
            }}
            onPeriodChange={setPeriodStart}
            disabled={!catalogueQuery.eligible}
          />
        </FormGrid>
      )}
      <FinancialStatementsSection
        title={t('financialStatements.projectProfitAndLoss', 'Project profit and loss')}
        context={validRead && totalsRead ? totalsContext(totalsRead, currentLabel) : ''}
        state={sectionState}
        labels={sectionLabels}
        onRetry={onRetry}
      >
        {validRead && totalsRead && totalsRead.result.viewKind === 'project_totals' && (
          <ProjectStatementTotals
            current={{ ...totalsRead.result.payload.current, currency: totalsRead.generation.currency }}
            prior={{ ...totalsRead.result.payload.prior, currency: totalsRead.generation.currency }}
            periods={{
              current: { fromDate: totalsRead.result.period.currentStart, toDate: totalsRead.result.period.currentEnd },
              prior: { fromDate: totalsRead.result.period.priorStart, toDate: totalsRead.result.period.priorEnd },
            }}
            labels={{
              current: currentColumnLabel,
              prior: priorColumnLabel,
              income: t('financialStatements.income', 'Income'),
              expense: t('financialStatements.expense', 'Expense'),
              net: t('financialStatements.net', 'Net'),
              amounts: t('financialStatements.amounts', 'Amounts'),
            }}
          />
        )}
      </FinancialStatementsSection>
    </div>
  );
};

/** #1507 S7: an Odoo organisation reads project profit and loss from the Odoo ledger; the saved-report section is the ERPNext path and is left as it was. */
const ProjectProfitLossWithReads: React.FC<ProjectStatementCatalogueValue> = ({ projectId, mode, catalogue }) => {
  const { odoo, error, retry } = mode;
  const { t } = useTranslation();
  if (!odoo) {
    return <>{error && <LedgerModeNotice className="mt-6" onRetry={retry} />}<ErpnextProjectProfitLoss projectId={projectId} catalogueQuery={catalogue} /></>;
  }
  return (
    <div className="mt-6 min-w-0 border-t border-border/70 pt-4">
      <h2 className="sr-only">{t('financialStatements.projectProfitAndLoss', 'Project profit and loss')}</h2>
      <OdooStatementsSection projectId={projectId} />
    </div>
  );
};

const StandaloneProjectProfitLoss: React.FC<ProjectProfitLossSectionProps> = ({ projectId }) => {
  const mode = useOdooLedgerMode();
  const catalogue = useFinancialStatementCatalogue({ kind: 'project', projectId }, !mode.odoo);
  return <ProjectProfitLossWithReads projectId={projectId} mode={mode} catalogue={catalogue} />;
};

const ProjectProfitLossSection: React.FC<ProjectProfitLossSectionProps> = ({ projectId }) => {
  const shared = useContext(ProjectStatementCatalogueContext);
  const afterFirstData = useAfterFirstData();
  if (!afterFirstData) return null;
  return shared?.projectId === projectId
    ? <ProjectProfitLossWithReads {...shared} />
    : <StandaloneProjectProfitLoss projectId={projectId} />;
};

export default ProjectProfitLossSection;
