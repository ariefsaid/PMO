import { InsetSection } from '@/src/components/blocks/RecordSection';
import { useTaxTreatmentOptions } from '@/src/hooks/useTaxTreatmentOptions';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import { ProjectMoneyScopeContext, useMayViewProjectMoney } from '@/src/hooks/useProjectMoneyScope';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { TaxRateFields } from '@/src/components/blocks/TaxRateFields';
import { useStandaloneTaxFields } from '@/src/hooks/useStandaloneTaxFields';
import React, { useEffect, useRef, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useNavigate } from 'react-router';
import { Trans, useTranslation } from 'react-i18next';
import { StatTiles, TaxBasisLabel, type StatTile } from '@/src/components/blocks/figures';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import type { RecordMenuItem } from '@/src/components/templates/RecordMenu';
import { ConfirmDialog, UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { NumberField, SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusDotProvider, StatusPill } from '@/src/components/blocks/StatusPill';
import { Popover, PopoverContent } from '@/src/components/shadcn/popover';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { usePermission } from '@/src/auth/usePermission';
import { CompanyNameLink } from '@/src/components/blocks/CompanyNameLink';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useProjectMutations } from '@/src/hooks/useProjects';
import { useProjectFinances } from '@/src/hooks/useProjectFinances';
import { useProjectBudgetPositions } from '@/src/hooks/useProjectBudgetPositions';
import type { CommitmentSource, CommittedOtherCurrencies } from '@/src/hooks/useProcurements';
import { attributedSplit, buildProjectMoneyPosition, formatExactMoney, formatSignedExactMoney, projectBudgetUsedPercent } from '@/src/lib/projectFinances';
import { useProjectVatEditability } from '@/src/hooks/useProjectVatEditability';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { projectVatRefusal } from '@/src/lib/projectVatRefusal';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { currencySymbol, formatCurrency, formatDay, formatMoneyInputValue, formatNumber, parseMoneyInputAtScale } from '@/src/lib/format';
import {
  CONTRACT_TAX_REQUIRED_HINT,
} from '@/src/lib/taxTreatment';
import type { ProjectWithRefs, TaxTreatment } from '@/src/lib/db/projects';
import type { Role } from '@/src/auth/AuthContext';
import { UnknownFigure } from './UnknownFigure';
import { ProjectHealthPill, type HealthReads } from './ProjectHealthPill';
import { OtherCurrencyCommitments } from './OtherCurrencyCommitments';
import { ON_HAND_STATUSES, projectStatusGroup } from '@/src/lib/db/projectTransitions';
import { projectIconColor } from '../../components/projects';
import FxEquivalent from '@/src/components/fx/FxEquivalent';

const ProjectStatusControl = lazyWithPreload(() => import('../../components/ProjectStatusControl'));
const ProjectErpLink = lazyWithPreload(() => import('./ProjectErpLink').then((m) => ({ default: m.ProjectErpLink })));
const ProjectApprovalPins = lazyWithPreload(() => import('./ProjectApprovalPins').then((m) => ({ default: m.ProjectApprovalPins })));

/**
 * Finance-forward roles: Admin · Executive · Finance · Project Manager (the PM owns the P&L).
 * These roles see the finance StatTiles strip + contract-value SoD row in the header (unchanged).
 * Delivery-forward roles (Engineer and any future non-finance roles) have the strip moved to the
 * Overview "Financial summary" aside — FE-only reprioritization (OD-W5-C3-A).
 * Never use to hide data — only to reorder it. RLS stays the enforcement authority.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure predicate co-located with its component; HMR-only lint concern
export function hasFinanceView(role: Role | null): boolean {
  if (!role) return false;
  return (['Admin', 'Executive', 'Finance', 'Project Manager'] as Role[]).includes(role);
}

// Static class maps (Tailwind JIT): the strip is Contract + N other figures, N = 1..4.
const STRIP_COLS: Record<number, string> = { 2: 'md:grid-cols-2', 3: 'md:grid-cols-3', 4: 'md:grid-cols-4', 5: 'md:grid-cols-5', 6: 'md:grid-cols-3 xl:grid-cols-6' };
const REST_SPAN: Record<number, string> = { 1: 'md:col-span-1', 2: 'md:col-span-2', 3: 'md:col-span-3', 4: 'md:col-span-4', 5: 'md:col-span-2 xl:col-span-5' };

/** The staged contract-value change held by the SoD audit confirm — value AND the basis it is on. */
interface PendingContractValue {
  value: number;
  taxTreatment: TaxTreatment;
  taxAmount: number;
  taxRate?: number | null;
  taxBaseNumerator?: number;
  taxBaseDenominator?: number;
  subjectToVat?: boolean;
}

interface ContractValueDraftBaseline {
  value: string;
  treatment: string;
  taxAmount: string;
  rate: string;
  base: string;
  vat: boolean;
}

interface PendingValueExit {
  kind: 'cancel' | 'leave';
  run: () => void;
}

export interface ProjectDetailHeaderProps {
  project: ProjectWithRefs;
  committedSpend?: number;
  /** Committed amounts in other currencies — named beside the figure, never added to it (0373). */
  committedOtherCurrencies?: CommittedOtherCurrencies;
  commitmentSource?: CommitmentSource;
  ledgerBasis?: 'pmo' | 'erp' | 'unavailable';
  commitmentPending?: boolean;
  commitmentError?: boolean;
  onEditProject?: () => void;
  editIsPrimary?: boolean;
  /** The one filled action for the project's state, top-right of the title row (UX AC1/AC2). */
  primaryAction?: React.ReactNode;
  /** Redesign shell: identity only — no money strip (money lives in its own block), quieter actions. */
  compact?: boolean;
  /** Place compact canonical budget figures beside the desktop project facts when the page owns that row. */
  /** Increment to open the contract-value editor from elsewhere on the page. */
  editValueRequest?: number;
  /** Opens the phase planner on the Overview; absent on a deal, which has no running phases. */
  onUpdatePhases?: () => void;
  /** Each new count returns the focus to "Update phases", or to the menu that holds it. */
  phasesFocusRequest?: number;
  /** The project's incident register, offered in the header menu when the organisation has incidents. */
  incidentsHref?: string;
  /** Show the health pill beside the lifecycle pill, and say whether the page is still starting its reads (#2133). */
  healthReads?: HealthReads;
  /** Who holds the record now, from the data the page reads. Omit when no one is named. */
  holder?: React.ReactNode;
  /** Extra quiet action beside Edit (the Activity drawer button). */
  secondaryAction?: React.ReactNode;
  /** Existing project detail content mounted from the header's single overflow menu. */
  menuContent?: React.ReactNode;
  /** Actions another part of the page offers in the header's one menu (a deal's outcomes on a phone). */
  extraMenuItems?: RecordMenuItem[];
  /** The key-facts row (manager, dates, progress, updated), rendered inside the header band. */
  facts?: React.ReactNode;
  /** A notice about the project's own contract, under the facts (#3708). The facts then name the contract, so the identity line does not. */
  notice?: React.ReactNode;
  /** Existing phone-only facts which are loaded on opening project details. */
  detailsFacts?: React.ReactNode;
}

