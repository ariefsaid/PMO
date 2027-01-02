import React from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { BillingPlanLink } from '@/src/components/finance/BillingPlanLink';
import { usePermission } from '@/src/auth/usePermission';
import { useFeature } from '@/src/auth/useFeature';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { InvoicePairReview } from '@/src/components/integrations/InvoicePairReview';
import { BudgetDraftReview } from '@/src/components/finance/BudgetDraftReview';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { DashboardPage } from '@/src/components/templates/DashboardPage';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { GroupLabel } from '@/src/components/blocks/GroupLabel';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { ListState } from '@/src/components/blocks/ListState';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { FigureHiddenLine, FigureScope } from '@/src/components/blocks/figures';
import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { moneyTileProps } from '@/src/components/finance/moneyTile';
import { AgeingStrip } from '@/src/components/finance/AgeingStrip';
import { FinanceAttention } from '@/src/components/finance/FinanceAttention';
import { FinanceAccessDenied } from '@/src/components/finance/FinanceAccessDenied';
import { useFinanceAccess } from '@/src/components/finance/useFinanceAccess';
import { useFinancePosition } from '@/src/hooks/useFinancePosition';
import { useHomeNeedsSnapshot } from '@/src/hooks/useHomeNeedsSnapshot';
import { ApprovalItems } from '@/src/components/dashboard/hub/company/ApprovalItems';
import { useFinanceHubFigures } from '@/src/hooks/useFinanceHubFigures';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { useErpPurchases } from '@/src/hooks/useErpPurchases';
import { useProjects } from '@/src/hooks/useProjects';
import { formatMonthYearShort } from '@/src/lib/format';
import { groupUnknownOverdueReceivablesByAge } from '@/src/lib/finance/financePosition';
import { usePayablesPosition } from '@/src/lib/finance/payablesPosition';
import { useSetupWorkflows } from '@/src/hooks/useSetupWorkflows';
import { OrdersToReceiveCard } from '@/src/components/finance/OrdersToReceiveCard';

/**
 * #3392: the monthly revenue chart is its own chunk. It pulls the chart library (recharts) into
 * the page's module graph, and a static import made the primary invoice read wait for that
 * download before FinanceHub could even mount. Kept local (not a route rule) so the chunk starts
 * with the page's first render, in parallel with the figures, and never gates them.
 */
const FinanceRevenueTrend = lazyWithPreload(() => import('@/src/components/finance/FinanceRevenueTrend'));

/**
 * Holds the chart card's space until its chunk lands, so the page does not jump (#3392).
 * No title/text of its own: the skeleton carries the only label (screen readers get "Loading…"),
 * so the fallback adds no translation surface.
 */
const FinanceRevenueTrendFallback: React.FC<{ title: string; actions?: React.ReactNode }> = ({ title, actions }) => (
  <Card data-testid="finance-revenue-trend-loading" aria-busy="true">
    <CardHead actions={actions}>{title}</CardHead>
    <div className="px-[var(--panel-inset)] pb-4">
      <ListState variant="loading" shape="chart" rows={2} minHeight={196} />
    </div>
  </Card>
);

