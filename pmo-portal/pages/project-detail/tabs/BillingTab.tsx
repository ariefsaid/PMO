import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Figure as MoneyFigure } from '@/src/components/blocks/figures';
import { QueryClientContext } from '@tanstack/react-query';
import { claimBillingTraceQuery, useStagesIncompleteReason } from '@/src/hooks/useBillingStages';
import { queryClient as fallbackQueryClient } from '@/src/lib/queryClient';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { Drawer } from '@/src/components/templates/Drawer';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { currencySymbol, formatCurrency, formatDay, formatNumber, formatNumberExact, formatNumberMax2, formatUtcMonthYear } from '@/src/lib/format';
import { claimNet, milli, percentOfLot, remainingQuantity, summarizeBilling } from '@/src/lib/progressBilling';
import { ClaimRaiseFigures } from '../ClaimRaiseFigures';
import type {
  BoqItemInput, BoqItemRow, ProgressAssessmentInput, ProgressClaimInput, ProgressClaimWithInvoice,
} from '@/src/lib/db/progressBilling';
import { useBoqItems, useProgressBillingMutations, useProjectBilling, useProjectClaims } from '@/src/hooks/useProgressBilling';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useLatestRead } from '@/src/hooks/useLatestRead';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useProjectWorkOrderLines } from '@/src/hooks/useWorkOrderAcceptances';
import { useDocuments } from '@/src/hooks/useDocuments';
import { useErpItemOptions } from '@/src/hooks/useErpItemOptions';
import { ImportButton, ImportWizard } from '@/src/components/import';
import { makeContractLineImportDescriptor } from '@/src/lib/import';
import BoqItemFormModal from '../BoqItemFormModal';
import BoqAreaRates from '../BoqAreaRates';
import BoqDisciplinePicker from '../BoqDisciplinePicker';
import RateCatalogue from '../RateCatalogue';
import MaterialAllowanceModal from '../MaterialAllowanceModal';
import ProgressAssessmentModal from '../ProgressAssessmentModal';
import ProgressClaimModalForOrg from '../ProgressClaimModalForOrg';
import ClaimEvidenceModal from '../ClaimEvidenceModal';
import { ClaimEvidenceList } from './ClaimEvidenceList';
import { ClaimBillingStages } from './ClaimBillingStages';
import { ClaimOverdueMarker } from './ClaimOverdueMarker';
import { BillingReconciliation } from './BillingReconciliation';
import { BillingTermsModal } from './BillingTermsModal';
import ProjectBillingStart from '../ProjectBillingStart';
import TimeAndMaterials from '../TimeAndMaterials';
import { useRevenueMode } from '@/src/hooks/useRevenueMode';
import { useInvoiceTmClaimNative } from '@/src/hooks/useTimeAndMaterials';
import { useRevenueRouteReady } from '@/src/hooks/useOwnershipCacheSync';
import { repositories } from '@/src/lib/repositories';
import type { PricingChoice } from '../RatePicker';

import { ContractLineSearch, MatchedCode, MatchedText, type ContractLineSearchView } from '../ContractLineSearch';
import { DataTable, type Column } from '@/src/components/templates/table';
import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';
/**
 * The project's Billing tab (#766). Three things on one page, kept visibly apart (DD-PBL-2):
 *   • the PM's ASSESSMENT of progress ("Record progress") — operational, never an invoice;
 *   • the bill of quantities both are measured against;
 *   • Finance's BILLING CLAIMS — evidence first, then one ERP invoice each.
 * Figures come from get_project_billing and are derived with the management pack's helpers (DD-PBL-9).
 * ⚑ Nothing ERP-bound or destructive writes on one click; the server is the authority on every rule.
 */
export interface BillingTabProps {
  projectId: string;
  currency: string;
  /** The project's client — the invoice customer. No client, no billing buttons. */
  clientId: string | null;
  /** Decides who may record progress (#765's rule). */
  projectManagerId: string | null;
  /** Keep contract line tools available while the contract cascade owns the reading surface:
   *  `contract-tools` = the contract card's actions and their overlays; `contract-time-materials` = the
   *  time-and-materials block, rendered as its own panel lower on the Contract tab. */
  mode?: 'full' | 'contract-tools' | 'contract-time-materials';
}

/** A lump-sum line is one lot: its progress is a fraction (0.4) shown as a percent (40%). */

const BOQ_SEARCH_FIELDS = { code: (row: BoqItemRow) => row.item_code ?? '', text: (row: BoqItemRow) => row.description ?? '' };

const Figure: React.FC<{ testId: string; label: string; value: string; note?: string; source: string }> = ({ testId, label, value, note, source }) => (
  <div>
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd className="cursor-help" data-testid={testId}><Tooltip content={source}><MoneyFigure>{value}</MoneyFigure></Tooltip></dd>
    {note && <dd className="text-sm text-muted-foreground">{note}</dd>}
  </div>
);

const SourcedFigure: React.FC<{ label: string; value: string; detail: string }> = ({ label, value, detail }) => (
  <div>
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd className="cursor-help"><Tooltip content={detail}><MoneyFigure>{value}</MoneyFigure></Tooltip></dd>
  </div>
);