interface FinancialSummaryProps extends Pick<ProjectDetailHeaderProps, 'project' | 'committedSpend' | 'committedOtherCurrencies' | 'commitmentSource' | 'ledgerBasis' | 'commitmentPending' | 'commitmentError'> {
  isOnHand: boolean;
  isFinanceForward: boolean;
  canViewActual: boolean;
  canEditValue: boolean;
  valueEditing: boolean;
  /** The contract-value lock disclosure's open state (why the value cannot be edited). */
  lockReasonOpen: boolean;
  onToggleLockReason: () => void;
  onBeginValueEdit: () => void;
}

/** This component is mounted only for the full header; compact project headers never fetch or build this strip. */
const ProjectFinancialSummary: React.FC<FinancialSummaryProps> = ({
  project,
  committedSpend,
  committedOtherCurrencies,
  commitmentSource = 'unavailable',
  ledgerBasis = 'unavailable',
  commitmentPending = false,
  commitmentError = false,
  isOnHand,
  isFinanceForward,
  canViewActual,
  canEditValue,
  valueEditing,
  lockReasonOpen,
  onToggleLockReason,
  onBeginValueEdit,
}) => {
  const { t } = useTranslation('project');
  const isDesktop = useIsDesktop();
  const financeQuery = useProjectFinances(project.id, { enabled: true });
  const budgetPositionsQuery = useProjectBudgetPositions(canViewActual ? [project.id] : []);
  const budgetPosition = budgetPositionsQuery.data?.[project.id];
  const actuals = financeQuery.data?.actuals;
  const authorizedActuals = ledgerBasis === 'erp' && !canViewActual ? undefined : actuals;
  // #1739 / 0700: a PMO-basis Actual is recorded spend — the same project-finances read the Budget tab's Spent uses;
  // the committed-spend prop drives the "PMO purchase orders" tile and is never substituted for spend.
  const pmoSpent = authorizedActuals?.total ?? undefined;
  const moneyPosition = buildProjectMoneyPosition({ ledgerBasis,
    pmoSpent, pmoSpentPending: financeQuery.isPending, pmoSpentError: financeQuery.isError,
    pmoSpentComplete: authorizedActuals?.total != null,
    projectCurrency: project.currency, actuals: authorizedActuals, contractValue: project.contract_value,
    activeBudget: Number(budgetPosition?.activeBudgetAmount ?? 0) });
  const actualPosition = moneyPosition.actual;
  const actualUnavailable = t('uxs01.actualUnavailable', 'Actual spending is still being confirmed.');
  const actualFigure: React.ReactNode = moneyPosition.headlineState === 'available' && actualPosition.amount !== null && actualPosition.currency
    ? formatExactMoney(actualPosition.amount, actualPosition.currency, getNumberLocale(), { wholeUnits: true }) ?? <UnknownFigure reason={actualUnavailable} />
    : moneyPosition.headlineState === 'loading'
      ? <UnknownFigure reason={t('uxs01.actualLoading', 'Loading Actual…')} />
      : moneyPosition.headlineState === 'partial'
        ? null
        : <UnknownFigure reason={actualUnavailable} />;
  const attributedActual = actualPosition.basis === 'erp' && actualPosition.complete && authorizedActuals
    ? attributedSplit({ attributed: authorizedActuals.attributed_total })
    : null;
  const actualCoverage = moneyPosition.coverage.kind === 'pmo'
    ? t('project:pmoSpentCoverage', 'Paid purchases before tax, paid expense claims and internal equipment charges')
    : moneyPosition.coverage.kind === 'complete'
      ? t('uxs01.completeCoverage', 'Complete category coverage')
      : moneyPosition.coverage.kind === 'partial'
        ? t('uxs01.partialCoverage', 'Partial coverage · {{mapped}} of {{total}} categories recorded', { mapped: formatNumber(moneyPosition.coverage.mapped), total: formatNumber(moneyPosition.coverage.total) })
        : t('uxs01.coverageUnavailable', 'Spending coverage unavailable');
  const contractAfterCost = moneyPosition.contractAfterCost;
  const contractAfterCostTone = moneyPosition.contractAfterCostTone;
  const contractAfterCostLabel = contractAfterCost === null
    ? null
    : formatSignedExactMoney(contractAfterCost, project.currency, getNumberLocale());
  const budgetUsedPct = projectBudgetUsedPercent(budgetPosition, project.currency);
  const budgetUsedBasis = t('projectDetail.cost.spentBasis', 'Spent as a share of budget, before tax');
  const taxDetailsNeeded = project.tax_rate == null
    || (project.tax_base_numerator ?? 1) !== 1 || (project.tax_base_denominator ?? 1) !== 1;
  const budgetUsedTileValue = budgetUsedPct === null ? null : `${budgetUsedPct}%`;
  const tiles: StatTile[] = [
    {
      label: t('projectDetail.header.tile.contract', 'Contract'),
      value: (
        <div className="flex flex-wrap items-baseline gap-2">
          <span data-testid="contract-value-amount">{project.contract_value == null
            ? <UnknownFigure reason={t('moneyDisplay.contractUnavailable', "The contract value hasn't been entered.")} />
            : formatCurrency(project.contract_value, project.currency)}</span>
          <div className="basis-full min-w-0">
            <FxEquivalent amount={project.contract_value} currency={project.currency} date={project.contract_date} compact />
          </div>
          {!valueEditing && canEditValue && isFinanceForward && (
            <Button variant="outline" size="sm" onClick={onBeginValueEdit}
              aria-label={t('projectDetail.header.editContractValue', 'Edit contract value')}>
              {t('projectDetail.header.action.edit', 'Edit')}
            </Button>
          )}
          {/* The role-facing lock (ux/1110 option C): the redesign dropped the pill's visible
              words deliberately (calmer header) — the WHY must not be lost, so a quiet lock-icon
              button carries the accessible name "Read-only" and discloses the segregation-of-
              duties reason in place (read-only-distinction: never a dead input). */}
          {!valueEditing && !(canEditValue && isFinanceForward) && isOnHand && (
            <button type="button" title={t('projectDetail.header.contractLocked', 'Contract value is locked for your role')} aria-label={t('projectDetail.header.contractLocked', 'Contract value is locked for your role')} aria-expanded={lockReasonOpen}
              aria-controls="contract-value-lock-reason" onClick={onToggleLockReason}
              className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <Icon name="lock" className="size-3.5" />
            </button>
          )}
        </div>
      ),
      sub: project.tax_treatment ? (
        <TaxBasisLabel treatment={project.tax_treatment} taxRate={project.tax_rate} taxBaseNumerator={project.tax_base_numerator} taxBaseDenominator={project.tax_base_denominator} showDetails={taxDetailsNeeded} detailsMode="disclosure" testId="contract-tile-tax-basis" />
      ) : undefined,
    },
    ...(commitmentSource === 'pmo'
      ? [{
          label: t('uxs01.pmoPurchaseOrders', 'PMO purchase orders'),
          value: commitmentPending
            ? <UnknownFigure reason={t('uxs01.actualLoading', 'Loading Actual…')} />
            : commitmentError || committedSpend === undefined
              ? <UnknownFigure reason={actualUnavailable} />
              : formatCurrency(committedSpend, project.currency),
          ...(committedOtherCurrencies && committedOtherCurrencies.length > 0 ? { sub: <OtherCurrencyCommitments positions={committedOtherCurrencies} /> } : {}),
        }]
      : []),
    { label: t('projectDetail.header.tile.actual', 'Actual'), value: actualFigure,
      loading: moneyPosition.headlineState === 'loading',
      error: financeQuery.isError && moneyPosition.headlineState === 'unavailable', onRetry: () => { void financeQuery.refetch(); }, retrying: financeQuery.isFetching,
      sub: actualPosition.complete
        ? <>{actualCoverage}{actualPosition.asOf && <span className="block">{t('uxs01.updated', 'Updated {{date}}', { date: formatDay(actualPosition.asOf) })}</span>}
          {attributedActual && actualPosition.currency && <span className="block" data-testid="actual-attributed-note">
            {t('costAttribution:split.header', 'Includes {{attributed}} attributed', { attributed: formatExactMoney(attributedActual.attributed, actualPosition.currency, getNumberLocale(), { wholeUnits: true }) ?? attributedActual.attributed })}
          </span>}
          {actualPosition.basis === 'pmo' && commitmentSource !== 'pmo' && <OtherCurrencyCommitments positions={committedOtherCurrencies} />}</>
        : moneyPosition.headlineState === 'partial'
          ? <span aria-label={t('uxs01.actualPartial', 'Incomplete: see spending details')}>{t('dashboard:spend.partial', 'Partial')}</span>
          : undefined },
    ...(contractAfterCostLabel === null ? [] : [{
      label: t('uxs01.contractRemainingAfterCost', 'Contract remaining after cost'),
      value: contractAfterCostLabel,
      ...(contractAfterCostTone === undefined ? {} : { tone: contractAfterCostTone }),
    }]),
    ...(budgetUsedTileValue === null ? [] : [{
      label: t('projects:columns.budgetUsed', 'Budget used'),
      value: budgetUsedTileValue,
      sub: budgetUsedBasis,
    }]),
  ];

  return (
    <div className="mb-1 min-w-0">
      <details open={isDesktop} className="min-w-0">
        <summary className="cursor-pointer text-sm font-semibold text-muted-foreground md:hidden">
          {t('projectDetail.overview.finance.title', 'Financial summary')}
        </summary>
        <div className={`mt-2 grid min-w-0 grid-cols-1 gap-2 md:mt-0 md:gap-3 ${STRIP_COLS[tiles.length] ?? STRIP_COLS[5]}`}>
          <StatTiles tiles={tiles.slice(0, 1)} columns={1} variant="bare"
            className="grid-cols-1! [&>div]:min-w-0 [&>div]:col-span-1 [&>div]:py-0 md:[&>div]:py-1" />
          <StatTiles tiles={tiles.slice(1)} columns={Math.min(tiles.length - 1, 4)} variant="bare"
            className="[&>div]:min-w-0" frameClassName={REST_SPAN[tiles.length - 1] ?? REST_SPAN[4]} />
        </div>
      </details>
    </div>
  );
};