/** `noAccounting` (#2734) comes from the route wrapper, so this page stays free of the ownership reads; absent means today's behaviour. */
const FinanceHub: React.FC<{ noAccounting?: boolean; deferredAccounting?: React.ReactNode }> = ({ noAccounting = false, deferredAccounting }) => {
  const { t } = useTranslation();
  const may = usePermission();
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const { realRole } = useEffectiveRole();
  const { canView, canAct } = useFinanceAccess();
  const hasRevenue = useFeature('revenue');
  const hasProcurement = useFeature('procurement');
  const hasStock = useFeature('stock');
  const hasManagementPack = useFeature('management_pack');
  const figures = useFinanceHubFigures(canView);
  const [firstContentPainted, setFirstContentPainted] = React.useState(false);
  React.useEffect(() => {
    if (!canView || figures.isPending || firstContentPainted) return;
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setFirstContentPainted(true)); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [canView, figures.isPending, firstContentPainted]);
  const currencyState = useOrgCurrencyState();
  const orgCurrency = currencyState.isResolved ? currencyState.currency : null;
  // E02-REQ-02: the position, purchase and payables sections start their reads at once; a slow or failed figures read never holds them.
  const financePosition = useFinancePosition(canView);
  const erpPurchases = useErpPurchases(undefined, { enabled: canView && hasProcurement });
  // L12: supplier invoices kept in the accounting system count here exactly as on the procurement record.
  const { isPending: payablesPending, payablesUnknownAgeing, ...payables } = usePayablesPosition(financePosition.position, canView && hasProcurement);
  const retryFinance = () => {
    financePosition.retry();
    void erpPurchases.refetch();
  };
  const finance = {
    ...financePosition,
    position: { ...financePosition.position, ...payables },
    isPending: financePosition.isPending || payablesPending,
    retry: retryFinance,
  };
  // A section that failed before it loaded keeps its failure, marked as retrying, while Retry re-reads.
  const receivablesHold = useHeldFailure(financePosition.invoicesError || financePosition.orgDayError, financePosition.invoicesPending || financePosition.orgDayPending);
  const payablesHold = useHeldFailure(financePosition.procurementsError || erpPurchases.isError, financePosition.procurementsPending || payablesPending);
  const figuresHold = useHeldFailure(figures.isError, figures.isPending);
  const receivablesPending = receivablesHold.pending;
  const receivablesError = receivablesHold.failed;
  const payablesRegionPending = payablesHold.pending;
  const payablesRegionError = payablesHold.failed;
  const attentionPending = financePosition.isPending || payablesPending;
  const attentionError = financePosition.isError || erpPurchases.isError;
  // #1988: the Reports and Statements figures arrive from ONE narrow read, not the whole pack + P&L.
  const projects = useProjects({ enabled: canView && firstContentPainted });
  // fix-waiting item 2: what waits for Finance is the SAME list the home and the inbox show, never a second computation.
  // One database read gives that list (the home's own snapshot, waiting part only), not ten list reads; none for a login that cannot open this page.
  const { waiting } = useHomeNeedsSnapshot(realRole, true, canView && firstContentPainted);
  const waitingHold = useHeldFailure(waiting.isError, waiting.isPending);
  // Only a login that may open Opening balances needs to know whether setup workflows are on.
  const setupWorkflows = useSetupWorkflows(firstContentPainted && may('view', 'openingBalance'));

  if (!canView) return <FinanceAccessDenied />;

  const home = orgCurrency ?? 'IDR';
  const receivableValues = Object.fromEntries(Object.entries(finance.position.receivablesAgeing).map(([currency, buckets]) => [
    currency, buckets.notDue + buckets.noDueDate + buckets.d1_30 + buckets.d31_60 + buckets.d61_90 + buckets.over90,
  ]));
  const pack = figures.data?.pack;
  const unbilled = Object.fromEntries((pack?.unbilled ?? []).map(({ currency, cents }) => [currency, cents]));
  const statement = figures.data?.statement;
  const statementUnavailable = figures.data !== undefined && statement?.unpublished === true;
  const net = statement?.netProfit ?? null;
  const statementPeriod = statement?.periodStart ?? null;
  const retryFigures = () => { void figures.refetch(); };
  const manageIntegration = may('manage', 'integration');

  const owed = moneyTileProps(finance.position.receivablesCount === 0 ? { [home]: 0 } : receivableValues, home);
  const toPay = moneyTileProps(finance.position.payables.length === 0 ? { [home]: 0 } : finance.position.payablesTotals, home);
  // Billed ahead (every shown currency negative): same rule as Reports. Name it and show the positive amount.
  const billedAhead = Object.keys(unbilled).length > 0 && Object.values(unbilled).every((cents) => cents < 0);
  const toInvoice = pack ? moneyTileProps(
    Object.keys(unbilled).length === 0 && pack.invoicedBasisRows === pack.contractRows ? { [home]: 0 }
      : billedAhead ? Object.fromEntries(Object.entries(unbilled).map(([currency, cents]) => [currency, -cents])) : unbilled,
    home,
  ) : null;
  const profit = statement?.currency && net !== null && !statementUnavailable ? moneyTileProps({ [statement.currency]: Math.round(net * 100) }, statement.currency) : null;
  const shownTiles = [
    hasRevenue,
    hasProcurement,
    hasRevenue,
    may('view', 'financialStatements'),
  ].filter(Boolean).length;
  const tiles = (
    <KPIRow
      aria-label={t('financeHub:hub.areas', 'Finance areas')}
      dashboardCount={shownTiles}
      className="max-[639px]:grid-cols-2"
    >
      {hasRevenue && <KPITile keepWhenUnknown
        icon="invoices" tone="violet" to="/finance/receivables" linkLabel={t('financeHub:hub.fix.area.open', { defaultValue: 'Open {{area}}', area: t('shell.nav.receivables', 'Receivables') })}
        label={t('financeHub:hub.owed', 'Receivables')}
        value={owed.primaryValue} exactValue={owed.primaryExact} facts={owed.footerFacts}
        caption={finance.position.receivablesUnknownCount > 0
          ? t('financeHub:hub.owedUnknownCaption', { count: finance.position.receivablesUnknownCount, defaultValue_one: '{{count}} balance unknown', defaultValue_other: '{{count}} balances unknown' })
          : t('financeHub:hub.taxIncluded', 'tax included')}
        unavailableReason={owed.unknown ? t('financeHub:hub.owedUnknown', 'invoice balances unknown') : undefined}
        hiddenLink={{ to: '/finance/receivables', label: t('financeHub:hub.seeInvoices', 'See invoices') }}
        help={t('financeHub:hub.receivablesHint', 'Sum of known outstanding balances on open invoices, including tax. Draft and cancelled invoices are excluded.')}
        loading={receivablesPending} error={receivablesError} retrying={receivablesHold.retrying} onRetry={finance.retry}
      />}
      {hasProcurement && <KPITile keepWhenUnknown
        icon="payments" tone="green" to="/finance/payables" linkLabel={t('financeHub:hub.fix.area.open', { defaultValue: 'Open {{area}}', area: t('shell.nav.payables', 'Payables') })}
        label={t('financeHub:hub.toPay', 'Owed to suppliers')} caption={t('financeHub:hub.waitingToPay', 'unpaid')}
        value={toPay.primaryValue} exactValue={toPay.primaryExact} facts={toPay.footerFacts}
        unavailableReason={toPay.unknown ? t('financeHub:hub.payablesUnknown', 'supplier balances are unknown') : undefined}
        hiddenLink={{ to: '/finance/payables', label: t('financeHub:hub.seePayables', 'See payables') }}
        help={t('financeHub:hub.payablesHint', 'Unpaid supplier invoice balances (invoice amount with tax, less withheld tax, back-charges and payments), grouped by currency. Unknown balances are counted, not added.')}
        loading={payablesRegionPending} error={payablesRegionError} retrying={payablesHold.retrying} onRetry={finance.retry}
      />}
      {hasRevenue && <KPITile keepWhenUnknown
        icon="clock" tone="amber" to="/finance/reports" linkLabel={t('financeHub:hub.fix.area.open', { defaultValue: 'Open {{area}}', area: t('shell.nav.financeReports', 'Reports') })}
        label={billedAhead ? t('financeHub:managementPack.figures.billedAhead', 'Billed ahead') : t('financeHub:hub.doneNotYetBilled', 'Done, not yet billed')} caption={pack?.asAt ? t('financeHub:hub.through', 'through {{month}}', { month: formatMonthYearShort(pack.asAt) }) : undefined}
        value={toInvoice?.primaryValue ?? null} exactValue={toInvoice?.primaryExact} facts={toInvoice?.footerFacts}
        unavailableReason={!toInvoice || toInvoice.unknown ? t('financeHub:hub.reportsUnknown', 'report figures are not available') : undefined}
        hiddenLink={{ to: '/finance/reports', label: t('financeHub:hub.openReports', 'Open reports') }}
        help={t('financeHub:hub.reportsHint', 'Earned revenue minus invoiced revenue through the latest selected month, before tax.')}
        loading={figuresHold.pending} error={figuresHold.failed} retrying={figuresHold.retrying} onRetry={retryFigures}
      />}
      {may('view', 'financialStatements') && <KPITile keepWhenUnknown
        icon="grid" tone="blue" to={noAccounting && statementUnavailable && hasManagementPack ? '/finance/reports' : '/finance/statements'} linkLabel={t('financeHub:hub.fix.area.open', { defaultValue: 'Open {{area}}', area: t('shell.nav.statements', 'Statements') })}
        label={t('financeHub:hub.netProfit', 'Net profit')} caption={statementPeriod ? formatMonthYearShort(statementPeriod) : undefined}
        value={profit?.primaryValue ?? null} exactValue={profit?.primaryExact} facts={profit?.footerFacts}
        unavailableReason={profit ? undefined : statementUnavailable
          ? noAccounting ? t('financeHub:hub.fix.statements.seeManagement', 'see management profit and loss') : t('financeHub:hub.fix.statements.notConnected', 'accounting disconnected')
          : t('financeHub:hub.fix.statements.noStatement', 'no statement period yet')}
        hiddenLink={statementUnavailable && manageIntegration && !noAccounting ? { to: '/administration/integrations', label: t('financeHub:hub.fix.statements.setUp', 'Set up') } : undefined}
        help={t('financeHub:hub.statementsHint', 'Net profit from the latest available company profit and loss statement period.')}
        loading={figuresHold.pending && !statementUnavailable} error={figuresHold.failed} retrying={figuresHold.retrying} onRetry={retryFigures}
      />}
    </KPIRow>
  );

  // Nothing waits: one calm line with the inbox link, no frame. Otherwise the tinted waiting surface (same as the dashboard).
  const waitingCalm = !waitingHold.failed && !waitingHold.pending && waiting.entries.length === 0;
  const waitingForYou = waitingCalm ? (
    <p data-testid="finance-hub-waiting" className="flex min-h-11 flex-wrap items-center gap-x-2 text-control text-muted-foreground">
      <Icon name="circle-check" aria-hidden className="size-5 shrink-0" />
      <span>{t('financeHub:hub.waitingNone', 'Nothing is waiting for your decision.')}</span>
      <Link to="/approvals" className="font-medium text-primary-text underline-offset-4 hover:underline">{t('financeHub:hub.waitingAllBare', 'All approvals')}</Link>
    </p>
  ) : (
    <Card role="region" aria-labelledby="finance-hub-waiting" data-testid="finance-hub-waiting" className="flex flex-col bg-waiting-surface">
      <CardHead id="finance-hub-waiting">{t('financeHub:hub.waitingForYou', 'Waiting for your decision')}{waiting.count !== undefined && ` (${waiting.count})`}</CardHead>
      <CardPad className="flex flex-1 flex-col">
        {waitingHold.failed ? (
          <ListState variant="error" quiet section={t('financeHub:hub.waitingForYou', 'Waiting for your decision')} holdClass="min-h-24" retrying={waitingHold.retrying} onRetry={waiting.refetch} />
        ) : waitingHold.pending ? <ListState variant="loading" rows={2} section={t('financeHub:hub.waitingForYou', 'Waiting for your decision')} holdClass="min-h-24" />
          : (
            <>
              <ul className="flex flex-1 flex-col divide-y divide-border [&>[data-testid=approval-items-more]]:mt-auto">{<ApprovalItems entries={waiting.entries} limit={5} />}</ul>
              {/* The list itself ends in "Open all N approvals" once it passes five rows: one link, not two. */}
              {waiting.entries.length <= 5 && <Link to="/approvals" className="mt-2 inline-block text-control font-medium text-primary-text hover:underline">
                {t('financeHub:hub.waitingAll', { count: waiting.entries.length, defaultValue_one: 'All {{count}} approval', defaultValue_other: 'All {{count}} approvals' })}
              </Link>}
            </>
          )}
      </CardPad>
    </Card>
  );
  const attention = (
    <Card role="region" aria-labelledby="finance-hub-attention">
      <CardHead id="finance-hub-attention">{realRole === 'Executive' ? t('financeHub:hub.fix.attention.executive', 'Waiting on Finance') : t('financeHub:hub.fix.attention.finance', 'Needs attention')}</CardHead>
      <CardPad>
        <FinanceAttention
        position={finance.position} scope="all" canAct={canAct} isPending={attentionPending} isError={attentionError}
        onRetry={finance.retry} withLayout={(path) => path} orgCurrency={orgCurrency} showOverdueUnknownCount={false}
        projects={new Map((projects.data ?? []).map((project) => [project.id, project]))}
        projectsRead={{ isPending: projects.isPending, isError: projects.isError, refetch: () => { void projects.refetch(); } }}
      />
      </CardPad>
    </Card>
  );
  const receivablesUnknownAgeing = groupUnknownOverdueReceivablesByAge(finance.position.overdue);
  const receivablesUnknownWithoutAge = Math.max(0, finance.position.receivablesUnknownCount - receivablesUnknownAgeing.total);
  const ageings = (
    <Card role="region" aria-labelledby="finance-hub-ageings">
      <CardHead id="finance-hub-ageings">{t('financeHub:hub.ageing', 'Ageing')}</CardHead>
      <CardPad>
        <div className="grid items-start gap-[var(--space-panel-gap)] min-[1600px]:grid-cols-2">
          <div>
            {receivablesError ? (
              <ListState variant="error" quiet section={t('shell.nav.receivables', 'Receivables')} holdClass="min-h-24" retrying={receivablesHold.retrying} onRetry={finance.retry} />
            ) : receivablesPending ? <ListState variant="loading" rows={2} section={t('shell.nav.receivables', 'Receivables')} holdClass="min-h-24" /> : <AgeingStrip kind="receivables" cells heading={t('financeHub:hub.receivablesByAge', 'Receivables by age')} caption={t('financeHub:hub.receivablesByAgeCaption', 'Days past the due date, tax included')} values={finance.position.receivablesAgeing} unknownCounts={receivablesUnknownAgeing.counts} noDueDateCounts={finance.position.receivablesNoDueDateCounts} unknownTotal={receivablesUnknownWithoutAge} />}
          </div>
          <div>
            {payablesRegionError ? (
              <ListState variant="error" quiet section={t('shell.nav.payables', 'Payables')} holdClass="min-h-24" retrying={payablesHold.retrying} onRetry={finance.retry} />
            ) : payablesRegionPending ? <ListState variant="loading" rows={2} section={t('shell.nav.payables', 'Payables')} holdClass="min-h-24" /> : <AgeingStrip kind="payables" cells heading={t('financeHub:hub.payablesByAge', 'Payables by age')} caption={t('financeHub:hub.payablesByAgeCaption', 'Days since the supplier invoice was recorded or last updated')} values={finance.position.payablesAgeing} unknownCounts={payablesUnknownAgeing} />}
          </div>
        </div>
      </CardPad>
    </Card>
  );
  const billingLinks = (hasRevenue || (may('view', 'openingBalance') && setupWorkflows.enabled)) ? (
    <nav aria-label={t('financeHub:hub.billingAndWork', 'Billing and work')} className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {hasRevenue && <Link to="/finance/billing-board" data-testid="finance-hub-claims-board-link" className="text-control font-medium text-primary-text underline-offset-4 hover:underline">{t('financeHub:hub.claimsBoard', 'Claims board: by step and age')}</Link>}
      {hasRevenue && <BillingPlanLink showIcon={false} className="text-control font-medium text-primary-text underline-offset-4 hover:underline" />}
      {hasRevenue && <Link to="/finance/work-in-hand" className="text-control font-medium text-primary-text underline-offset-4 hover:underline">{t('financeHub:hub.workInHand', 'Work in hand')}</Link>}
      {may('view', 'openingBalance') && setupWorkflows.enabled && <Link to="/finance/opening-balances" data-testid="finance-hub-opening-balances-link" className="text-control font-medium text-primary-text underline-offset-4 hover:underline">{t('financeHub:hub.openingBalances', 'Opening balances')}</Link>}
    </nav>
  ) : undefined;

  return (
    <FigureScope>
    <DashboardPage
      figuresLabel={t('financeHub:hub.areas', 'Finance areas')}
      tiles={[]}
      header={<><PageHeader
        actionBesideOnPhone
        className="items-start"
        title={t('shell.nav.finance', 'Finance')}
        help={<>
          <p>{t('financeHub:hub.helpAges', 'Client balances by age count days past due, tax included. Waiting to pay counts days since the supplier invoice was recorded, or last updated.')}</p>
        </>}
        helpSubject={t('shell.nav.finance', 'Finance')}
        action={<div className="flex items-center gap-2">{may('configure', 'setupWorkflowSettings') && <Link id="setup-workflows-title" to="/administration/setup-workflows" className={buttonClasses('ghost', 'sm')}><Icon name="admin" aria-hidden />{t('financeHub:setupWorkflows.configure', 'Set up in Administration')}</Link>}{canAct ? (
          <MobileActionBar className="fixed inset-x-0 bottom-[var(--phone-nav-height)] z-20 border-t border-border bg-background p-3 sm:static sm:inset-auto sm:z-auto sm:border-0 sm:bg-transparent sm:p-0">
            <Button variant="primary" onClick={() => navigate('/finance/receivables?create=1')} className="w-full shrink-0 sm:w-auto"><Icon name="plus" />{t('financeHub:hub.newInvoice', 'New invoice')}</Button>
          </MobileActionBar>
        ) : null}</div>}
      />
      {/* The line naming unknown figures takes the full width under the title, also beside the phone's action. */}
      <div className="-mt-3 mb-4 flex flex-wrap items-center gap-x-2 text-label text-muted-foreground empty:m-0"><FigureHiddenLine compact /></div>
      {/* ECA-5: Finance accepts invoice pairs here. Receivables is hidden while an ERP owns revenue, so this is the page Finance can always reach; self-hides when there is nothing to review. */}
      {firstContentPainted && <InvoicePairReview orgId={currentUser?.org_id} />}
      {firstContentPainted && <BudgetDraftReview />}
      {firstContentPainted && deferredAccounting}
</>}
    >
        {/* Key figure cards first, above the fold (epic-ux-hub-order story 11.3), then one row with what waits for Finance beside the orders to receive, what is off track, and the links last. Waiting never waits for the orders block, which holds its place with its own skeleton and needs the procurement and stock features (its links open the receiving page). */}
        <div data-first-content={figures.isPending ? 'pending' : 'ready'}>{tiles}</div>
        <div data-testid="finance-hub-first-row" className="grid min-w-0 items-stretch gap-[var(--space-panel-gap)] min-[1100px]:has-[[data-testid=finance-hub-to-receive]]:grid-cols-2">
          <div className="min-w-0 [&>*]:h-full">{waitingForYou}</div>
          {hasProcurement && hasStock && <OrdersToReceiveCard listEnabled={firstContentPainted} />}
        </div>
        <div>
          <GroupLabel id="off-track">{t('financeHub:hub.groupOffTrack', 'Off track')}</GroupLabel>
          {attention}
        </div>
        <div className="min-w-0 space-y-[var(--space-panel-gap)]">
            {hasRevenue && firstContentPainted ? <React.Suspense fallback={<FinanceRevenueTrendFallback title={t('dashboard:home.financeRevenueTrend', 'Invoiced and collected · 6 months')} />}>
              <FinanceRevenueTrend today={finance.today} enabled />
            </React.Suspense> : hasRevenue ? <FinanceRevenueTrendFallback title={t('dashboard:home.financeRevenueTrend', 'Invoiced and collected · 6 months')} /> : null}
            {ageings}
        </div>
        {billingLinks && <div><GroupLabel id="links">{t('financeHub:hub.groupLinks', 'Links')}</GroupLabel><Card><CardPad>{billingLinks}</CardPad></Card></div>}
    </DashboardPage>
    </FigureScope>
  );
};

export default FinanceHub;