const BillingTab: React.FC<BillingTabProps> = ({ projectId, currency, clientId, projectManagerId, mode = 'full' }) => {
  const { t } = useTranslation('project');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const may = usePermission();
  const { currentUser } = useAuth();
  const { realRole, effectiveRole } = useEffectiveRole();
  // #2088: the progress dialog's default month is the ORGANIZATION's current month, not the
  // viewer device's — a month-end entry at 03:00 on the 1st (UTC+7) belongs to the new month.
  const orgToday = useOrgToday();
  const { toast } = useToast();
  const erp = useErpItemOptions('sales');
  const revenueMode = useRevenueMode();
  const revenueRouteReady = useRevenueRouteReady(revenueMode);
  const billing = useProjectBilling(projectId);
  const boq = useBoqItems(projectId);
  const workOrders = useProjectWorkOrders(projectId);
  const mutations = useProgressBillingMutations(projectId);
  const invoiceTmClaimNative = useInvoiceTmClaimNative();

  // `undefined` = closed · `null` = add a line · a row = edit it.
  const [boqFormFor, setBoqFormFor] = useState<BoqItemRow | null | undefined>(undefined);
  useEffect(() => { if (boqFormFor !== undefined) safeTrack(() => trackJobStarted('CF-FIN-2')); }, [boqFormFor]);
  const [boqDetailFor, setBoqDetailFor] = useState<BoqItemRow | null>(null);
  const [claimDetailFor, setClaimDetailFor] = useState<ProgressClaimWithInvoice | null>(null);
  const [deleteFor, setDeleteFor] = useState<BoqItemRow | null>(null);
  const [allowanceFor, setAllowanceFor] = useState<BoqItemRow | null>(null);
  // #1512 S5: planned material per work item - Finance rank and above, or this project's own PM (PQ-7; RLS decides).
  const canSetAllowance = may('edit', 'materialAllowance', { currentUserId: currentUser?.id, record: { project_manager_id: projectManagerId, viewOnly: realRole !== effectiveRole } });
  const [claimFormOpen, setClaimFormOpen] = useState(false);
  // PM-7 start: the new claim form opens.
  useEffect(() => { if (claimFormOpen) safeTrack(() => trackJobStarted('PM-7')); }, [claimFormOpen]);
  const [termsOpen, setTermsOpen] = useState(false);
  const [assessOpen, setAssessOpen] = useState(false);
  // PM-6 start: the Record progress form opens.
  useEffect(() => { if (assessOpen) safeTrack(() => trackJobStarted('PM-6')); }, [assessOpen]);
  const [contractLinesOpen, setContractLinesOpen] = useState(false);
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [catalogueImportOpen, setCatalogueImportOpen] = useState(false);
  // One overlay at a time (#1278 round B): the import wizard needs the width of a dialog, so opening it from the
  // lines drawer closes the drawer first and reopens it, focus back on "Import lines", when the wizard closes.
  // The wizard is hosted here, not in the button, because the button unmounts with the drawer.
  const [importOpen, setImportOpen] = useState(false);
  const reopenLinesAfterImport = useRef(false);
  const focusImportOnReopen = useRef(false);
  const importTriggerRef = useRef<HTMLButtonElement>(null);
  const openImport = useCallback(() => {
    reopenLinesAfterImport.current = contractLinesOpen;
    setContractLinesOpen(false);
    setImportOpen(true);
  }, [contractLinesOpen]);
  const closeImport = (didImport: boolean) => {
    setImportOpen(false);
    if (didImport) { void boq.refetch(); void billing.refetch(); }
    if (reopenLinesAfterImport.current) {
      reopenLinesAfterImport.current = false;
      focusImportOnReopen.current = true;
      setContractLinesOpen(true);
    }
  };
  const [evidenceFor, setEvidenceFor] = useState<string | null>(null);
  // The idempotency key is minted when the confirm opens, so a retry of the same confirm reuses it (ADR-0058).
  const [raiseFor, setRaiseFor] = useState<{ claim: ProgressClaimWithInvoice; idempotencyKey: string } | null>(null);
  useEffect(() => { if (raiseFor) safeTrack(() => trackJobStarted('AR-1', 'CF-FIN-3')); }, [raiseFor]);
  const [withdrawFor, setWithdrawFor] = useState<ProgressClaimWithInvoice | null>(null);

  // Contract tools initially show only buttons. Their supporting lists belong to the opened drawer.
  const toolsDataOpen = mode !== 'contract-tools' || contractLinesOpen || Boolean(searchParams.get('open'));
  const claims = useProjectClaims(toolsDataOpen ? projectId : '');
  const allocations = useProjectWorkOrderLines(toolsDataOpen ? projectId : '');
  // On the Contract tab the register feeds only the claim drawer and the evidence dialog (the time-and-materials view shows neither): read it when one opens.
  const documents = useDocuments(toolsDataOpen ? projectId : '', mode === 'full' || (mode === 'contract-tools' && (Boolean(claimDetailFor) || Boolean(evidenceFor))));
  const boqRows = useMemo(() => boq.data ?? [], [boq.data]);
  const boqImportDescriptor = useMemo(() => makeContractLineImportDescriptor(projectId, t, currency), [projectId, t, currency]);
  const claimRows = useMemo(() => claims.data ?? [], [claims.data]);
  const [catalogueLocations, setCatalogueLocations] = useState<Record<string, string>>({});
  const needsLocations = toolsDataOpen && mode !== 'contract-time-materials' && boqRows.some((row) => row.catalogue_variant_id);
  const readLocations = useCallback(() => repositories.rateCatalogue.listVariants(projectId), [projectId]);
  useLatestRead(needsLocations ? readLocations : null, (answer) => {
    if (answer.status !== 'loading') setCatalogueLocations(answer.status === 'ready' ? Object.fromEntries(answer.data.map((variant) => [variant.id, variant.name])) : {});
  }, boqRows);
  const canViewMoney = may('view', 'salesInvoice');
  const canReadClaims = may('view', 'progressClaim');
  const openRecordId = searchParams.get('open');
  const openRecordType = searchParams.get('openType');
  const prefetchClient = useContext(QueryClientContext) ?? fallbackQueryClient;
  const orgId = currentUser?.org_id;
  useEffect(() => {
    if (openRecordType !== 'billingClaim' || !openRecordId || !canReadClaims || !orgId || !projectId) return;
    // The tab also opens claims in place. Share the route query so both entry points reuse the same read.
    void prefetchClient.prefetchQuery(claimBillingTraceQuery(orgId, openRecordId, projectId));
  }, [openRecordType, openRecordId, canReadClaims, orgId, projectId, prefetchClient]);
  // The record that was asked for last. The address shows it a moment later, and a quick Escape must not wait for that.
  const askedRecord = useRef<string | null>(null);
  useEffect(() => { askedRecord.current = openRecordId; }, [openRecordId]);
  const setOpenRecord = (id: string, type: 'billingBoq' | 'billingClaim') => {
    askedRecord.current = id;
    const next = new URLSearchParams(searchParams);
    next.set('open', id);
    next.set('openType', type);
    setSearchParams(next);
    // The address follows a close a moment later. Reopening the same record in that moment never changes
    // openRecordId, so the effect below does not run: open the drawer here too.
    if (type === 'billingBoq') setBoqDetailFor(boqRows.find((row) => row.id === id) ?? null);
    else setClaimDetailFor(claimRows.find((row) => row.id === id) ?? null);
  };
  const closeRecord = (id: string, type: 'billingBoq' | 'billingClaim') => {
    if (askedRecord.current === id) {
      askedRecord.current = null;
      const next = new URLSearchParams(searchParams);
      next.delete('open');
      next.delete('openType');
      setSearchParams(next, { replace: true });
    }
    if (type === 'billingBoq') setBoqDetailFor(null);
    else setClaimDetailFor(null);
  };
  useEffect(() => {
    if (openRecordType === 'billingBoq') {
      setBoqDetailFor(boqRows.find((row) => row.id === openRecordId) ?? null);
      setClaimDetailFor(null);
    } else if (openRecordType === 'billingClaim' && canReadClaims) {
      setClaimDetailFor(claimRows.find((row) => row.id === openRecordId) ?? null);
      setBoqDetailFor(null);
    } else {
      setBoqDetailFor(null);
      setClaimDetailFor(null);
    }
  }, [openRecordId, openRecordType, boqRows, claimRows, canReadClaims]);
  const summary = billing.data ? summarizeBilling(billing.data) : null;
  const excl = t('projectDetail.billing.summary.exclTax', 'excl. tax');
  // C5: no padded .00, but a real fraction is money and is never rounded away. In-page figures are bare (the
  // heading names currency + basis once, C6); drawers and confirmations, which have no such heading, keep the currency.
  const money = (value: number) => formatNumberMax2(value);
  const cents = (value: number | string) => formatCurrency(Number(value), currency);
  const monthLabel = (iso: string) => formatUtcMonthYear(new Date(`${iso}T00:00:00Z`));

  // A claim's scope comes from the allocations: until they are loaded no scope is offered (never a guessed one).
  const claimScopeReady = !allocations.isPending && !allocations.isError;
  // No ERP owns revenue: a claim is made, evidenced, withdrawn and invoiced in PMO by whoever may raise a customer invoice.
  const nativeBilling = revenueMode === 'native' && revenueRouteReady && may('create', 'salesInvoice');
  const canBill = may('create', 'progressClaim') && (erp.connected || nativeBilling) && clientId !== null && claimScopeReady;
  // #1817: a confirmed T&M claim is invoiced in PMO the same way (it needs no contract-line scope).
  const canBillNative = nativeBilling && clientId !== null;
  const claimSources = [
    { query: boq, name: t('projectDetail.billing.sources.boq', 'contract lines') },
    { query: billing, name: t('projectDetail.billing.sources.billing', 'billing figures') },
    { query: claims, name: t('projectDetail.billing.sources.claims', 'claims') },
    { query: workOrders, name: t('projectDetail.billing.sources.orders', 'customer orders') },
    { query: allocations, name: t('projectDetail.billing.sources.allocations', 'order allocations') },
  ];
  const canStartInvoice = may('create', 'salesInvoice') && revenueRouteReady && clientId !== null;
  const canAssess = may('edit', 'projectProgress', { currentUserId: currentUser?.id, record: { project_manager_id: projectManagerId } });
  const liveDownPayment = claimRows.some((c) => c.kind === 'down_payment' && !c.withdrawn_at && c.invoice?.status !== 'Cancelled');

  // FR-BST-020: a claim with an open billing stage cannot be invoiced (the database refuses); say so instead of offering it.
  const stagesOpen = (claim: { open_stage_count?: number }) => (claim.open_stage_count ?? 0) > 0;
  const stagesOpenReason = t('projectDetail.billing.claims.errors.stagesIncomplete', 'Complete every billing stage of this claim before raising its invoice.');

  const stagesIncompleteReason = useStagesIncompleteReason(projectId);
  const fail = (err: unknown, headlineOverrides?: Record<string, string>) => {
    const { headline, detail } = classifyMutationError(err, headlineOverrides);
    toast(headline, detail, 'warning');
  };

  const saveBoq = async (input: BoqItemInput, pricing?: PricingChoice) => {
    if (pricing) {
      await mutations.savePricedBoq.mutateAsync({ id: boqFormFor?.id ?? null, input, itemId: pricing.itemId, variantId: pricing.variantId, asOf: pricing.asOf });
      safeTrack(() => trackJobDone('CF-FIN-2'));
    } else if (boqFormFor) await mutations.updateBoq.mutateAsync({ id: boqFormFor.id, input: boqFormFor.catalogue_item_id ? { ...input, clearCatalogue: true } : input });
    else await mutations.createBoq.mutateAsync(input);
    toast(t('projectDetail.billing.boq.toast.saved', 'Bill of quantities line saved'), input.itemCode, 'success');
    setBoqFormFor(undefined);
  };
  const saveAssessment = async (input: Omit<ProgressAssessmentInput, 'projectId'>) => {
    const pct = await mutations.recordAssessment.mutateAsync(input);
    toast(t('projectDetail.billing.assessment.toast.saved', 'Progress recorded: {{pct}}% complete', { pct: formatNumberExact(Number(pct)) }), undefined, 'success');
    setAssessOpen(false);
  };
  const saveClaim = async (input: Omit<ProgressClaimInput, 'projectId'>) => {
    const id = await mutations.createClaim.mutateAsync(input);
    toast(t('projectDetail.billing.claims.toast.created', 'Billing claim created'), undefined, 'success');
    setClaimFormOpen(false);
    if (typeof id === 'string') setEvidenceFor(id); // the next step is always the evidence (DD-PBL-7)
  };
  const attachEvidence = async (documentId: string) => {
    if (!evidenceFor) return;
    await mutations.attachEvidence.mutateAsync({ claimId: evidenceFor, documentId });

  };
  const runRaise = async () => {
    if (!raiseFor || !clientId) return;
    const { claim, idempotencyKey } = raiseFor;
    try {
      if (nativeBilling) {
        if (claim.kind === 'time_materials') await invoiceTmClaimNative.mutateAsync(claim.id);
        else await mutations.raiseNativeInvoice.mutateAsync(claim.id);
        toast(t('projectDetail.billing.claims.toast.raisedNative', 'Invoice drafted in PMO'), undefined, 'success');
      } else {
        await mutations.raiseInvoice.mutateAsync({ claimId: claim.id, customerId: clientId, intent: { id: claim.id, idempotencyKey } });
        toast(t('projectDetail.billing.claims.toast.raised', 'Invoice raised in the ERP'), undefined, 'success');
      }
      safeTrack(() => trackJobDone('AR-1', 'CF-FIN-3'));
    } catch (err) {
      const errCode = (err as { code?: string } | null)?.code;
      // #3151: name the stages the invoice waits for, in the screen's language; the server's English sentence is never shown.
      if (errCode === 'billing-stages-incomplete') {
        toast(await stagesIncompleteReason(claim.id), undefined, 'warning');
        return;
      }
      // F5: the server refuses a VAT project with no rate. Say which fact is missing and the
      // project action that holds it, in the user's language; the English backend detail stays hidden.
      if (errCode === 'vat-rate-missing') {
        toast(
          t('projectDetail.billing.claims.errors.vatRateMissing', 'VAT rate not set'),
          t('projectDetail.billing.claims.errors.vatRateMissingDetail', 'This project is subject to VAT but has no VAT rate. Set the rate with Change contract value on the project.'),
          'warning',
        );
        return;
      }
      // 55000 is the database's own refusal to raise a WITHDRAWN claim's invoice (0250's fence,
      // carried by dispatchClient as AppError code). The generic headline says nothing about the
      // one situation this confirm can hit — name it in the user's language (BW001's precedent,
      // InvoiceWorkOrderModal).
      fail(err, {
        '55000': t('projectDetail.billing.claims.errors.claimWithdrawn', "This claim was withdrawn. Its invoice can't be raised."),
        'claim-already-invoiced': t('projectDetail.billing.claims.errors.alreadyInvoiced', 'This claim already has an invoice.'),
        'no-client': t('projectDetail.billing.claims.errors.noClient', 'This project has no client to invoice. Set the client on the project first.'),
        'claim-total-mismatch': t('projectDetail.billing.claims.errors.totalMismatch', "This claim's lines do not add up to its total. Withdraw it and assemble it again."),
        'claim-erp-raise-in-flight': t('projectDetail.billing.claims.errors.erpRaiseInFlight', 'An invoice for this claim is still being raised in the ERP. Wait for it to finish.'),
        'invoice-total-invalid': t('projectDetail.billing.claims.errors.invoiceTotalInvalid', "This claim's net is zero, so there is nothing to invoice. Withdraw it."),
      });
    } finally {
      setRaiseFor(null);
    }
  };
  const runWithdraw = async () => {
    if (!withdrawFor) return;
    try {
      await mutations.withdrawClaim.mutateAsync(withdrawFor.id);
      toast(t('projectDetail.billing.claims.toast.withdrawn', 'Claim withdrawn'), undefined, 'success');
    } catch (err) {
      fail(err);
    } finally {
      setWithdrawFor(null);
    }
  };
  const runDelete = async () => {
    if (!deleteFor) return;
    try {
      await mutations.deleteBoq.mutateAsync(deleteFor.id);
      toast(t('projectDetail.billing.boq.toast.deleted', 'Bill of quantities line deleted'), deleteFor.item_code, 'success');
    } catch (err) {
      fail(err);
    } finally {
      setDeleteFor(null);
    }
  };

  // Contract-quantity facts exist per BoQ line once the project has lines; until the summary loads (or if it
  // fails) the cells say "—" — a quantity is never shown as zero because it is unknown.
  const lineFactsById = new Map((summary?.contractLines ?? []).map((line) => [line.boqItemId, line] as const));
  const hasLines = summary ? summary.contractLines.length > 0 : boqRows.length > 0;
  const quantityText = (row: BoqItemRow, quantity: number): string =>
    row.earning_basis === 'lump_sum' ? percentOfLot(quantity) : `${formatNumberExact(quantity)} ${row.unit}`;
  const lineProject = Boolean(summary && summary.contractLines.length > 0);

  const boqColumns: Column<BoqItemRow>[] = [
    // Round B (#1278): explicit widths for the three columns the lines drawer shows before it scrolls, so Contract
    // and Rate are never squeezed and a quantity with its unit stays on one line.
    { key: 'item', header: t('projectDetail.billing.boq.column.item', 'Item'), size: 176, cell: (row) => (
      <div className="flex flex-col">
        <span className="font-semibold"><MatchedCode value={row.item_code} /></span>
        <span className="text-sm font-normal text-muted-foreground"><MatchedText value={row.description} /></span>
      </div>
    ) },
    { key: 'quantity', header: t('projectDetail.billing.boq.column.quantity', 'Contract'), align: 'num', size: 120,
      cell: (row) => <Tooltip content={t('projectDetail.billing.boq.source.contract', 'Source: priced contract line quantity and unit.')}><span className="cursor-help whitespace-nowrap tabular">{row.earning_basis === 'lump_sum'
        ? t('projectTabs:contractQuantities.billing.boq.lumpSum', 'Lump sum')
        : `${formatNumberExact(Number(row.quantity))} ${row.unit}`}</span></Tooltip> },
    ...(canViewMoney ? [{ key: 'rate', header: t('projectDetail.billing.boq.column.rateWithCurrency', 'Rate ({{code}})', { code: currency }), align: 'num' as const, size: 176,
      // Round A items 1+7 (#1278): a unit rate shows its EXACT value (2.5 stays 2.5, a whole rate stays whole) —
      // never rounded to the currency's display decimals — and carries no currency symbol: the header names it once.
      cell: (row: BoqItemRow) => <span className="tabular">{formatNumberExact(Number(row.rate))}{row.catalogue_priced_as_of && <span className="block text-sm text-muted-foreground">{catalogueLocations[row.catalogue_variant_id ?? ''] ?? t('rateCatalogue.sourceUnavailable', 'Location unavailable')} · {formatDay(row.catalogue_priced_as_of)}</span>}</span> }] : []),
    ...(hasLines ? [
      { key: 'ordered', header: t('projectTabs:contractQuantities.billing.boq.column.ordered', 'Ordered'), align: 'num' as const, cell: (row: BoqItemRow) => {
        const f = lineFactsById.get(row.id);
        return <Tooltip content={t('projectDetail.billing.boq.source.ordered', 'Source: quantities allocated to customer orders.')}><span className="cursor-help tabular" data-testid={`boq-ordered-${row.id}`}>{f ? quantityText(row, f.orderedQuantity) : '—'}</span></Tooltip>;
      } },
      { key: 'balance', header: t('projectTabs:contractQuantities.billing.boq.column.balance', 'Not yet ordered'), align: 'num' as const, cell: (row: BoqItemRow) => {
        const f = lineFactsById.get(row.id);
        return (
          <Tooltip content={t('projectDetail.billing.boq.source.balance', 'Computed as contract quantity less ordered quantity.')}><span className="cursor-help tabular" data-testid={`boq-balance-${row.id}`}>
            {f ? quantityText(row, f.contractBalance) : '—'}
            {f && f.contractBalance < 0 && (
              <span className="ml-1 block text-sm text-destructive-text">
                {t('projectTabs:contractQuantities.billing.boq.overOrdered', 'Over-ordered by {{qty}}', { qty: quantityText(row, -f.contractBalance) })}
              </span>
            )}
          </span></Tooltip>
        );
      } },
      { key: 'accepted', header: t('projectTabs:contractQuantities.billing.boq.column.accepted', 'Accepted (BAST)'), align: 'num' as const, cell: (row: BoqItemRow) => {
        const f = lineFactsById.get(row.id);
        return (
          <Tooltip content={t('projectDetail.billing.boq.source.accepted', 'Source: quantities on confirmed BASTs.')}><span className="cursor-help tabular" data-testid={`boq-accepted-${row.id}`}>
            {f ? quantityText(row, f.acceptedQuantity) : '—'}
            {f && milli(f.acceptedQuantity) > milli(f.orderedQuantity) && (
              <span className="ml-1 block text-sm text-destructive-text">{t('projectTabs:contractQuantities.billing.boq.overMeasured', 'More than ordered')}</span>
            )}
          </span></Tooltip>
        );
      } },
    ] : []),
    { key: 'assessed', header: t('projectDetail.billing.boq.column.assessed', 'Assessed'), align: 'num', cell: (row) => {
      const assessed = summary?.assessedByBoqItem[row.id];
      return (
        <Tooltip content={t('projectDetail.billing.boq.source.assessed', 'Source: latest recorded progress assessment for this line.')}><span className="cursor-help tabular" data-testid={`boq-assessed-${row.id}`}>
          {assessed === undefined ? '—' : row.earning_basis === 'lump_sum' ? percentOfLot(assessed) : formatNumberExact(assessed)}
        </span></Tooltip>
      );
    } },
    ...(hasLines ? [
      { key: 'earned', header: t('projectTabs:contractQuantities.billing.boq.column.earned', 'Earned'), align: 'num' as const, cell: (row: BoqItemRow) => {
        const f = lineFactsById.get(row.id);
        return (
          <Tooltip content={t('projectDetail.billing.boq.source.earned', 'Source: earned quantity from project billing facts.')}><span className="cursor-help tabular" data-testid={`boq-earned-${row.id}`}>
            {f ? (row.earning_basis === 'lump_sum' ? percentOfLot(f.earnedQuantity) : quantityText(row, f.earnedQuantity)) : '—'}
          </span></Tooltip>
        );
      } },
    ] : []),
    { key: 'claimed', header: t('projectDetail.billing.boq.column.claimed', 'Claimed'), align: 'num', cell: (row) => (
      <Tooltip content={t('projectDetail.billing.boq.source.claimed', 'Source: quantities on live progress claims.')}><span className="cursor-help tabular" data-testid={`boq-claimed-${row.id}`}>
        {summary ? (row.earning_basis === 'lump_sum' ? percentOfLot(summary.claimedByBoqItem[row.id] ?? 0) : formatNumberExact(summary.claimedByBoqItem[row.id] ?? 0)) : '—'}
      </span></Tooltip>
    ) },
    { key: 'remaining', header: t('projectDetail.billing.boq.column.remaining', 'Left to claim'), align: 'num', cell: (row) => {
      if (!summary) return <Tooltip content={t('projectDetail.billing.boq.source.remaining', 'Computed as contract quantity less quantities claimed.')}><span data-testid={`boq-remaining-${row.id}`}>—</span></Tooltip>;
      const left = remainingQuantity(Number(row.quantity), summary.claimedByBoqItem[row.id] ?? 0);
      return (
        <Tooltip content={t('projectDetail.billing.boq.source.remaining', 'Computed as contract quantity less quantities claimed.')}><span className="cursor-help tabular" data-testid={`boq-remaining-${row.id}`}>
          {row.earning_basis === 'lump_sum' ? percentOfLot(left) : formatNumberExact(left)}
          {left < 0 && <span className="ml-1 text-sm text-destructive-text">{t('projectDetail.billing.boq.overClaimed', 'Over-claimed')}</span>}
        </span></Tooltip>
      );
    } },
    { key: 'actions', header: t('projectDetail.billing.boq.column.actions', 'Actions'), cell: (row) => (
      <div className="flex gap-1.5">
        {may('edit', 'boqItem') && (
          <Button variant="ghost" size="sm" onClick={() => setBoqFormFor(row)}>{t('projectDetail.billing.boq.edit', 'Edit')}</Button>
        )}
        {canSetAllowance && (
          <Button variant="ghost" size="sm" onClick={() => setAllowanceFor(row)}>{t('stock:allowance.action')}</Button>
        )}
        {may('delete', 'boqItem') && (
          <Button variant="ghost" size="sm" className="text-destructive-text hover:bg-destructive/10 hover:text-destructive-text"
            onClick={() => setDeleteFor(row)}>{t('projectDetail.billing.boq.delete', 'Delete')}</Button>
        )}
      </div>
    ) },
  ];

  // #3887: the panel shows five figures (Item, Contract, Rate, Ordered, Not yet ordered) in 840 px. The other columns
  // start hidden behind the column chooser and Edit, Allowance and Delete live in the row menu. The page table keeps all.
  const PANEL_WIDTHS: Record<string, number | undefined> = { item: undefined, quantity: 128, rate: 152, ordered: 120, balance: 136 };
  const boqPanelColumns: Column<BoqItemRow>[] = boqColumns.filter((col) => col.key !== 'actions').map((col) =>
    col.key in PANEL_WIDTHS ? { ...col, size: PANEL_WIDTHS[col.key] } : { ...col, defaultHidden: true });

  const claimColumns: Column<ProgressClaimWithInvoice>[] = [
    { key: 'claim', header: t('projectDetail.billing.claims.column.claim', 'Claim'), cell: (c) => (
      <>
        <span>{c.kind === 'down_payment'
          ? t('projectDetail.billing.claims.kind.downPayment', 'Down payment')
          : c.kind === 'time_materials'
            ? t('timeAndMaterials:title', 'Time and materials')
            : t('projectDetail.billing.claims.kind.progress', 'Progress')}</span>
        {c.kind === 'progress' && !c.withdrawn_at && !c.invoice && <ClaimOverdueMarker claimId={c.id} projectId={projectId} />}
      </>
    ) },
    { key: 'gross', header: t('projectDetail.billing.claims.column.claimedLabel', 'Claimed'), align: 'num',
      cell: (c) => <Tooltip content={t('projectDetail.billing.claims.source.gross', 'Source: the progress claim gross amount, copied from accepted quantities and contract rates.') }><span className="cursor-help tabular">{cents(c.gross_amount)}</span></Tooltip> },
    { key: 'recovery', header: t('projectDetail.billing.claims.column.recoveryLong', 'Down payment recovered'), align: 'num',
      cell: (c) => <Tooltip content={t('projectDetail.billing.claims.source.recovery', 'Source: the down-payment amount recovered on this claim.') }><span className="cursor-help tabular">{cents(c.dp_recovery_amount)}</span></Tooltip> },
    { key: 'net', header: t('projectDetail.billing.claims.column.net', 'Net'), align: 'num',
      cell: (c) => <Tooltip content={t('projectDetail.billing.claims.source.net', 'Computed as gross less down-payment recovery.') }><span className="cursor-help tabular">{cents(claimNet(Number(c.gross_amount), Number(c.dp_recovery_amount)))}</span></Tooltip> },
    { key: 'invoice', header: t('projectDetail.billing.claims.column.invoice', 'Invoice'), cell: (c) => {
      const label = c.withdrawn_at
        ? t('projectDetail.billing.claims.withdrawn', 'Withdrawn')
        : c.invoice
          ? `${c.invoice.si_number ?? ''} · ${c.invoice.status === 'Unpaid' ? t('projectDetail.billing.claims.status.unpaid', 'Unpaid') : c.invoice.status}`
          : t('projectDetail.billing.claims.notRaised', 'Not raised');
      const variant = c.withdrawn_at ? 'lost' : c.invoice?.status === 'Paid' ? 'won' : c.invoice?.status === 'Unpaid' || c.invoice?.status === 'Submitted' ? 'warn' : 'neutral';
      return <Tooltip content={t('projectDetail.billing.claims.source.invoice', 'Source: invoice status linked to this claim.') }><span className="cursor-help"><StatusPill variant={variant}>{label}</StatusPill></span></Tooltip>;
    } },
    { key: 'evidence', header: t('projectDetail.billing.claims.column.evidence', 'Evidence'), align: 'num',
      cell: (c) => <Tooltip content={t('projectDetail.billing.claims.source.evidence', 'Source: linked evidence documents on the claim.') }><span className="cursor-help tabular" data-testid={`claim-evidence-${c.id}`}>{formatNumber(c.evidence.length)}</span></Tooltip> },
    { key: 'actions', header: t('projectDetail.billing.claims.column.actions', 'Actions'), cell: (c) => {
      const open = !c.withdrawn_at && !c.invoice;
      return (
        <div className="flex flex-wrap items-center gap-1.5" data-testid={`claim-actions-${c.id}`}>
          {open && canBill && (
            <Button variant="outline" size="sm" onClick={() => setEvidenceFor(c.id)}>
              {t('projectDetail.billing.claims.attachEvidence', 'Attach evidence')}
            </Button>
          )}
          {open && canBill && (stagesOpen(c) ? (
            <span className="text-sm text-muted-foreground">{stagesOpenReason}</span>
          ) : c.evidence.length > 0 ? (
            <Button variant="outline" size="sm" onClick={() => setRaiseFor({ claim: c, idempotencyKey: crypto.randomUUID() })}>
              {t('projectDetail.billing.claims.raise', 'Raise invoice')}
            </Button>
          ) : (
            <span className="text-sm text-muted-foreground">
              {t('projectDetail.billing.claims.evidenceNeeded', 'Attach evidence before raising')}
            </span>
          ))}
          {open && canBill && (
            <Button variant="ghost" size="sm" className="text-destructive-text hover:bg-destructive/10 hover:text-destructive-text"
              onClick={() => setWithdrawFor(c)}>{t('projectDetail.billing.claims.withdraw', 'Withdraw')}</Button>
          )}
        </div>
      );
    } },
  ];

  // No BoQ and no claims (both loaded): quantity billing is not in use — fold it away (SUB-B).
  const quantityEmpty = !boq.isPending && !boq.isError && boqRows.length === 0
    && !claims.isPending && !claims.isError && claimRows.length === 0;
  const evidenceClaim = claimRows.find((c) => c.id === evidenceFor);

  const boqActions = (
    <>
      {mode === 'full' && canAssess && boqRows.length > 0 && (
        <Button variant="outline" size="sm" onClick={() => setAssessOpen(true)}>
          {t('projectDetail.billing.assessment.record', 'Record progress')}
        </Button>
      )}
      {/* #1278: ImportButton is itself gated on can('create','boqItem'); RLS stays the authority. */}
      <ImportButton entity="boqItem" descriptor={boqImportDescriptor} label={t('projectDetail.billing.boq.import', 'Import lines')}
        onOpen={openImport} triggerRef={importTriggerRef} />
      {may('create', 'boqItem') && (
        <Button variant="primary" size="sm" onClick={() => setBoqFormFor(null)}>{t('projectDetail.billing.boq.add', 'Add line')}</Button>
      )}
    </>
  );

  const boqTable = (view: ContractLineSearchView<BoqItemRow>, panel = false) => (
        <DataTable<BoqItemRow>
          embedded
          rows={view.rows}
          columns={panel ? boqPanelColumns : boqColumns}
          showColumnChooser={panel || undefined}
          cardMenuCorner={panel || undefined}
          cardBelow={panel ? 760 : undefined}
          rowKey={(row) => row.id}
          state={boq.isPending ? 'loading' : boq.isError ? 'error' : boqRows.length === 0 || view.noMatch ? 'empty' : undefined}
          filteredEmpty={boqRows.length > 0 ? view.filteredEmpty : undefined}
          emptyTitle={t('projectDetail.billing.boq.empty', 'No bill of quantities yet')}
          emptySub={t('projectDetail.billing.boq.emptySub', "Add the contract's priced lines to assess progress and bill by quantity.")}
          errorTitle={t('projectDetail.billing.boq.error', 'The bill of quantities could not be loaded.')}
          errorSub={t('projectDetail.billing.boq.errorSub', 'Retry, or reopen the project.')}
          onRetry={() => boq.refetch()}
          rowLabel={(row) => t('projectDetail.billing.boq.openLine', 'Open {{item}} contract line', { item: `${row.item_code} — ${row.description}` })}
          onActivate={(row) => setOpenRecord(row.id, 'billingBoq')}
          rowMenu={(row) => [
            ...(may('edit', 'boqItem') ? [{ label: t('projectDetail.billing.boq.edit', 'Edit'), onClick: () => setBoqFormFor(row) }] : []),
            ...(panel && canSetAllowance ? [{ label: t('stock:allowance.action'), onClick: () => setAllowanceFor(row) }] : []),
            ...(may('delete', 'boqItem') ? [{ label: t('projectDetail.billing.boq.delete', 'Delete'), danger: true, onClick: () => setDeleteFor(row) }] : []),
          ]}
        tableId={panel ? 'project-detail-tabs-billingtab-1-panel-table' : 'project-detail-tabs-billingtab-1-table'}
        {...view.paging} />
  );

  const boqCard = (
    <ContractLineSearch rows={boqRows} fields={BOQ_SEARCH_FIELDS}>
      {(view) => (
        <Card>
          <CardHead level={2} className="text-base" actions={<>{view.control}{boqActions}</>}>
            {t('projectDetail.billing.boq.title', 'Bill of quantities')}
          </CardHead>
          {view.count && <div className="px-3 pb-2">{view.count}</div>}
          <CardPad flush>{boqTable(view)}</CardPad>
        </Card>
      )}
    </ContractLineSearch>
  );

  // In the drawer the drawer's own title already says "Bill of quantities": no second heading, so the search and the
  // actions sit on one row above the table (the search wraps onto its own line when narrow).
  const boqDrawerBody = (
    <ContractLineSearch rows={boqRows} fields={BOQ_SEARCH_FIELDS}>
      {(view) => (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {view.control}
            <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 max-md:w-full max-md:[&>*]:flex-1">{boqActions}</div>
          </div>
          {view.count}
          <Card><CardPad flush>{boqTable(view, true)}</CardPad></Card>
        </div>
      )}
    </ContractLineSearch>
  );

  const boqDetailDrawer = boqDetailFor && (() => {
    const item = boqDetailFor;
    const fact = lineFactsById.get(item.id);
    return <Drawer open width="lg" title={item.description} subtitle={`${item.item_code} · ${item.unit}`}
      status={<StatusPill variant="neutral">{t('projectDetail.billing.boq.lineStatus', 'Contract line')}</StatusPill>}
      onClose={() => closeRecord(item.id, 'billingBoq')}
      headerActions={<div className="flex flex-wrap items-center gap-2">
        {may('edit', 'boqItem') && <Button variant="outline" size="sm" onClick={() => { closeRecord(item.id, 'billingBoq'); setBoqFormFor(item); }}>{t('projectDetail.billing.boq.edit', 'Edit')}</Button>}
      <Link className={buttonClasses('outline', 'sm')} to={`/projects/${encodeURIComponent(projectId)}/billing`} onClick={() => closeRecord(item.id, 'billingBoq')}>{t('projectDetail.drawer.openFullPage', 'Open full page')}</Link>
      </div>}>
      <dl className="grid grid-cols-2 gap-4 p-4 text-sm">
        <SourcedFigure label={t('projectDetail.billing.boq.column.quantity', 'Contract')} value={quantityText(item, Number(item.quantity))} detail={t('projectDetail.billing.boq.source.contract', 'Source: priced contract line quantity and unit.')} />
        {canViewMoney && <SourcedFigure label={t('projectDetail.billing.boq.column.rateWithCurrency', 'Rate ({{code}})', { code: currency })} value={formatNumberExact(Number(item.rate))} detail={t('projectDetail.billing.boq.rateSource', 'Source: the priced contract line rate.')} />}
        {fact && <>
          <SourcedFigure label={t('projectTabs:contractQuantities.billing.boq.column.ordered', 'Ordered')} value={quantityText(item, fact.orderedQuantity)} detail={t('projectDetail.billing.boq.source.ordered', 'Source: quantities allocated to customer orders.')} />
          <SourcedFigure label={t('projectDetail.cascade.colLeftToOrder', 'Left to order')} value={quantityText(item, fact.contractBalance)} detail={t('projectDetail.billing.boq.source.balance', 'Computed as contract quantity less ordered quantity.')} />
          <SourcedFigure label={t('projectTabs:contractQuantities.billing.boq.column.accepted', 'Accepted (BAST)')} value={quantityText(item, fact.acceptedQuantity)} detail={t('projectDetail.billing.boq.source.accepted', 'Source: quantities on confirmed BASTs.')} />
          <SourcedFigure label={t('projectTabs:contractQuantities.billing.boq.column.earned', 'Earned')} value={quantityText(item, fact.earnedQuantity)} detail={t('projectDetail.billing.boq.source.earned', 'Source: earned quantity from project billing facts.')} />
        </>}
        {summary && <>
          <SourcedFigure label={t('projectDetail.billing.boq.column.assessed', 'Assessed')} value={summary.assessedByBoqItem[item.id] === undefined ? '—' : item.earning_basis === 'lump_sum' ? percentOfLot(summary.assessedByBoqItem[item.id]) : formatNumberExact(summary.assessedByBoqItem[item.id])} detail={t('projectDetail.billing.boq.source.assessed', 'Source: latest recorded progress assessment for this line.')} />
          <SourcedFigure label={t('projectDetail.billing.boq.column.claimed', 'Claimed')} value={item.earning_basis === 'lump_sum' ? percentOfLot(summary.claimedByBoqItem[item.id] ?? 0) : formatNumberExact(summary.claimedByBoqItem[item.id] ?? 0)} detail={t('projectDetail.billing.boq.source.claimed', 'Source: quantities on live progress claims.')} />
          <SourcedFigure label={t('projectDetail.billing.boq.column.remaining', 'Left to claim')} value={item.earning_basis === 'lump_sum' ? percentOfLot(remainingQuantity(Number(item.quantity), summary.claimedByBoqItem[item.id] ?? 0)) : formatNumberExact(remainingQuantity(Number(item.quantity), summary.claimedByBoqItem[item.id] ?? 0))} detail={t('projectDetail.billing.boq.source.remaining', 'Computed as contract quantity less quantities claimed.') } />
        </>}
      </dl>
      {fact && <section className="border-t border-border px-4 py-3" aria-labelledby="billing-boq-history">
        <h3 id="billing-boq-history" className="mb-2 text-sm font-semibold">{t('projectDetail.cascade.quantityHistory', 'Quantity history')}</h3>
        {fact.allocations.length === 0 ? <p className="text-sm text-muted-foreground">{t('projectDetail.cascade.noQuantityHistory', 'No customer order quantities yet.')}</p> : <ul className="divide-y divide-border text-sm">
          {fact.allocations.map((allocation) => {
            const order = workOrders.data?.find((candidate) => candidate.id === allocation.workOrderId);
            return <li key={allocation.workOrderId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{order ? <Link className="underline" to={`/work-orders/${order.id}`}>{order.wo_number ?? order.title}</Link> : allocation.workOrderId}</span>
              <Tooltip content={t('projectDetail.cascade.source.lineOrdered', 'Source: quantity allocated to this work order.')}><span className="cursor-help tabular">{quantityText(item, allocation.quantity)}</span></Tooltip>
            </li>;
          })}
        </ul>}
      </section>}
    </Drawer>;
  })();

  const claimsCard = (
    <Card>
      <CardHead
        level={2}
        className="text-base"
        actions={(may('edit', 'billingStage') || (canBill && !canStartInvoice)) && (
          <div className="flex flex-wrap items-center gap-2">
            {may('edit', 'billingStage') && (
              <Button variant="outline" size="sm" onClick={() => setTermsOpen(true)}>{t('projectDetail.billing.terms.title', 'Billing terms')}</Button>
            )}
            {/* #2895: the card's own loading lines and the claim form's per-source states carry the waits — the
                primary action does not hide behind the five source reads (the form submits only once they land). */}
            {canBill && !canStartInvoice && (
              <Button variant="primary" size="sm" onClick={() => setClaimFormOpen(true)}>{t('projectDetail.billing.claims.new', 'New claim')}</Button>
            )}
          </div>
        )}
      >
        {t('projectDetail.billing.claims.billingTitle', 'Billing claims')}
      </CardHead>

      <CardPad flush>
        {claimSources.filter(({ query }) => query.isPending && !query.isError).map(({ name }) => (
          <p key={name} role="status" className="text-sm text-muted-foreground">{t('projectDetail.billing.sources.loading', 'Loading {{source}}…', { source: name })}</p>
        ))}
        {claimSources.filter(({ query }) => query.isError).map(({ query, name }) => (
          <ListState key={name} variant="error" title={t('projectDetail.billing.sources.error', "Couldn't load {{source}}", { source: name })} onRetry={() => void query.refetch()} />
        ))}

        <DataTable<ProgressClaimWithInvoice>
          embedded
          rows={claimRows}
          columns={claimColumns}
          rowKey={(row) => row.id}
          state={claims.isPending ? 'loading' : claims.isError ? 'error' : claimRows.length === 0 ? 'empty' : undefined}
          emptyTitle={t('projectDetail.billing.claims.empty', 'No billing claims yet')}
          errorTitle={t('projectDetail.billing.claims.error', 'The billing claims could not be loaded.')}
          errorSub={t('projectDetail.billing.claims.errorSub', 'Retry, or reopen the project.')}
          onRetry={() => claims.refetch()}
          rowLabel={(claim) => t('projectDetail.billing.claims.openLabel', 'Open {{kind}} claim from {{date}}', {
            kind: claim.kind === 'down_payment' ? t('projectDetail.billing.claims.kind.downPayment', 'Down payment')
              : claim.kind === 'time_materials' ? t('timeAndMaterials:title', 'Time and materials')
                : t('projectDetail.billing.claims.kind.progress', 'Progress'),
            date: formatDay(claim.created_at),
          })}
          onActivate={(claim) => setOpenRecord(claim.id, 'billingClaim')}
          rowMenu={(claim) => {
            const open = !claim.withdrawn_at && !claim.invoice;
            return [
              ...(open && canBill ? [{ label: t('projectDetail.billing.claims.attachEvidence', 'Attach evidence'), onClick: () => setEvidenceFor(claim.id) }] : []),
              ...(open && canBill && claim.evidence.length > 0 && !stagesOpen(claim) ? [{ label: t('projectDetail.billing.claims.raise', 'Raise invoice'), onClick: () => setRaiseFor({ claim, idempotencyKey: crypto.randomUUID() }) }] : []),
              ...(open && canBill ? [{ label: t('projectDetail.billing.claims.withdraw', 'Withdraw'), danger: true, onClick: () => setWithdrawFor(claim) }] : []),
            ];
          }}
        tableId="project-detail-tabs-billingtab-2-table" />
      </CardPad>
    </Card>
  );

  const claimDetailDrawer = canReadClaims && claimDetailFor && <Drawer open width="lg"
    title={claimDetailFor.kind === 'down_payment'
      ? t('projectDetail.billing.claims.kind.downPayment', 'Down payment')
      : claimDetailFor.kind === 'time_materials'
        ? t('timeAndMaterials:title', 'Time and materials')
        : t('projectDetail.billing.claims.kind.progress', 'Progress')}
    subtitle={formatDay(claimDetailFor.created_at)}
    status={<StatusPill variant={claimDetailFor.withdrawn_at ? 'lost' : claimDetailFor.invoice?.status === 'Paid' ? 'won' : 'neutral'}>{claimDetailFor.withdrawn_at
      ? t('projectDetail.billing.claims.withdrawn', 'Withdrawn')
      : claimDetailFor.invoice?.status ?? t('projectDetail.billing.claims.notRaised', 'Not raised')}</StatusPill>}
    onClose={() => closeRecord(claimDetailFor.id, 'billingClaim')}
    headerActions={<div className="flex flex-wrap items-center gap-2">
      {!claimDetailFor.withdrawn_at && !claimDetailFor.invoice && canBill && (stagesOpen(claimDetailFor)
        ? <span className="text-sm text-muted-foreground">{stagesOpenReason}</span>
        : claimDetailFor.evidence.length > 0
        ? <Button variant="primary" size="sm" onClick={() => { closeRecord(claimDetailFor.id, 'billingClaim'); setRaiseFor({ claim: claimDetailFor, idempotencyKey: crypto.randomUUID() }); }}>{t('projectDetail.billing.claims.raise', 'Raise invoice')}</Button>
        : <Button variant="outline" size="sm" onClick={() => { closeRecord(claimDetailFor.id, 'billingClaim'); setEvidenceFor(claimDetailFor.id); }}>{t('projectDetail.billing.claims.attachEvidence', 'Attach evidence')}</Button>)}
      <Link className={buttonClasses('outline', 'sm')} to={`/projects/${encodeURIComponent(projectId)}/billing`} onClick={() => closeRecord(claimDetailFor.id, 'billingClaim')}>{t('projectDetail.drawer.openFullPage', 'Open full page')}</Link>
    </div>}>
    <dl className="grid grid-cols-2 gap-4 p-4 text-sm">
      <SourcedFigure label={t('projectDetail.billing.claims.column.claimedLabel', 'Claimed')} value={cents(claimDetailFor.gross_amount)} detail={t('projectDetail.billing.claims.source.gross', 'Source: the progress claim gross amount, copied from accepted quantities and contract rates.')} />
      <SourcedFigure label={t('projectDetail.billing.claims.column.recoveryLong', 'Down payment recovered')} value={cents(claimDetailFor.dp_recovery_amount)} detail={t('projectDetail.billing.claims.source.recovery', 'Source: the down-payment amount recovered on this claim.')} />
      <SourcedFigure label={t('projectDetail.billing.claims.column.net', 'Net')} value={cents(claimNet(Number(claimDetailFor.gross_amount), Number(claimDetailFor.dp_recovery_amount)))} detail={t('projectDetail.billing.claims.source.net', 'Computed as gross less down-payment recovery.')} />
      <SourcedFigure label={t('projectDetail.billing.claims.column.evidence', 'Evidence')} value={formatNumberExact(claimDetailFor.evidence.length)} detail={t('projectDetail.billing.claims.source.evidence', 'Source: linked evidence documents on the claim.')} />
    </dl>
    <section className="border-t border-border px-4 py-3">
      <h3 className="text-sm font-semibold">{t('projectDetail.billing.claims.evidence', 'Evidence')}</h3>
      {claimDetailFor.evidence.length === 0
        ? <p className="mt-2 text-sm text-muted-foreground">{t('projectDetail.billing.claims.noEvidence', 'No evidence attached yet.')}</p>
        : <ClaimEvidenceList evidence={claimDetailFor.evidence} documents={documents.data ?? []} />}
    </section>
    {claimDetailFor.kind === 'progress' && <ClaimBillingStages claimId={claimDetailFor.id} projectId={projectId} currency={currency}
      invoiced={Boolean(claimDetailFor.invoice)} withdrawn={Boolean(claimDetailFor.withdrawn_at)} workOrderId={claimDetailFor.work_order_id} today={orgToday} />}
  </Drawer>;

  const timeAndMaterials = canViewMoney && <TimeAndMaterials projectId={projectId} projectManagerId={projectManagerId} currency={currency}
    
    invoiceNumberFor={(claimId) => {
      const invoice = claimRows.find((row) => row.id === claimId)?.invoice;
      return invoice ? invoice.si_number ?? invoice.pmo_number ?? invoice.status : null;
    }}
    canCreateInvoice={(claimId) => {
      const claim = claimRows.find((row) => row.id === claimId);
      return (canBill || canBillNative) && Boolean(claim && !claim.withdrawn_at && !claim.invoice && claim.evidence.length > 0 && !stagesOpen(claim));
    }}
    onCreateInvoice={(claimId) => {
      const claim = claimRows.find((row) => row.id === claimId);
      if ((canBill || canBillNative) && claim && !claim.withdrawn_at && !claim.invoice && claim.evidence.length > 0 && !stagesOpen(claim)) {
        setRaiseFor({ claim, idempotencyKey: crypto.randomUUID() });
      }
    }} />;

  const native = nativeBilling;
  const raiseInvoiceDialog = raiseFor && (
    <ConfirmDialog
      open
      title={native ? t('projectDetail.billing.claims.confirmRaiseNative.title', "Create this claim's invoice?") : t('projectDetail.billing.claims.confirmRaise.title', "Raise this claim's invoice?")}
      description={
        <div className="flex flex-col gap-2">
          <p>{native
            ? t('projectDetail.billing.claims.confirmRaiseNative.body', 'A draft invoice is created in PMO from this claim. A different Admin or Finance user approves it.')
            : t('projectDetail.billing.claims.confirmRaise.body', 'An ERP sales invoice draft is created from this claim. A different Admin or Finance user submits it.')}</p>
          <ClaimRaiseFigures gross={raiseFor.claim.gross_amount} recovery={raiseFor.claim.dp_recovery_amount} currency={currency} />
        </div>
      }
      confirmLabel={native ? t('projectDetail.billing.claims.confirmRaiseNative.confirm', 'Create invoice') : t('projectDetail.billing.claims.confirmRaise.confirm', 'Create ERP invoice')}
      loading={native ? invoiceTmClaimNative.isPending || mutations.raiseNativeInvoice.isPending : mutations.raiseInvoice.isPending}
      onConfirm={() => void runRaise()}
      onCancel={() => setRaiseFor(null)}
    />
  );

  if (mode === 'contract-time-materials') {
    return <>{timeAndMaterials}{raiseInvoiceDialog}</>;
  }

  if (mode === 'contract-tools') {
    return (
      <>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setContractLinesOpen(true)}>
            {t('projectDetail.billing.boq.manage', 'Edit contract lines')}
          </Button>
          {may('view', 'rateCatalogue') && <Button variant="outline" size="sm" onClick={() => setCatalogueOpen(true)}>{t('rateCatalogue.title', 'Rate catalogue')}</Button>}
          {may('edit', 'billingStage') && <Button variant="outline" size="sm" onClick={() => setTermsOpen(true)}>{t('projectDetail.billing.terms.title', 'Billing terms')}</Button>}
          {canStartInvoice && <Link
            className={buttonClasses('outline', 'sm')}
            to={`/finance/receivables?create=1&project=${encodeURIComponent(projectId)}`}
          >
            {t('uxs15.contractInvoice', 'Contract invoice')}
          </Link>}
        </div>
        {raiseInvoiceDialog}
        <Drawer open={catalogueOpen} nestedOpen={catalogueImportOpen} width="lg" title={t('rateCatalogue.title', 'Rate catalogue')} onClose={() => setCatalogueOpen(false)}>
          {catalogueOpen && <RateCatalogue projectId={projectId} currency={currency} canWrite={may('create', 'rateCatalogue', { record: { viewOnly: realRole !== effectiveRole } })} onImportOpenChange={setCatalogueImportOpen} />}
        </Drawer>
        {termsOpen && <BillingTermsModal projectId={projectId} onClose={() => setTermsOpen(false)} />}
        <Drawer open={contractLinesOpen} nestedOpen={Boolean(boqDetailFor)} width="wide" title={t('projectDetail.billing.boq.title', 'Bill of quantities')}
          initialFocus={() => {
            if (!focusImportOnReopen.current) return true;
            focusImportOnReopen.current = false;
            return importTriggerRef.current ?? true;
          }}
          onClose={() => setContractLinesOpen(false)}>
          {boqDrawerBody}
        </Drawer>
        {importOpen && <ImportWizard descriptor={boqImportDescriptor} onClose={closeImport} />}
        {boqDetailDrawer}
        {claimDetailDrawer}
        {allowanceFor && <MaterialAllowanceModal projectId={projectId} workItem={allowanceFor} onClose={() => setAllowanceFor(null)} />}
        {boqFormFor !== undefined && (
          <BoqItemFormModal key={boqFormFor?.id ?? 'new'} item={boqFormFor} existingLines={boqRows} onEditExisting={(row) => setBoqFormFor(row)} projectId={realRole === effectiveRole ? projectId : undefined} today={orgToday} currency={currency} currencySymbolPrefix={currencySymbol(currency)}
            onClose={() => setBoqFormFor(undefined)} onSave={saveBoq} onError={fail}
            extra={boqFormFor ? <><BoqDisciplinePicker projectId={projectId} itemId={boqFormFor.id} disciplineId={boqFormFor.discipline_id ?? null} /><BoqAreaRates boqItemId={boqFormFor.id} catalogueItemId={boqFormFor.catalogue_item_id ?? null} currency={currency} /></> : undefined} />
        )}
        {assessOpen && (
          <ProgressAssessmentModal boqItems={boqRows} assessedByBoqItem={summary?.assessedByBoqItem ?? {}} assessmentMonth={summary ? (summary.assessment?.month ?? null) : undefined} defaultMonth={orgToday.slice(0, 7)}
            onClose={() => setAssessOpen(false)} onSave={saveAssessment} onError={fail} />
        )}
        {deleteFor && (
          <ConfirmDialog
            open
            tone="destructive"
            title={t('projectDetail.billing.boq.confirmDelete.title', 'Delete this line?')}
            description={t('projectDetail.billing.boq.confirmDelete.body', 'The line is removed from the bill of quantities. A line already assessed or claimed cannot be deleted.')}
            confirmLabel={t('projectDetail.billing.boq.confirmDelete.confirm', 'Delete line')}
            loading={mutations.deleteBoq.isPending}
            onConfirm={() => void runDelete()}
            onCancel={() => setDeleteFor(null)}
          />
        )}
      </>
    );
  }

  return (
    <div className="space-y-6">
      {canViewMoney && <>
      <Card>
        <CardHead
          level={2}
          className="text-base"
          actions={
            canStartInvoice && (
              <ProjectBillingStart
                projectId={projectId}
                clientId={clientId}
                buttonLabel={t('projectDetail.billing.summary.raiseInvoice', 'Raise invoice')}
                onWorkOrder={() => {
                  navigate(`/projects/${encodeURIComponent(projectId)}/orders`);
                }}
                onQuantity={canBill ? () => setClaimFormOpen(true) : undefined}
              />
            )
          }
        >
          {t('projectDetail.billing.summary.title', 'Billing summary')}
          <span className="ml-2 text-sm font-normal text-muted-foreground">{currency} · {excl}</span>
        </CardHead>
        <CardPad>
          {billing.isPending ? (
            <ListState variant="loading" rows={2} />
          ) : billing.isError || !summary ? (
            <ListState variant="error" title={t('projectDetail.billing.summary.error', 'Billing could not be loaded.')} onRetry={() => void billing.refetch()} />
          ) : (
            <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Figure testId="billing-contract" label={t('projectDetail.billing.summary.contract', 'Contract value')} value={money(summary.contractNet)} source={t('projectDetail.billing.source.contract', 'Source: net contract value from the project billing summary.')} />
      <Figure testId="billing-billed" label={t('projectDetail.billing.summary.billed', 'Billed to date')} value={money(summary.workBilled)} source={t('projectDetail.billing.source.billed', 'Source: work and down-payment claims billed to date.')} />
              {summary.assessedToDate !== null && summary.assessedToDate !== 0 && (lineProject || summary.assessment) && (
                <Figure testId="billing-assessed"
                  label={lineProject
                    ? t('projectTabs:contractQuantities.billing.summary.earned', 'Earned to date')
                    : t('projectDetail.billing.summary.assessed', 'Assessed to date')}
                  value={money(summary.assessedToDate)}
                  source={t('projectDetail.billing.source.assessed', 'Source: earned contract line value or the latest recorded progress assessment.')}
                  note={summary.assessment
                    ? t('projectDetail.billing.summary.assessedAsOf', 'as of {{month}}, {{pct}}% complete',
                      { month: monthLabel(summary.assessment.month), pct: formatNumberExact(summary.assessment.pctComplete) })
                    : undefined} />
              )}
              {summary.unbilledWork !== null && summary.unbilledWork !== 0 && (
                <Figure testId="billing-gap" label={t('projectDetail.billing.summary.gap', 'Work done, not yet billed')} value={money(summary.unbilledWork)} source={t('projectDetail.billing.source.unbilled', 'Computed as earned or assessed work less work billed to date.')} />
              )}
              {summary.dpHeld !== 0 && (
                <Figure testId="billing-dp-held" label={t('projectDetail.billing.summary.dpHeld', 'Down payment held')} value={money(summary.dpHeld)} source={t('projectDetail.billing.source.dpHeld', 'Computed as down payment billed less down payment recovered.')} />
              )}
              <Figure testId="billing-remaining" label={t('projectDetail.billing.summary.remaining', 'Contract not yet billed')} value={money(summary.remaining)} source={t('projectDetail.billing.source.remaining', 'Computed as net contract value less claims billed to date.')} />
              {summary.notSubmitted !== 0 && (
                <Figure testId="billing-not-submitted" label={t('projectDetail.billing.summary.notSubmitted', 'Claims raised, not yet submitted')} value={money(summary.notSubmitted)} source={t('projectDetail.billing.source.notSubmitted', 'Source: claim invoices created in accounting but not yet submitted.')} />
              )}
            </dl>
          )}
          {summary && lineProject && !summary.assessment && (
            <p className="mt-3 text-sm text-muted-foreground" data-testid="billing-unassessed">
              {t('projectTabs:contractQuantities.billing.summary.noAssessment', 'No assessment yet')}
            </p>
          )}
        </CardPad>
      </Card>
      </>}

      {quantityEmpty ? (
        <details className="group">
          <summary className="cursor-pointer rounded text-base font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            {t('projectTabs:billing.quantity', 'Quantity billing')}
          </summary>
          <div className="mt-3 space-y-6">
            {boqCard}
            {canReadClaims && claimsCard}
          </div>
        </details>
      ) : (
        <>
          {boqCard}
          {canReadClaims && claimsCard}
        </>
      )}

      {canViewMoney && <BillingReconciliation projectId={projectId} workOrderId={null} currency={currency} />}

      {timeAndMaterials}

      {importOpen && <ImportWizard descriptor={boqImportDescriptor} onClose={closeImport} />}
      {allowanceFor && <MaterialAllowanceModal projectId={projectId} workItem={allowanceFor} onClose={() => setAllowanceFor(null)} />}
      {boqFormFor !== undefined && (
        <BoqItemFormModal key={boqFormFor?.id ?? 'new'} item={boqFormFor} existingLines={boqRows} onEditExisting={(row) => setBoqFormFor(row)} projectId={realRole === effectiveRole ? projectId : undefined} today={orgToday} currency={currency} currencySymbolPrefix={currencySymbol(currency)}
          onClose={() => setBoqFormFor(undefined)} onSave={saveBoq} onError={fail}
            extra={boqFormFor ? <><BoqDisciplinePicker projectId={projectId} itemId={boqFormFor.id} disciplineId={boqFormFor.discipline_id ?? null} /><BoqAreaRates boqItemId={boqFormFor.id} catalogueItemId={boqFormFor.catalogue_item_id ?? null} currency={currency} /></> : undefined} />
      )}
      {boqDetailDrawer}
      {claimDetailDrawer}
      {assessOpen && (
        <ProgressAssessmentModal boqItems={boqRows} assessedByBoqItem={summary?.assessedByBoqItem ?? {}} assessmentMonth={summary ? (summary.assessment?.month ?? null) : undefined} defaultMonth={orgToday.slice(0, 7)}
          onClose={() => setAssessOpen(false)} onSave={saveAssessment} onError={fail} />
      )}
      {termsOpen && <BillingTermsModal projectId={projectId} onClose={() => setTermsOpen(false)} />}
      {claimFormOpen && (
        <ProgressClaimModalForOrg sources={claimSources.map(({ query, name }) => ({ name,
          pending: query.isPending || (!query.isError && query.data == null), error: query.isError, retry: () => { void query.refetch(); } }))}
          boqItems={boqRows} workOrders={workOrders.data ?? []}
          allocations={allocations.data ?? []} contractLines={summary?.contractLines ?? []} contractNet={summary?.contractNet ?? 0}
          currencySymbolPrefix={currencySymbol(currency)} hasDownPayment={liveDownPayment}
          claimedByBoqItem={summary?.claimedByBoqItem ?? {}} assessedByBoqItem={summary?.assessedByBoqItem ?? {}}
          assessmentMonth={summary?.assessment?.month ?? null}
          onClose={() => setClaimFormOpen(false)} onSave={saveClaim} onError={fail} />
      )}
      {evidenceFor && (
        <ClaimEvidenceModal documents={documents.data ?? []}
          sourcePending={documents.isPending || claims.isPending}
          sourceError={documents.isError ? t('projectDetail.billing.evidence.documentsError', 'Evidence documents could not be loaded.')
            : claims.isError || (!claims.isPending && !evidenceClaim) ? t('projectDetail.billing.evidence.claimError', 'The claim could not be loaded.') : null}
          onRetry={() => { if (documents.isError) void documents.refetch(); if (claims.isError || !evidenceClaim) void claims.refetch(); }}
          attachedDocumentIds={(evidenceClaim?.evidence ?? []).map((e) => e.document_id)}
          onClose={() => setEvidenceFor(null)} onAttach={attachEvidence} onError={fail} />
      )}
      {raiseInvoiceDialog}
      {withdrawFor && (
        <ConfirmDialog
          open
          tone="destructive"
          title={t('projectDetail.billing.claims.confirmWithdraw.title', 'Withdraw this claim?')}
          description={t('projectDetail.billing.claims.confirmWithdraw.body', 'Withdrawing is final. Its quantities and down payment recovery are released for a new claim.')}
          confirmLabel={t('projectDetail.billing.claims.confirmWithdraw.confirm', 'Withdraw claim')}
          loading={mutations.withdrawClaim.isPending}
          onConfirm={() => void runWithdraw()}
          onCancel={() => setWithdrawFor(null)}
        />
      )}
      {deleteFor && (
        <ConfirmDialog
          open
          tone="destructive"
          title={t('projectDetail.billing.boq.confirmDelete.title', 'Delete this line?')}
          description={t('projectDetail.billing.boq.confirmDelete.body', 'The line is removed from the bill of quantities. A line already assessed or claimed cannot be deleted.')}
          confirmLabel={t('projectDetail.billing.boq.confirmDelete.confirm', 'Delete line')}
          loading={mutations.deleteBoq.isPending}
          onConfirm={() => void runDelete()}
          onCancel={() => setDeleteFor(null)}
        />
      )}
    </div>
  );
};

export default BillingTab;
