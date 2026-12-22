import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';
import { orgToday } from '@/src/lib/checklistDue';
import { getActiveOrgTimezone } from '@/src/lib/locale/activeLocale';
import { ReturnedBanner } from '@/src/components/blocks/ReturnedBanner';
import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueueBack } from '@/src/hooks/useRowReturn';
import { useTranslation } from 'react-i18next';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { RecordHeader, type PageStat } from '@/src/components/templates/RecordHeader';
import { RecordHolderLine } from '@/src/components/templates/RecordHolderLine';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { RecordDateActivity } from '@/src/components/blocks/ActivityPanel';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { TextArea, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { Figure as MoneyFigure } from '@/src/components/blocks/figures';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { AuthContext } from '@/src/auth/AuthContext';
import { canOpenBreadcrumbParent } from '@/src/components/shell/routeMatch';
import { usePermission, useBuiltInRoleKey } from '@/src/auth/usePermission';
import {
  useImprestCounts, useImprestFloat, useImprestFloatChanges, useImprestFloatClaims, useImprestPlans, useImprestPosition, useImprestPostingStates, useImprestReplenishments,
  useRecordCount, useRequestReplenishment, useTransitionReplenishment,
} from '@/src/hooks/useImprest';
import { availableFloatActions, availableReplenishmentActions, booksState, toCents, type ImprestAction } from '@/src/lib/imprest/imprestRules';
import { RequesterRouteNote } from './imprest/RequesterRouteNote';
import { RequesterRoutesScope } from './imprest/RequesterRoutesScope';
import { LIST_LIMIT, type ImprestReplenishmentWithRejecter as ImprestReplenishmentRow, type ImprestRouteAsk } from '@/src/lib/db/imprest';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { formatCurrency, formatDay, formatMonthYearShort, parseMoneyInputAtScale } from '@/src/lib/format';
import { PlansSection } from './imprest/PlansSection';
import { OpenRequestsSection } from './imprest/OpenRequestsSection';
import { FloatReceiptsList } from './imprest/FloatReceiptsList';
import type { FloatReceiptRow } from './imprest/imprestCollections';
import type { PlanSeedLine } from '@/src/lib/imprest/planSeed';
import { FloatAmountSection } from './imprest/FloatAmountSection';
import { CashAccountSection } from './imprest/CashAccountSection';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

import { DataTable, type Column } from '@/src/components/templates/table';
type PlanLineUsage = { budget_category: string; planned: number; drawn: number; remaining: number;
  exceptions: Array<{ id: string; number: string | null; kind: string; amount: string; status: string }> };
type Dialog =
  | { kind: 'request'; as: 'replenishment' | 'funding' }
  | { kind: 'rep'; rep: ImprestReplenishmentRow; action: 'approveReplenishment' | 'rejectReplenishment' | 'payReplenishment' | 'cancelReplenishment' }
  | { kind: 'count' }
  | null;
const REP_TO = { approveReplenishment: 'Approved', rejectReplenishment: 'Rejected', payReplenishment: 'Paid', cancelReplenishment: 'Cancelled' } as const;

const PositionFigure: React.FC<{ label: string; value: React.ReactNode; id: string; lead?: boolean; note?: React.ReactNode }> = ({ label, value, id, lead, note }) => (
  <div data-testid={`figure-${id}`} className={lead ? 'col-span-full' : 'max-sm:last:col-span-2'}>
    <dt className={lead ? 'text-control font-medium text-foreground' : 'text-control text-muted-foreground'}>{label}</dt>
    <dd><MoneyFigure>{value}</MoneyFigure></dd>
    {note && <dd className="text-control text-muted-foreground">{note}</dd>}
  </div>
);

/** `/imprest/:floatId` (FR-IMP-071): position, month plan, plans, receipts, replenishments and counts. The RPCs decide; this hides. */
const ImprestFloatDetail: React.FC = () => {
  const breadcrumbRole = React.useContext(AuthContext)?.role ?? null;
  const { t } = useTranslation();
  const { floatId } = useParams<{ floatId: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const userId = useAuth().currentUser?.id ?? null;
  const { realRole } = useEffectiveRole();
  const afterFirstData = useAfterFirstData();
  const builtInRoleKey = useBuiltInRoleKey();
  const may = usePermission();
  const floats = useImprestFloat(floatId);
  // The change and plan sections mount once the float is read; their reads need only the route id, so start them now.
  const limitChanges = useImprestFloatChanges(floatId);
  const plans = useImprestPlans(floatId);
  const position = useImprestPosition(floatId);
  const reps = useImprestReplenishments(floatId);
  const counts = useImprestCounts(floatId);
  const claims = useImprestFloatClaims(floatId);
  const postings = useImprestPostingStates(floatId);
  const requestRep = useRequestReplenishment();
  const transitionRep = useTransitionReplenishment();
  const recordCount = useRecordCount();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [planSeed, setPlanSeed] = useState<PlanSeedLine[] | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [reference, setReference] = useState('');
  const [counted, setCounted] = useState('');
  const close = () => { setDialog(null); setDialogError(null); setNotes(''); setReference(''); setCounted(''); };
  const backLabel = t('imprest:detail.back', 'Site cash');
  const goBack = useQueueBack(() => navigate('/imprest'));

  if (floats.isPending) return <><BackBar label={backLabel} phoneOnly onBack={goBack} /><ListState variant="loading" shape="detail" rows={5} /></>;
  if (floats.isError) {
    return <><BackBar label={backLabel} phoneOnly onBack={goBack} />
      <ListState variant="error" title={t('imprest:detail.errorTitle', "Couldn't load this site cash")} onRetry={() => void floats.refetch()} /></>;
  }
  const flt = floats.data;
  if (!flt) {
    return <AccessDenied variant="notFound" title={t('imprest:detail.notFound', 'Site cash not found')}
      sub={t('imprest:detail.notFoundSub', "It doesn't exist, or you don't have access to it.")}
      parent={backLabel} onBack={goBack} />;
  }
  const postingOf = new Map((postings.data?.rows ?? []).map((p) => [p.movementId, p.state]));
  const posting = (id: string) => {
    const state = postingOf.get(id);
    if (!state) return null;
    const text = { pending: t('imprest:posting.pending', 'Posting to ERP'), failed: t('imprest:posting.failed', 'ERP posting failed'), uncertain: t('imprest:posting.uncertain', 'ERP posting unconfirmed') }[state];
    return <span className={state === 'failed' ? 'text-destructive-text' : 'text-muted-foreground'}>{text}</span>;
  };
  const cur = flt.currency;
  // Position figures and table cells print whole units; the money-transaction surfaces (confirm
  // dialogs, cash counts and their difference) keep the currency's own minor units (owner ruling D4:
  // USD shows cents, rupiah has none, owner 15 Nov).
  const money = (v: number | string) => formatCurrency(Number(v), cur);
  const moneyCents = (v: number | string) => formatCurrency(Number(v), cur, { precision: 'minor' });
  const pos = !position.isPending && !position.isError ? position.data ?? null : null;
  const repRows = reps.data?.rows ?? [];
  // A receipt is replenished only once the replenishment it was swept into is Paid (the position's receipts-waiting rule).
  const settlement = (repId: string | null): 'paid' | 'requested' | 'waiting' => {
    const rep = repId ? repRows.find((r) => r.id === repId) : undefined;
    return !rep ? 'waiting' : rep.status === 'Paid' ? 'paid' : 'requested';
  };
  // C16: the receipt's status names the replenishment request it sits in, so the number is not table-only.
  const requestNumberOf = (repId: string | null): string | null => (repId ? repRows.find((r) => r.id === repId)?.number ?? null : null);
  const openFunding = repRows.some((r) => r.kind === 'funding' && (r.status === 'Requested' || r.status === 'Approved'));
  // Receipts already swept into an open replenishment request are still "waiting" in the position until it is Paid, but cannot
  // be requested again; unknown (reps not loaded) hides the button, the RPC refuses a duplicate either way.
  const inOpenRequest = repRows.filter((r) => r.kind === 'replenishment' && (r.status === 'Requested' || r.status === 'Approved'))
    .reduce((sum, r) => sum + toCents(r.amount), 0);
  const requestable = pos && reps.data ? Math.max(0, toCents(pos.receipts_waiting) - inOpenRequest) : 0;
  const floatActions = pos
    ? availableFloatActions({ userId, realRole, custodianId: flt.custodian_id, receiptsWaiting: (requestable / 100).toFixed(2), gap: pos.gap, openFunding })
    : [];
  const planLines = (pos?.plan_lines ?? []) as unknown as PlanLineUsage[];
  // A proposed limit still waiting for its approver: said beside the Limit figure, so "IDR 0" is not read as the agreed limit.
  const pendingLimit = (limitChanges.data?.rows ?? []).find((c) => c.status === 'Proposed') ?? null;
  const headerActions = [
    ...(floatActions.includes('requestReplenishment') ? [{ key: 'requestReplenishment', label: t('imprest:actions.requestReplenishment', 'Request top-up'), onSelect: () => setDialog({ kind: 'request', as: 'replenishment' }) }] : []),
    ...(floatActions.includes('requestFunding') ? [{ key: 'requestFunding', label: t('imprest:actions.requestFunding', 'Request funding'), onSelect: () => setDialog({ kind: 'request', as: 'funding' }) }] : []),
    ...(floatActions.includes('recordCount') ? [{ key: 'recordCount', label: t('imprest:actions.recordCount', 'Record count'), onSelect: () => setDialog({ kind: 'count' }) }] : []),
  ];
  const books = pos ? booksState(pos) : null;
  // N9: the waiting lines (Requested/Approved top-up, Submitted plan, Proposed limit) ask their routes in ONE read.
  const routeAsks: ImprestRouteAsk[] = [
    ...repRows.filter((r) => r.status === 'Requested' || r.status === 'Approved').map((r) => ({ kind: 'replenishment' as const, id: r.id })),
    ...(plans?.data?.rows ?? []).filter((p) => p.status === 'Submitted').map((p) => ({ kind: 'plan' as const, id: p.id })),
    ...(pendingLimit ? [{ kind: 'limit_change' as const, id: pendingLimit.id }] : []),
  ];

  const run = async (work: () => Promise<unknown>, success: string) => {
    setDialogError(null);
    try { await work(); toast(success, flt.project?.name, 'success'); close(); }
    catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setDialogError(detail ? joinSentences(headline, detail) : headline);
      toast(headline, detail, 'warning');
    }
  };
  const countedParsed = parseMoneyInputAtScale(counted, 2);
  const countDiffers = pos !== null && countedParsed !== null && Math.round(countedParsed * 100) !== toCents(pos.cash_book);
  const countValid = countedParsed !== null && countedParsed >= 0 && (!countDiffers || notes.trim().length > 0);

  const planColumns: Column<PlanLineUsage>[] = [
    { key: 'category', header: t('imprest:plan.category', 'Budget category'), rowHeader: true,
      cell: (r) => <span className="font-semibold">{budgetCategoryLabel(r.budget_category, t)}</span> },
    { key: 'planned', header: t('imprest:plan.planned', 'Planned'), align: 'num', cell: (r) => <MoneyFigure>{money(r.planned)}</MoneyFigure> },
    { key: 'drawn', header: t('imprest:plan.drawn', 'Drawn'), align: 'num', cell: (r) => <MoneyFigure>{money(r.drawn)}</MoneyFigure> },
    { key: 'remaining', header: t('imprest:plan.remaining', 'Remaining'), align: 'num', cell: (r) => <MoneyFigure>{money(r.remaining)}</MoneyFigure> },
    { key: 'exception', header: t('imprest:plan.exceptions', 'Exceptions'), cell: (r) => r.exceptions.length === 0 ? null : (
      <span className="flex flex-wrap items-center gap-x-2">
        <StatusPill variant="warn">{t('imprest:plan.exception', 'Out of plan')}</StatusPill>
        {r.exceptions.map((x) => <Link key={x.id} to={`/expenses/${x.id}`} className="text-primary-text hover:underline">{x.number ?? x.id.slice(0, 8)}</Link>)}
      </span>) },
  ];
  const repColumns: Column<ImprestReplenishmentRow>[] = [
    { key: 'number', header: t('imprest:rep.number', 'Number'), rowHeader: true, cell: (r) => <span className="whitespace-nowrap font-semibold">{r.number}</span> },
    { key: 'kind', header: t('imprest:rep.kind', 'Type'), cell: (r) => r.kind === 'funding' ? t('imprest:rep.funding', 'Funding') : t('imprest:rep.replenishment', 'Top-up') },
    { key: 'amount', header: t('imprest:rep.amount', 'Amount'), align: 'num', cell: (r) => <MoneyFigure>{money(r.amount)}</MoneyFigure> },
    { key: 'status', header: t('imprest:rep.status', 'Status'), cell: (r) => <div className="flex flex-wrap items-center gap-x-2">
      <StatusPill record="imprest" state={r.status} />
      {r.status === 'Requested' && (
        <RequesterRouteNote kind="replenishment" recordId={r.id} testId="rep-waiting-for" expectAction="approve" />
      )}
      {r.status === 'Approved' && (
        <RequesterRouteNote kind="replenishment" recordId={r.id} testId="rep-payer-waiting-for" expectAction="pay" />
      )}
      {posting(r.id)}
      {r.status === 'Rejected' && <ReturnedBanner record="imprest" reason={r.decided_notes} person={r.rejecter?.full_name} at={r.rejected_at} className="mb-0" />}
    </div> },
    { key: 'actions', header: <span className="sr-only">{t('imprest:rep.actions', 'Actions')}</span>, cell: (r) => {
      const acts = availableReplenishmentActions({ userId, realRole, custodianId: flt.custodian_id, rep: r, builtInRoleKey });
      const btn = (a: ImprestAction, label: string, variant: 'primary' | 'outline' | 'ghost') => acts.includes(a) &&
        <Button variant={variant} size="sm" onClick={() => { if (a === 'payReplenishment') safeTrack(() => trackJobStarted('AP-5', 'CF-FIN-5')); setDialog({ kind: 'rep', rep: r, action: a as never }); }}>{label}</Button>;
      return <span className="flex flex-wrap gap-1">
        {btn('rejectReplenishment', t('imprest:actions.reject', 'Reject'), 'outline')}
        {btn('approveReplenishment', t('imprest:actions.approve', 'Approve'), 'primary')}
        {btn('payReplenishment', t('imprest:actions.pay', 'Pay'), 'primary')}
        {btn('cancelReplenishment', t('imprest:actions.cancel', 'Cancel'), 'ghost')}
      </span>;
    } },
  ];

  const repDialog = dialog?.kind === 'rep' ? dialog : null;
  const repLabel = repDialog && {
    approveReplenishment: t('imprest:actions.approve', 'Approve'), rejectReplenishment: t('imprest:actions.reject', 'Reject'),
    payReplenishment: t('imprest:actions.pay', 'Pay'), cancelReplenishment: t('imprest:actions.cancel', 'Cancel'),
  }[repDialog.action];

  const mayBindCash = may('edit', 'imprestFloat');
  const noReceipts = !claims.isPending && !claims.isError && (claims.data?.rows ?? []).length === 0;
  const noReps = !reps.isPending && !reps.isError && repRows.length === 0;
  const noCounts = !counts.isPending && !counts.isError && (counts.data?.rows ?? []).length === 0;
  const historyEmpty = noReceipts && noReps && noCounts;

  // The receipt rows as the block reads them: the claim's own status plus where its cash stands,
  // its top-up request number and the ERP posting mark (nothing the old list said is dropped).
  const receiptRows: FloatReceiptRow[] = (claims.data?.rows ?? []).map((c) => ({
    id: c.id,
    claim_number: c.claim_number,
    title: c.title,
    amount: c.amount,
    status: c.status,
    is_plan_exception: c.is_plan_exception,
    imprest_replenishment_id: c.imprest_replenishment_id,
    ...(c.kind === 'claim' && c.status === 'Paid' ? {
      statusLabel: settlement(c.imprest_replenishment_id) === 'paid'
        ? t('imprest:receipts.replenished', 'Paid, topped up')
        : settlement(c.imprest_replenishment_id) === 'requested'
          ? t('imprest:receipts.inRequest', 'Paid, in a top-up request')
          : t('imprest:receipts.waiting', 'Paid, waiting for top-up'),
      statusVariant: (settlement(c.imprest_replenishment_id) === 'paid' ? 'won'
        : settlement(c.imprest_replenishment_id) === 'requested' ? 'progress' : 'warn') as 'won' | 'progress' | 'warn',
    } : {}),
    ...(requestNumberOf(c.imprest_replenishment_id) || posting(c.id) ? {
      note: (
        <span className="flex flex-wrap items-baseline gap-x-2">
          {requestNumberOf(c.imprest_replenishment_id) && <span className="text-muted-foreground">{requestNumberOf(c.imprest_replenishment_id)}</span>}
          {posting(c.id)}
        </span>
      ),
    } : {}),
  }));

  // The four cash facts keep their places while the position loads or fails (the approved figure states).
  const factLabels = [t('imprest:position.cash', 'Cash in hand'), t('imprest:position.float', 'Limit'), t('imprest:position.advancesOut', 'Advances given'), t('imprest:position.receiptsWaiting', 'Receipts waiting')];
  const factStates: PageStat[] | undefined = position.isPending ? factLabels.map((label) => ({ label, value: null, state: 'loading' as const }))
    : position.isError ? factLabels.map((label) => ({ label, value: null, state: 'failed' as const, onRetry: () => void position.refetch() })) : undefined;

  return (
    <RequesterRoutesScope asks={routeAsks}>
    {/* One record, one anatomy (map #3277 rule 10): the trail from its data, then the header, then its panels.
        A float has one thing to work — its cash and the receipts behind it — so there are no tabs yet. */}
    <RecordShell
      headerCard
      sidePanel={<RecordDateActivity title={t('imprest:recordActivity.title')} description={t('imprest:recordActivity.description')} label={t('imprest:recordActivity.created')} date={formatDay(flt.created_at)} />}
      parentInBreadcrumb={canOpenBreadcrumbParent('/imprest', breadcrumbRole)}
      backOnPhone
      trail={[{ label: t('imprest:list.title', 'Site cash'), href: '/imprest' }, { label: flt.project?.name ?? t('imprest:detail.unknownProject', 'Site cash') }]}
      back={{ label: backLabel, onBack: goBack, testId: 'mobile-back-bar', className: 'hidden max-[920px]:block' }}
      header={<RecordHeader panelInset showAllStats dockPrimaryOnMobile name={flt.project?.name ?? '—'}
        holder={<RecordHolderLine testId="imprest-holder" {...(flt.archived_at || !flt.custodian?.full_name ? (flt.archived_at ? {} : { unavailable: t('imprest:holder.unavailable', 'The custodian is not available to show.') }) : { holder: flt.custodian.full_name })} />}
        primaryAction={headerActions[0] ? <Button variant="primary" size="sm" onClick={headerActions[0].onSelect}>{headerActions[0].label}</Button> : undefined}
        menuItems={headerActions.slice(1)}
        stats={pos ? [
          { label: t('imprest:position.cash', 'Cash in hand'), value: <span data-testid="figure-cash">{money(pos.cash_book)}</span>, figure: true },
          { label: t('imprest:position.float', 'Limit'), value: <span data-testid="figure-float">{money(pos.float_amount)}{pendingLimit && <span className="block text-control font-normal text-muted-foreground" data-testid="limit-waiting-for">{money(pendingLimit.proposed_amount)}<RequesterRouteNote kind="limit_change" recordId={pendingLimit.id} testId="limit-waiting-route" prefix=" · " expectAction="approve" /></span>}</span>, figure: true },
          { label: t('imprest:position.advancesOut', 'Advances given'), value: <span data-testid="figure-advances">{money(pos.advances_out)}</span>, figure: true },
          { label: t('imprest:position.receiptsWaiting', 'Receipts waiting'), value: <span data-testid="figure-receipts">{money(pos.receipts_waiting)}</span>, figure: true },
        ] : factStates}
        status={flt.archived_at
          ? <StatusPill variant="neutral">{t('imprest:detail.archived', 'Archived')}</StatusPill>
          : <StatusPill record="imprest" state="Active" />}
        meta={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{t('imprest:detail.floatRef', 'Ref. {{id}}', { id: flt.id.slice(0, 8) })}</span>
          <span>{t('imprest:detail.custodian', 'Custodian: {{name}}', { name: flt.custodian?.full_name ?? '—' })}</span>
          {flt.erp_cash_account_ref && <span data-testid="cash-account">{t('imprest:cash.title', 'ERP cash account')}: <span className="font-medium text-foreground">{flt.erp_cash_account_ref}</span> {t('imprest:cash.fixed', '· set once, cannot be changed')}</span>}
        </span>}>
        {/* Nothing for a viewer who can bind it to act on: one muted line in the header, not a panel of its own. */}
        {!flt.erp_cash_account_ref && !mayBindCash && <p>{t('imprest:cash.unset', 'Not linked to an accounting cash account yet, so these movements stay in PMO.')}</p>}
      </RecordHeader>}
      items={[{ value: 'overview', label: t('imprest:detail.overview', 'Overview') }]}
      value="overview"
      onChange={() => {}}
      ariaLabel={t('imprest:detail.sections', 'Site cash sections')}
      idBase="imprest-float"
    >
      <RecordStack>
      {position.isPending && <ListState variant="loading" rows={3} />}
      {!position.isPending && (position.isError || !pos) && (
        <ListState variant="error" title={t('imprest:detail.positionError', "Couldn't load the cash position")}
          sub={t('imprest:detail.positionErrorSub', 'No figure is shown and actions are paused until the position loads.')}
          onRetry={() => void position.refetch()} />
      )}
      {pos && (
        <RecordSection title={t('imprest:detail.position', 'Position')}>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <PositionFigure id="in-flight" label={t('imprest:position.inFlight', 'Top-up on its way')} value={money(pos.replenishment_in_flight)} />
            <PositionFigure id="gap" label={t('imprest:position.gap', 'Still needed')} value={
              books?.kind === 'broken' ? <span role="status" className="text-destructive-text"><span>{t('imprest:position.gapFlag', 'Books do not balance')}</span> ({money(books.short)})</span>
              : books?.kind === 'unfunded' ? <span className="font-normal text-muted-foreground">{t('imprest:position.notFunded', 'Not funded yet')}</span>
              : books?.kind === 'topUp' ? money(books.due)
              : money(0)} />
          </dl>
          {pos.last_count_at && (
            <p className="mt-4 text-control text-muted-foreground">
              {t('imprest:position.lastCount', 'Last count {{date}}: difference {{variance}}', { date: formatDay(pos.last_count_at), variance: pos.last_count_variance == null ? '—' : moneyCents(pos.last_count_variance) })}
              {pos.last_count_variance != null && toCents(pos.last_count_variance) !== 0 && <> · <span className="text-destructive-text">{t('imprest:position.varianceFlag', 'Count differs')}</span></>}
            </p>
          )}
        </RecordSection>
      )}

      {afterFirstData && <OpenRequestsSection floatId={flt.id} currency={cur} onStartPlan={setPlanSeed} />}

      <PlansSection secondaryCreate={!!pos && floatActions.some((a) => a === 'requestReplenishment' || a === 'requestFunding' || a === 'recordCount')} floatId={flt.id} seed={planSeed} onSeedDone={() => setPlanSeed(null)} custodianId={flt.custodian_id} currency={cur} currentMonth={pos?.month ?? orgToday(new Date(), getActiveOrgTimezone()).slice(0, 7) + '-01'}
        usageEmpty={planLines.length === 0}
        usage={pos ? (
          <div data-testid="month-plan-usage">
            <h3 className="px-[var(--panel-inset)] pb-3 text-sm font-semibold text-foreground">{t('imprest:plan.title', 'This month\'s plan ({{month}})', { month: formatMonthYearShort(pos.month) })}</h3>
            {planLines.length === 0
              ? <p className="px-[var(--panel-inset)] text-sm text-muted-foreground">{t('imprest:plan.emptyLine', 'No approved plan this month. Spend is out of plan until one is approved.')}</p>
              : <DataTable<PlanLineUsage> embedded rows={planLines} columns={planColumns} rowKey={(r) => r.budget_category}
                tableId="imprest-plan-usage" />}
          </div>
        ) : undefined} />

      <FloatAmountSection floatId={flt.id} custodianId={flt.custodian_id} currency={cur} />

      {!flt.erp_cash_account_ref && mayBindCash && <CashAccountSection floatId={flt.id} account={flt.erp_cash_account_ref} />}

      {historyEmpty ? (
        <RecordSection title={t('imprest:history.title', 'History')}>
          <ul data-testid="float-history-empty" className="divide-y divide-border text-sm text-muted-foreground">
            <li className="py-2 first:pt-0">{t('imprest:history.noReceipts', 'No receipts yet')}</li>
            <li className="py-2">{t('imprest:history.noReplenishments', 'No top-ups yet')}</li>
            <li className="py-2 last:pb-0">{t('imprest:history.noCounts', 'No cash counts yet')}</li>
          </ul>
        </RecordSection>
      ) : (
        <>
      {/* Receipts are a collection of expense claims: the shared list block draws the header, search,
          filters, Group, Columns, export and pager; the row still names where its cash stands (#3278). */}
      <div>
        <FloatReceiptsList rows={receiptRows} currency={cur} query={claims} />
      </div>

      <RecordSection title={t('imprest:rep.title', 'Top-ups')} flush={!noReps && !reps.isError}>
        <div className={noReps || reps.isError || postings.isError || postings.data?.truncated ? 'px-[var(--panel-inset)] pb-[var(--panel-inset)]' : undefined}>
          {postings.isError
            ? <ListState variant="error" title={t('imprest:posting.error', "Couldn't load the ERP posting status")} retryLabel={t('ui.listState.retry', 'Retry')} onRetry={() => void postings.refetch()} />
            : null}
          {postings.data?.truncated && <p role="status" className="mb-2 text-sm text-muted-foreground">
            {t('imprest:posting.truncated', 'Showing posting status for the first {{count}} movements only.', { count: LIST_LIMIT })}
          </p>}
          {reps.isError ? <ListState variant="error" title={t('imprest:rep.error', "Couldn't load top-ups")} onRetry={() => void reps.refetch()} />
            : noReps
              ? <p className="text-sm text-muted-foreground">{t('imprest:history.noReplenishments', 'No top-ups yet')}</p>
              : <DataTable<ImprestReplenishmentRow> embedded rows={repRows} columns={repColumns} rowKey={(r) => r.id}
                state={reps.isPending ? 'loading' : undefined}
                tableId="imprest-replenishments" />}
        </div>
      </RecordSection>

      <RecordSection title={t('imprest:counts.title', 'Cash counts')}>
          {counts.isError ? <ListState variant="error" title={t('imprest:counts.error', "Couldn't load counts")} onRetry={() => void counts.refetch()} />
            : counts.isPending ? <ListState variant="loading" rows={2} loadingRole="status" loadingLabel={t('imprest:counts.loading', 'Loading cash counts…')} loadingAriaLabel={t('imprest:counts.loading', 'Loading cash counts…')} />
            : noCounts ? <p className="text-sm text-muted-foreground">{t('imprest:history.noCounts', 'No cash counts yet')}</p>
            : <ul className="divide-y divide-border text-sm">
              {(counts.data?.rows ?? []).map((c) => (
                // Label above value, like the Position figures: nothing is cut on a phone; the note is read whole.
                <li key={c.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="font-semibold">{formatDay(c.counted_at)}</p>
                  <dl className="mt-1 grid max-w-2xl grid-cols-3 gap-x-4 gap-y-1">
                    <div><dt className="text-control text-muted-foreground">{t('imprest:counts.countedLabel', 'Counted')}</dt><dd><MoneyFigure>{moneyCents(c.counted_amount)}</MoneyFigure></dd></div>
                    <div><dt className="text-control text-muted-foreground">{t('imprest:counts.bookLabel', 'Expected')}</dt><dd><MoneyFigure>{moneyCents(c.book_amount)}</MoneyFigure></dd></div>
                    <div><dt className="text-control text-muted-foreground">{t('imprest:counts.varianceLabel', 'Difference')}</dt><dd><MoneyFigure className={toCents(c.variance) !== 0 ? 'text-destructive-text' : undefined}>{moneyCents(c.variance)}</MoneyFigure></dd></div>
                  </dl>
                  {c.note && <p className="mt-1 break-words text-control text-muted-foreground">{c.note}</p>}
                </li>
              ))}
            </ul>}
      </RecordSection>
        </>
      )}
      </RecordStack>

      <ConfirmDialog
        open={dialog?.kind === 'request'}
        title={dialog?.kind === 'request' && dialog.as === 'funding' ? t('imprest:confirm.fundingTitle', 'Request funding for this site cash?') : t('imprest:confirm.requestTitle', 'Request a top-up?')}
        description={<p>{dialog?.kind === 'request' && dialog.as === 'funding'
          ? t('imprest:confirm.fundingBody', 'Asks Finance to put cash in, up to the limit.')
          : t('imprest:confirm.requestBody', 'Asks Finance to top up the site cash with the {{amount}} of receipts waiting.', { amount: moneyCents(requestable / 100) })}</p>}
        confirmLabel={dialog?.kind === 'request' && dialog.as === 'funding' ? t('imprest:actions.requestFunding', 'Request funding') : t('imprest:actions.requestReplenishment', 'Request top-up')}
        loading={requestRep.isPending}
        error={dialogError}
        onConfirm={() => { if (dialog?.kind === 'request') void run(() => requestRep.mutateAsync({ floatId: flt.id, kind: dialog.as }), t('imprest:toast.requested', 'Request sent')); }}
        onCancel={close}
      />
      <ReasonDialog
        open={repDialog?.action === 'rejectReplenishment'}
        kind="reject"
        subject={repDialog?.rep.number ?? ''}
        context={repDialog ? moneyCents(repDialog.rep.amount) : undefined}
        loading={transitionRep.isPending}
        error={dialogError}
        onConfirm={(reason) => {
          if (!repDialog) return;
          void run(() => transitionRep.mutateAsync({ id: repDialog.rep.id, to: REP_TO[repDialog.action], notes: reason }), t('imprest:toast.updated', 'Updated'));
        }}
        onCancel={close}
      />
      <ConfirmDialog
        open={repDialog !== null && repDialog.action !== 'rejectReplenishment'}
        tone={repDialog?.action === 'rejectReplenishment' || repDialog?.action === 'cancelReplenishment' ? 'destructive' : 'default'}
        title={repDialog ? t('imprest:confirm.repTitle', '{{action}} {{number}}: {{amount}}?', { action: repLabel, number: repDialog.rep.number, amount: moneyCents(repDialog.rep.amount) }) : ''}
        description={<div className="space-y-3">
          {repDialog?.action === 'payReplenishment' && <TextField label={t('imprest:confirm.reference', 'Payment reference (optional)')} value={reference} onChange={setReference} />}
          {repDialog && repDialog.action !== 'payReplenishment' && <p>{moneyCents(repDialog.rep.amount)}</p>}
        </div>}
        confirmLabel={repLabel ?? ''}
        loading={transitionRep.isPending}
        error={dialogError}
        onConfirm={() => {
          if (!repDialog) return;
          const to = REP_TO[repDialog.action];
          const extra = to === 'Paid' ? (reference.trim() ? { paymentReference: reference.trim() } : {}) : (notes.trim() ? { notes: notes.trim() } : {});
          void run(async () => { await transitionRep.mutateAsync({ id: repDialog.rep.id, to, ...extra }); if (to === 'Paid') safeTrack(() => trackJobDone('AP-5', 'CF-FIN-5')); }, t('imprest:toast.updated', 'Updated'));
        }}
        onCancel={close}
      />
      <ConfirmDialog
        open={dialog?.kind === 'count'}
        title={t('imprest:confirm.countTitle', 'Record a cash count')}
        description={<div className="space-y-3">
          <p className="text-sm">{t('imprest:confirm.countBook', 'Expected cash in hand: {{amount}}', { amount: pos ? moneyCents(pos.cash_book) : '' })}</p>
          <TextField label={t('imprest:confirm.counted', 'Counted cash')} inputMode="decimal" value={counted} onChange={setCounted} />
          <TextArea label={countDiffers ? t('imprest:confirm.noteRequired', 'Note (required: the count differs from the books)') : t('imprest:confirm.note', 'Note (optional)')} value={notes} onChange={setNotes} />
        </div>}
        confirmLabel={t('imprest:actions.recordCount', 'Record count')}
        confirmDisabled={!countValid}
        loading={recordCount.isPending}
        error={dialogError}
        onConfirm={() => void run(() => recordCount.mutateAsync({ floatId: flt.id, counted: countedParsed as number, ...(notes.trim() ? { note: notes.trim() } : {}) }), t('imprest:toast.counted', 'Count recorded'))}
        onCancel={close}
      />
    </RecordShell>
    </RequesterRoutesScope>
  );
};
export default ImprestFloatDetail;