/** Small canonical budget facts stay visible in the compact project record header. */
/**
 * Detail-page header: PageHeader (icon + name + StatusPill + meta row) + a 5-stat
 * strip (Contract / PMO purchase orders / Actual / Contract remaining after cost / Spend %).
 *
 * CRUD affordances (crud-components §9.1, rbac-visibility §B2), all gated on the REAL
 * JWT role (ADR-0016); RLS/RPC remain the enforcement authority:
 *  • Header **Edit** (Admin·Exec·PM) → the edit-header ProjectFormModal.
 *  • Header **Archive** (Admin·Exec) → a destructive confirm → archived_at stamp.
 *  • **contract_value SoD** (ADR-0019): pre-win a delivery role may set the value freely;
 *    on a WON/on-hand project only Exec/Finance/Admin may, via the scoped RPC behind an
 *    audit confirm that NAMES the segregation of duties. A delivery role that cannot edit
 *    contract-value edit remains available only where the project policy allows it.
 */
const ProjectDetailHeader: React.FC<ProjectDetailHeaderProps> = ({
  project,
  committedSpend,
  committedOtherCurrencies,
  commitmentSource = 'unavailable',
  ledgerBasis = 'unavailable',
  commitmentPending = false,
  commitmentError = false,
  onEditProject,
  primaryAction,
  compact = false,
  editValueRequest = 0,
  onUpdatePhases,
  phasesFocusRequest = 0,
  incidentsHref,
  healthReads,
  holder,
  secondaryAction,
  menuContent,
  extraMenuItems,
  facts,
  notice,
  detailsFacts,
}) => {
  const { t } = useTranslation('project');

  const may = usePermission();
  const { realRole } = useEffectiveRole();
  const { toast } = useToast();
  const { archive, remove, setContractValue } = useProjectMutations();
  const navigate = useNavigate();
  const isDesktopHeader = useIsDesktop();
  const phone = !useIsDesktop(640);
  const detailsPopupRef = useRef<HTMLDivElement>(null);
  const headerAnchorRef = useRef<HTMLDivElement>(null);
  const phasesButtonRef = useRef<HTMLButtonElement>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  useEffect(() => {
    if (!phasesFocusRequest) return;
    (phasesButtonRef.current ?? headerAnchorRef.current?.querySelector<HTMLElement>('button[aria-haspopup="menu"]'))?.focus();
  }, [phasesFocusRequest]);

  // The page's state verb (Raise invoice, Chase payment) can render nothing: only a button that is actually
  // there takes the one filled slot; otherwise Edit does.
  const primarySlotRef = useRef<HTMLSpanElement>(null);
  const [primaryRendered, setPrimaryRendered] = useState(false);
  useEffect(() => {
    const slot = primarySlotRef.current;
    if (!slot) { setPrimaryRendered(false); return; }
    const check = () => setPrimaryRendered(slot.querySelector('button, [data-testid=primary-action]') !== null);
    check();
    const observer = new MutationObserver(check);
    observer.observe(slot, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [primaryAction, isDesktopHeader]);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // contract_value inline-edit state.
  const [valueEditing, setValueEditing] = useState(false);
  const [valueDraft, setValueDraft] = useState('');
  // The contract-value lock disclosure: why THIS role cannot edit a won value (UIP-006).
  const [lockReasonOpen, setLockReasonOpen] = useState(false);
  // #513: the basis the new value is stated on. ⛔ Both start EMPTY on every open and are never
  // seeded — not from the stored row either. 0197's backfill wrote 'exclusive' onto every existing
  // project (arithmetically inert, but nobody chose it), so pre-filling from the row would re-assert
  // a marker no human ever stated — the exact silently-wrong-marker defect this issue removes. The
  // RPC demands the basis on every set for the same reason: restating the value restates the basis.
  const [taxTreatmentDraft, setTaxTreatmentDraft] = useState('');
  const [taxAmountDraft, setTaxAmountDraft] = useState('');
  // VAT eligibility is advisory UX only; the setter and database trigger remain authoritative.
  const [vatDraft, setVatDraft] = useState(true);
  // AC-PERF-001 (plan Step 1a): only the editor reads VAT editability, so the query is enabled by
  // `valueEditing`, not by mount. `beginValueEdit`'s refetch() still forces the fresh check (it
  // ignores `enabled`), and the stale-save path below is unchanged.
  const vatCheck = useProjectVatEditability(project.id, valueEditing);
  const vatLocked = vatCheck.isPending || vatCheck.isFetching || vatCheck.isError || vatCheck.data?.eligible !== true;
  const taxFields = useStandaloneTaxFields(valueDraft, taxTreatmentDraft, taxAmountDraft, setTaxAmountDraft, project.tax_rate == null ? '' : formatMoneyInputValue(project.tax_rate), `${project.tax_base_numerator ?? 1}/${project.tax_base_denominator ?? 1}`);
  // The audit-confirm holds the pending new value + its basis until the user confirms the SoD action.
  const [pendingValue, setPendingValue] = useState<PendingContractValue | null>(null);
  const [pendingValueExit, setPendingValueExit] = useState<PendingValueExit | null>(null);
  const valueDraftBaselineRef = useRef<ContractValueDraftBaseline | null>(null);

  const contract = project.contract_value ?? 0;
  const status = project.status as string;
  const isOnHand = ON_HAND_STATUSES.includes(status);
  // Model B (ADR-0020): a pre-win (pipeline) / terminal (lost) deal has no contract yet, so the
  // delivery summary (StatTiles: Contract/Committed/Actual/margin/Spend) and the contract-value
  // SoD editor are mounted only for the DELIVERY lens (on-hand ∪ internal). Pre-win, the deal's
  // figures live in the DealBand (Value / Win probability / Weighted) instead.
  const group = projectStatusGroup(project.status as never);
  const isDelivery = group === 'onHand' || group === 'internal';
  // QA PMO-012: a lead's value is an estimate. The same editor and database rule change it; only the words differ.
  const isLead = group === 'pipeline';
  const taxTreatmentOptions = useTaxTreatmentOptions();

  // D15 (OD-W5-C3-A): delivery-forward roles (Engineer) have the finance strip and SoD row
  // relocated to the Overview "Financial summary" aside. Finance-forward roles (Admin·Exec·Finance·PM)
  // keep the header unchanged. FE-only reprioritization — never hides RLS-permitted data.
  const moneyInScope = React.useContext(ProjectMoneyScopeContext);
  const isFinanceForward = hasFinanceView(realRole) && moneyInScope;
  const canEdit = may('edit', 'project');
  const canArchive = may('archive', 'project');
  const canDelete = may('delete', 'project'); // Admin-only (rbac-visibility §B2/§K).
  const canEditValue = may('editContractValue', 'project', { record: { status } });
  const canSetVat = may('setVatFlag', 'project');
  const canViewMoney = useMayViewProjectMoney();
  const canOpenCompany = may('view', 'company');
  const customerName = project.client ? companyDisplayName(project.client) : null;
  // #3709: the client's name opens its company page wherever it stands on the project page (the
  // list already links it); a role that may not open companies keeps the plain text.
  const customerValue = canOpenCompany && project.client ? (
    <CompanyNameLink companyId={project.client_id} name={customerName} className="inline font-normal text-primary-text" />
  ) : customerName;
  const taxDetailsNeeded = project.tax_rate == null
    || (project.tax_base_numerator ?? 1) !== 1 || (project.tax_base_denominator ?? 1) !== 1;

  const orderReference = project.customer_contract_ref
    ? project.contract_date
      ? t('projectDetail.header.poWithDate', 'PO {{ref}} ({{date}})', {
          ref: project.customer_contract_ref,
          date: formatDay(project.contract_date),
        })
      : t('projectDetail.header.po', 'PO {{ref}}', { ref: project.customer_contract_ref })
    : null;
  // Identity line (customer · project number, body colour), then the facts line (muted) from `facts`.
  // The position under the title says "customer", so the label is spoken only (sr-only).
  // A separator never starts or ends a line: each item carries its dot on its left, and the row sits 16px left of
  // an overflow-hidden box, so the dot of whichever item starts a line falls in the clipped gutter.
  const identityItem = 'relative min-w-0 break-words pl-4 before:absolute before:left-[5px] before:text-muted-foreground before:content-["·"]';
  const identityLine = customerValue ? (
    <span data-testid="project-identity-line" className="-my-1 block min-w-0 overflow-hidden py-1 text-control text-muted-foreground">
      <span className="-ml-4 flex min-w-0 flex-wrap items-baseline">
        {customerValue && (
          <span title={customerName ?? undefined} className={identityItem}>
            <span className="sr-only">{t('projects:filterBuilder.customer', 'Customer')} </span>{customerValue}
          </span>
        )}
      </span>
    </span>
  ) : null;
  const plainMeta = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {customerValue && <span className="font-medium text-foreground">{customerValue}</span>}
      {orderReference && <span>{orderReference}</span>}
    </div>
  );

  const valueDraftDirty = (() => {
    const baseline = valueDraftBaselineRef.current;
    return valueEditing && baseline !== null && (
      valueDraft !== baseline.value ||
      taxTreatmentDraft !== baseline.treatment ||
      taxAmountDraft !== baseline.taxAmount ||
      taxFields.rateRaw !== baseline.rate ||
      taxFields.baseRaw !== baseline.base ||
      (canSetVat && vatDraft !== baseline.vat)
    );
  })();

  useUnsavedChangesGuard({
    dirty: valueDraftDirty,
    guardHistory: true,
    onBlocked: (leave) => setPendingValueExit({ kind: 'leave', run: leave }),
  });

  const beginValueEdit = () => {
    // Seed the editor with the formatted figure ("5,000,000"), not the raw number. The tax fields
    // are deliberately NOT seeded — see the state declaration.
    const initialValue = project.contract_value == null ? '' : formatMoneyInputValue(project.contract_value);
    const initialRate = project.tax_rate == null ? '' : formatMoneyInputValue(project.tax_rate);
    const initialBase = `${project.tax_base_numerator ?? 1}/${project.tax_base_denominator ?? 1}`;
    const initialVat = project.subject_to_vat ?? true;
    valueDraftBaselineRef.current = {
      value: initialValue,
      treatment: '',
      taxAmount: '',
      rate: initialRate,
      base: initialBase,
      vat: initialVat,
    };
    setValueDraft(initialValue);
    setTaxTreatmentDraft('');
    setTaxAmountDraft('');
    setVatDraft(initialVat);
    void vatCheck.refetch();
    taxFields.setRateRaw(initialRate);
    taxFields.setBaseRaw(initialBase);
    setValueEditing(true);
  };

  React.useEffect(() => {
    if (editValueRequest > 0) beginValueEdit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a request counter, not a dependency
  }, [editValueRequest]);
  // The request comes from further down the page: focus brings the editor into view.
  const valueEditorRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (valueEditing && editValueRequest > 0) valueEditorRef.current?.querySelector('input')?.focus();
  }, [valueEditing, editValueRequest]);

  const cancelValueEditNow = () => {
    setValueEditing(false);
    setValueDraft('');
    setTaxTreatmentDraft('');
    setTaxAmountDraft('');
    valueDraftBaselineRef.current = null;
  };

  const cancelValueEdit = () => {
    if (valueDraftDirty) {
      setPendingValueExit({ kind: 'cancel', run: cancelValueEditNow });
      return;
    }
    cancelValueEditNow();
  };

  // #513: the ONE predicate. `stagedValue` is null exactly when the editor is not submittable —
  // no parsable value, or a value with no stated basis — and it drives BOTH the disabled Save and
  // the guard inside `onValueSave`, so the button state and the write guard cannot disagree.
  // The same locale-aware scale-2 parse drives eligibility and the eventual RPC payload.
  const parsedValue = parseMoneyInputAtScale(valueDraft, 2);
  const parsedTax = taxFields.facts;
  const valueDraftError = valueDraft.trim() && (parsedValue === null || parsedValue < 0)
    ? t('projectDetail.header.invalidContractValue', 'Enter a valid non-negative amount with no more than 2 decimal places.')
    : undefined;
  const stagedValue: PendingContractValue | null =
    parsedValue !== null && parsedValue >= 0 && parsedTax !== null
      ? { value: parsedValue, ...parsedTax, ...(canSetVat && !vatLocked && vatDraft !== (project.subject_to_vat ?? true) ? { subjectToVat: vatDraft } : {}) }
      : null;

  // Save the value. On a WON/on-hand project this is a segregation-of-duties action →
  // stage it for the audit confirm. Pre-win, commit straight away (no SoD confirm).
  const onValueSave = () => {
    if (!stagedValue) return;
    if (isOnHand) {
      setPendingValue(stagedValue);
    } else {
      void commitValue(stagedValue);
    }
  };

  const commitValue = async (next: PendingContractValue) => {
    try {
      await setContractValue.mutateAsync({ id: project.id, ...next });
      toast(
        isLead ? t('projectDetail.header.estimatedValueUpdated', 'Estimated value updated') : t('projectDetail.header.toast.contractValueUpdated', 'Contract value updated'),
        formatCurrency(next.value, project.currency),
        'success',
      );
      setValueEditing(false);
      setValueDraft('');
      setTaxTreatmentDraft('');
      setTaxAmountDraft('');
      setPendingValue(null);
      valueDraftBaselineRef.current = null;
    } catch (err) {
      const refusal = projectVatRefusal(err);
      if (refusal === 'live-invoice' || refusal === 'command-pending' || refusal === 'context-changed') {
        toast(
          t('projectDetail.header.vatStaleSave', 'PPN was not changed. The project\'s invoice state changed; refresh and try again when all invoices are cancelled and commands have settled.'),
          '',
          'warning',
        );
        void vatCheck.refetch();
      } else {
        const { headline, detail } = classifyMutationError(err);
        toast(headline, detail, 'warning');
      }
      setPendingValue(null);
    }
  };

  const onArchiveConfirm = async () => {
    try {
      await archive.mutateAsync(project.id);
      toast(t('projectDetail.header.toast.archived', 'Project archived'), project.name, 'success');
      setArchiveOpen(false);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  // Hard delete (Admin-only). On success the record no longer exists → route back to
  // the index. On a referenced-project block (23503) the classified toast points the
  // user at Archive instead; the confirm itself was left open is closed regardless.
  const onDeleteConfirm = async () => {
    try {
      await remove.mutateAsync(project.id);
      toast(t('projectDetail.header.toast.deleted', 'Project deleted'), project.name, 'success');
      setDeleteOpen(false);
      navigate('/projects');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
      setDeleteOpen(false);
    }
  };

  const canChangeValue = (isDelivery || isLead) && canEditValue && isFinanceForward;
  // Compact/drawer header: the same quiet lock-icon button as the full header's Contract tile
  // (ux/1110 option C — accessible name only, no visible words), in the action row.
  const showCompactContractLock = compact && isDelivery && isOnHand && isFinanceForward && !canEditValue && !valueEditing;
  const copyProjectLink = async () => {
    const href = `${window.location.origin}/projects/${project.id}`;
    try {
      await navigator.clipboard.writeText(href);
      toast(t('projectDetail.header.toast.linkCopied', 'Project link copied'), project.name, 'success');
    } catch {
      toast(t('projectDetail.header.toast.linkCopyFailed', 'Could not copy project link'), href, 'warning');
    }
  };
  // The state's own verb (Raise invoice, Chase payment) is the primary action when the page offers one;
  // otherwise Edit is. Edit stays one click away either way.
  // Phone keeps the header to one row: Edit moves into the menu there.
  // A delivery project's own verb is "Update phases" (owner, 2026-12-23): it takes the filled slot, and Edit the menu.
  const phasesButton = canEdit && onUpdatePhases && !primaryRendered ? (
    <Button ref={phasesButtonRef} variant="primary" size="sm" className="touch-target w-full sm:w-auto" onClick={onUpdatePhases}>
      <Icon name="pencil" />{t('projectDetail.delivery.manage', 'Update phases')}
    </Button>
  ) : undefined;
  const editInMenu = canEdit && (primaryRendered || Boolean(onUpdatePhases) || (compact && phone));
  const editButton = canEdit && !editInMenu ? (
    <Button variant="primary" size="sm" className="touch-target" onClick={onEditProject}>
      <Icon name="pencil" />{t('projectDetail.header.action.edit', 'Edit')}
    </Button>
  ) : undefined;
  // Keep the state action mounted even when it resolves to nothing, so the fallback can change with its reads.
  const headerPrimary = primaryAction ? <><span ref={primarySlotRef} className="inline-flex w-full empty:hidden sm:w-auto">{primaryAction}</span>{phasesButton ?? editButton}</> : phasesButton ?? editButton;
  const menuItems: RecordMenuItem[] = [
    ...(extraMenuItems ?? []).filter((item) => !item.danger),
    ...(compact ? [{ key: 'copy-link', label: t('projectDetail.header.copyLink', 'Copy link'), onSelect: () => void copyProjectLink() }] : []),
    ...(canEdit && onUpdatePhases && primaryRendered ? [{ key: 'phases', label: t('projectDetail.delivery.manage', 'Update phases'), onSelect: onUpdatePhases }] : []),
    ...(editInMenu ? [{ key: 'edit', label: t('projectDetail.header.action.edit', 'Edit'), onSelect: () => onEditProject?.() }] : []),
    ...(compact && (menuContent || (canViewMoney && project.tax_treatment) || showCompactContractLock) ? [{ key: 'details', label: t('projectDetail.header.projectDetails', 'Project details'), onSelect: () => setDetailsOpen(true) }] : []),
    ...(compact && canChangeValue ? [{ key: 'change-value', label: isLead ? t('projectDetail.header.changeEstimatedValue', 'Edit estimated value') : t('projectDetail.header.changeContractValue', 'Change contract value'), onSelect: () => beginValueEdit() }] : []),
    ...(incidentsHref ? [{ key: 'incidents', label: t('projectDetail.projectIncidents', 'Project incidents'), onSelect: () => navigate(incidentsHref) }] : []),
    ...(canArchive ? [{ key: 'archive', label: t('projectDetail.header.action.archive', 'Archive'), onSelect: () => setArchiveOpen(true) }] : []),
    ...(extraMenuItems ?? []).filter((item) => item.danger),
    ...(canDelete ? [{ key: 'delete', label: t('projectDetail.header.action.delete', 'Delete'), onSelect: () => setDeleteOpen(true), danger: true }] : []),
  ];
  const taxLabel = canViewMoney && project.tax_treatment;
  const phoneLockNote = showCompactContractLock;
  const hasDetails = compact && Boolean(menuContent || taxLabel || phoneLockNote);
  // Focus the details surface on opening, so its first fact does not automatically open a nested tooltip.
  // Tab still reaches each fact and control; Escape dismisses the details and restores its trigger.
  // The project's codes, status control and accounting link: a Base UI popover, not part of the action menu.
  const detailsPanel = hasDetails ? (
    <Popover open={detailsOpen} onOpenChange={(open) => {
      setDetailsOpen(open);
      if (!open) requestAnimationFrame(() => headerAnchorRef.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')?.focus());
    }}>
      <PopoverContent anchor={headerAnchorRef} ref={detailsPopupRef} initialFocus={detailsPopupRef} align="end" className="max-h-[min(80vh,36rem)] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto p-1">
        {detailsFacts && <div className="border-b border-border px-3 py-3">{detailsFacts}</div>}
        {menuContent && (
          <>
            <div id="project-menu-details" className="border-b border-border px-2 py-3">{menuContent}</div>
            {isDelivery && <div className="border-b border-border px-3 py-3">
              <p className="mb-2 text-sm font-medium text-muted-foreground">
                {t('projectDetail.header.changeDeliveryStatus', 'Change delivery status')}
              </p>
              <React.Suspense fallback={null}><ProjectStatusControl project={project} triggerVariant="outline" triggerSize="sm" /></React.Suspense>
            </div>}
            <div className="border-b border-border px-3 py-3">
              <React.Suspense fallback={null}><ProjectErpLink projectId={project.id} managerId={project.project_manager_id ?? null} /></React.Suspense>
            </div>
            <div className="border-b border-border px-3 py-3 empty:hidden">
              <React.Suspense fallback={null}><ProjectApprovalPins projectId={project.id} managerId={project.project_manager_id ?? null} /></React.Suspense>
            </div>
          </>
        )}
        {phoneLockNote && (
          <p className="px-3 py-2 text-control text-muted-foreground" data-testid="phone-contract-lock-note">
            {t('projectDetail.header.contractLocked', 'Contract value is locked for your role')}. {t('projectDetail.header.sodLockedNote', 'Once a project is won, the contract value is locked for your role. Only Executive or Finance can change it, and the change is recorded.')}
          </p>
        )}
        {taxLabel && (
          <div className="px-3 py-2">
            <TaxBasisLabel treatment={project.tax_treatment} taxRate={project.tax_rate}
              taxBaseNumerator={project.tax_base_numerator} taxBaseDenominator={project.tax_base_denominator}
              showDetails={taxDetailsNeeded} detailsMode="disclosure" />
          </div>
        )}
      </PopoverContent>
    </Popover>
  ) : undefined;
  const statusPill = <StatusPill record="project" state={status} />;
  // A running project only, and only for a person who may read its money: the verdict is made of money facts too.
  const healthPill = healthReads && isDelivery && isFinanceForward && canViewMoney ? <ProjectHealthPill project={project} reads={healthReads} /> : null;
  // The days past the end date sit under the project's dates in the facts row, not in a pill.
  const statusWithHealth = healthPill ? <span className="inline-flex min-w-0 flex-wrap items-center gap-2">{statusPill}{healthPill}</span> : statusPill;
  const compactMeta = <div className="flex min-w-0 flex-col gap-1">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{phone && <StatusDotProvider>{statusPill}{healthPill}</StatusDotProvider>}{identityLine}{project.code && <span className="record-id">{project.code}</span>}{orderReference && !notice && !(phone && !facts) && <span>{orderReference}</span>}</div>
  </div>;
  /** Existing explicit editor + role explanation; the idle value lives only in the metric. */
  const sodRow = isDelivery || (isLead && canEditValue) ? (
    <div
      ref={valueEditorRef}
      data-testid="contract-value-sod"
      className={`flex flex-wrap items-center gap-3 ${valueEditing ? 'py-1' : ''}`}
    >
      {valueEditing && isFinanceForward ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-[180px]">
            <NumberField
              label={isLead ? t('projectDetail.header.estimatedValue', 'Estimated value') : t('projectDetail.header.contractValue', 'Contract value')}
              prefix={currencySymbol(project.currency)}
              value={valueDraft}
              onChange={setValueDraft}
              error={valueDraftError}
              localeAware
            />
          </div>
          {/* #513: the contract value's tax basis — BOTH required, and the treatment has no
              pre-selected option. Without it the work-order drawdown compares this ceiling against
              order values on an unknown basis and UNDER-detects over-commitment (migration 0197).
              Options/placeholder/parse are single-sourced in src/lib/taxTreatment.ts so this form
              and the vendor-invoice forms cannot drift. */}
          <div className="w-[240px]">
            <SelectField
              label={t('projectDetail.header.taxTreatment', 'Tax treatment')}
              value={taxTreatmentDraft}
              onChange={setTaxTreatmentDraft}
              placeholder={taxTreatmentOptions.placeholder}
              options={taxTreatmentOptions.options}
              data-testid="contract-tax-treatment"
            />
          </div>
          <TaxRateFields fields={taxFields} />
          {canSetVat && (
            <div className="basis-full" data-testid="contract-vat-flag">
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={vatLocked ? (project.subject_to_vat ?? true) : vatDraft}
                  onChange={setVatDraft}
                  disabled={vatLocked}
                  label={t('projectDetail.header.subjectToVat', 'Subject to VAT (PPN)')}
                  labelledBy="contract-vat-flag-label"
                  describedBy="contract-vat-flag-hint"
                />
                <span
                  id="contract-vat-flag-label"
                  className={`text-sm text-foreground ${vatLocked ? '' : 'cursor-pointer'}`}
                  onClick={() => { if (!vatLocked) setVatDraft(!vatDraft); }}
                >
                  {t('projectDetail.header.subjectToVat', 'Subject to VAT (PPN)')}
                </span>
              </div>
              <p data-testid="contract-vat-flag-hint" className="text-sm text-muted-foreground">
                {vatCheck.isPending || vatCheck.isFetching
                  ? t('projectDetail.header.vatChecking', 'Checking whether PPN can be changed…')
                  : vatCheck.isError
                    ? t('projectDetail.header.vatUnavailable', 'PPN editability could not be checked. Retry the check.')
                    : !canSetVat
                      ? t('projectDetail.header.vatRoleReadOnly', 'Only Finance or Admin can change whether this project is subject to PPN.')
                      : vatCheck.data?.reason === 'vat-live-invoice'
                        ? t('projectDetail.header.vatLiveLocked', 'Locked while this project has an invoice that is not cancelled. Cancel every project invoice to change PPN.')
                        : vatCheck.data?.reason === 'vat-command-pending'
                          ? t('projectDetail.header.vatCommandLocked', 'Locked while an invoice command is in flight. Wait for it to settle; held commands need review.')
                          : vatCheck.data?.hasInvoices
                            ? t('projectDetail.header.vatCancelledHint', 'All project invoices are cancelled and no invoice command is in flight. You can change PPN for the next invoice; cancelled invoices keep their original tax.')
                            : t('projectDetail.header.vatEmptyHint', 'Editable until an invoice is raised. New invoices follow this setting.')}
              </p>
            </div>
          )}
          <div className="w-[160px]">
            <NumberField
              label={t('projectDetail.header.taxAmount', 'Tax amount')}
              prefix={currencySymbol(project.currency)}
              value={taxAmountDraft}
              readOnly={taxFields.hasRate}
              onChange={setTaxAmountDraft}
              localeAware
              data-testid="contract-tax-amount"
            />
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={onValueSave}
            disabled={stagedValue === null}
            loading={setContractValue.isPending}
          >
            {isLead ? t('projectDetail.header.saveEstimate', 'Save estimate') : t('projectDetail.header.action.save', 'Save')}
          </Button>
          <Button variant="ghost" size="sm" onClick={cancelValueEdit}>
            {t('projectDetail.header.action.cancel', 'Cancel')}
          </Button>
          {stagedValue === null && (
            <p
              data-testid="contract-tax-required-hint"
              className="basis-full text-sm text-muted-foreground"
            >
              {isLead
                ? t('projectDetail.header.estimateTaxHint', 'State the tax treatment and the tax amount for this estimate. Enter 0 if there is no tax.')
                : t('common:projectForm.taxRequiredHint', CONTRACT_TAX_REQUIRED_HINT)}
            </p>
          )}
        </div>
      ) : null}
      {isOnHand && canEditValue && isFinanceForward && valueEditing && (
        <span className="basis-full text-sm text-muted-foreground">
          {t(
            'projectDetail.header.sodEditableNote',
            'Changing the value on a won project is a segregation-of-duties action and is recorded.',
          )}
        </span>
      )}

    </div>
  ) : null;

  return (
    <>
      <div ref={headerAnchorRef}><RecordHeader
        clampNameOnMobile
        // The header's text starts on the panels' inset (one left edge), as on the claim record.
        panelInset
        icon={compact ? null : (projectDisplayName(project).trim().charAt(0) || '•').toUpperCase()}
        iconColor={projectIconColor()}
        name={<span title={project.name}>{projectDisplayName(project)}</span>}
        recordNumber={compact ? undefined : project.code}
        // On a phone the pill shares the identity row, as in the approved picture.
        status={compact && phone ? undefined : statusWithHealth}
        meta={compact ? compactMeta : plainMeta}
        metaFullWidth={compact}
        actionsOnTitleRow
        dockPrimaryOnMobile={compact}
        mobilePrimaryHidden={compact && !primaryRendered && !phasesButton}
        actions={compact ? undefined : secondaryAction}
        primaryAction={headerPrimary}
        menuItems={menuItems}
        menuLabel={t('projectDetail.header.projectActions', 'Project actions')}
        holder={holder}
        factsRow={compact ? facts : undefined}
      >{notice}</RecordHeader></div>
      {detailsPanel}
      {compact && secondaryAction}

      {/* UIP-006: one compact read strip, with the explicit edit/lock next to Contract.
          The editor and its confirm remain unchanged; no finance or authority changes. */}
      {compact && valueEditing && isFinanceForward && <InsetSection as="div" variant="plain" className="mb-4">{sodRow}</InsetSection>}
      {!compact && isDelivery && isFinanceForward && (
        <>
          <ProjectFinancialSummary
            project={project}
            committedSpend={committedSpend}
            committedOtherCurrencies={committedOtherCurrencies}
            commitmentSource={commitmentSource}
            ledgerBasis={ledgerBasis}
            commitmentPending={commitmentPending}
            commitmentError={commitmentError}
            isOnHand={isOnHand}
            isFinanceForward={isFinanceForward}
            canViewActual={canViewMoney}
            canEditValue={canEditValue}
            valueEditing={valueEditing}
            lockReasonOpen={lockReasonOpen}
            onToggleLockReason={() => setLockReasonOpen(open => !open)}
            onBeginValueEdit={beginValueEdit}
          />
          {isOnHand && !(canEditValue && isFinanceForward) && !valueEditing && (
            <div data-testid="contract-value-lock-lane" className="mb-1" hidden={!lockReasonOpen}>
              <p id="contract-value-lock-reason" data-testid="contract-value-lock-reason" className="text-control text-muted-foreground">
                {t('projectDetail.header.sodLockedNote', 'Once a project is won, the contract value is locked for your role. Only Executive or Finance can change it, and the change is recorded.')}
              </p>
            </div>
          )}
          <div className={valueEditing ? 'mb-2' : undefined}>{sodRow}</div>
        </>
      )}

      {/* Delivery-forward roles (Engineer): the finance strip and SoD row are relocated
          INTO the Overview "Financial summary" section (rendered in OverviewTab, below the
          tab bar). Nothing is mounted here so the Engineer header ends at the delivery-meta
          row — no finance above the tab bar (D15, OD-W5-C3-A). */}

      {/* Archive confirm (destructive tone — leaves the active list). */}
      <ConfirmDialog
        open={archiveOpen}
        tone="destructive"
        title={t('projectDetail.header.archiveConfirm.title', 'Archive {{name}}?', {
          name: project.name,
        })}
        description={t(
          'projectDetail.header.archiveConfirm.body',
          'It will be hidden from the default project list. Existing references stay intact. You can restore it later.',
        )}
        confirmLabel={t('projectDetail.header.archiveConfirm.confirm', 'Archive project')}
        loading={archive.isPending}
        onConfirm={onArchiveConfirm}
        onCancel={() => setArchiveOpen(false)}
      />

      {/* Hard-delete confirm (destructive tone, Admin-only). Names the irreversibility +
          recommends Archive as the recoverable alternative (error-recovery). */}
      <ConfirmDialog
        open={deleteOpen}
        tone="destructive"
        title={t('projectDetail.header.deleteConfirm.title', 'Delete {{name}}?', {
          name: project.name,
        })}
        description={t(
          'projectDetail.header.deleteConfirm.body',
          "This permanently removes the project and its budget, tasks, and documents. It can't be undone, and a project with procurement or logged time can't be deleted. Archive it instead if you only need to hide it.",
        )}
        confirmLabel={t('projectDetail.header.deleteConfirm.confirm', 'Delete project')}
        loading={remove.isPending}
        onConfirm={onDeleteConfirm}
        onCancel={() => setDeleteOpen(false)}
      />

      {/* contract_value SoD audit confirm (default tone) — names the SoD reason in the body. */}
      <ConfirmDialog
        open={pendingValue !== null}
        tone="default"
        title={t('projectDetail.header.contractValueConfirm.title', 'Change the contract value?')}
        description={
          pendingValue !== null ? (
            <>
              {/* ⚑ The note that used to sit here said <Trans> was impossible because the unit
                  runner never initialises i18next. The #526 review added an i18next instance to
                  test/setup.ts, so it has been possible since — the block outlived its cause
                  (#575). ONE sentence, never five gluable fragments: Indonesian reorders this and
                  fragments cannot be reordered.
                  ⚑ The basis word is a KEY, not the raw column value. `pendingValue.taxTreatment`
                  is the English enum 'inclusive'/'exclusive'; interpolating it raw drops an
                  untranslated English word into an Indonesian sentence. Two literal keys, never
                  one built from the value — a computed key reads as an orphan to the gate. */}
              {/* ⚑ The <5> slot is TaxBasisLabel ITSELF, not a copy of its ternary. That component
                  refuses to render an unknown treatment on purpose — 0197 pairs a NULL basis with
                  a zero contract value — and a ternary is not exhaustiveness-checked, so a third
                  state would put a confidently WRONG basis in a segregation-of-duties confirm. */}
              <Trans
                i18nKey="projectDetail.header.contractValueConfirm.body"
                defaults="You are changing the contract value of a won project from <1>{{from}}</1> to <3>{{to}}</3>, stated as <5></5> of <7>{{tax}}</7> tax."
                values={{
                  from: formatCurrency(contract, project.currency),
                  to: formatCurrency(pendingValue.value, project.currency),
                  tax: formatCurrency(pendingValue.taxAmount, project.currency),
                }}
                components={{
                  1: <b className="tabular text-foreground" />,
                  3: <b className="tabular text-foreground" />,
                  5: <TaxBasisLabel treatment={pendingValue.taxTreatment} taxRate={pendingValue.taxRate} taxBaseNumerator={pendingValue.taxBaseNumerator} taxBaseDenominator={pendingValue.taxBaseDenominator} className="text-sm text-foreground" />,
                  7: <b className="tabular text-foreground" />,
                }}
              />
              <GateNotice variant="blocked" className="mt-3">
                {t(
                  'projectDetail.header.contractValueConfirm.notice',
                  'Changing the contract value on a won project is a segregation of duties action and is recorded against your name, the date, and the previous value.',
                )}
              </GateNotice>
            </>
          ) : (
            ''
          )
        }
        confirmLabel={t('projectDetail.header.contractValueConfirm.confirm', 'Change and record')}
        loading={setContractValue.isPending}
        onConfirm={() => pendingValue !== null && void commitValue(pendingValue)}
        onCancel={() => setPendingValue(null)}
      />

      <UnsavedChangesDialog
        open={pendingValueExit !== null}
        onDiscard={() => {
          const exit = pendingValueExit;
          setPendingValueExit(null);
          exit?.run();
        }}
        onKeepEditing={() => setPendingValueExit(null)}
      />
    </>
  );
};

export default ProjectDetailHeader;
