import { parseExactCents, formatExactCents } from './exactDecimal';
import type { BillingKind } from './billingKind';
import { formatExactMoney } from './format';
import { getNumberLocale } from './locale/activeLocale';
import type { CanonicalBudgetReading, ProjectMoneyRead } from './db/projectMoney';

export type ExactMoney = string;

export interface InvoiceFinanceBucket {
  currency: string;
  invoice_count: number;
  invoiced: ExactMoney | null;
  settled: ExactMoney | null;
  outstanding: ExactMoney | null;
  missing_amount: number;
  missing_outstanding: number;
  tax_basis: 'inclusive' | 'exclusive' | 'mixed';
  work_revenue: ExactMoney | null;
  missing_work: number;
}

export type ReceiptCashReason = 'allocation-unreported' | 'allocation-unresolved' | 'allocation-invalid'
  | 'currency-mismatch' | 'ambiguous-withholding' | 'source-inconsistent' | 'invoice-lifecycle' | 'posting-unconfirmed';

export type ProjectReceiptCash =
  | { state: 'known'; buckets: Array<{ currency: string; amount: ExactMoney }>; receipt_count: number }
  | { state: 'incomplete'; buckets: []; receipt_count: number; reasons: ReceiptCashReason[] }
  | { state: 'unavailable'; buckets: []; reason: 'not-reported' | 'invalid-reading' };

export interface ContractExcessContributor {
  invoice_id: string;
  invoice_number: string | null;
  invoice_date: string | null;
  /** Normalized contribution on the contract's tax basis (exact decimal text). */
  contribution: ExactMoney;
}
export type ContractExcess =
  | { state: 'known'; amount: ExactMoney; contractBilling: ExactMoney; contributors: ContractExcessContributor[] }
  | { state: 'incomplete'; amount: ExactMoney };

/** Priced approved hours from the start date. The amount is already inside `actuals.total` and the Labor category. */
export interface ProjectLabourCost {
  from: string;
  /** Null, with `unknown` true, when the project has another currency than the rates. */
  amount: ExactMoney | null;
  hours: string;
  unpriced_hours: string;
  unknown: boolean;
}

export interface ProjectFinances {
  project_id: string;
  cash_received?: ProjectReceiptCash;
  /** #1471: present only when comparable Contract billing exceeds a known contract value. Absent on a payload from before 0410. */
  contract_excess?: ContractExcess | null;
  contract_invoiced: ExactMoney | null;
  remaining_to_invoice: ExactMoney | null;
  invoices: InvoiceFinanceBucket[];
  budget: null | {
    id: string;
    name: string;
    version: number;
    status: 'Active' | 'Draft';
    currency: string;
    amount: ExactMoney | null;
  };
  actuals: {
    /** Labour in project cost; absent while the organisation does not count it. */
    labour?: ProjectLabourCost;
    currency: string | null;
    as_of: string | null;
    total: ExactMoney | null;
    /** #1271 (0376): `total` = tagged (ERP project) + attributed (cost rule). Absent on a payload from before 0376. */
    tagged_total?: ExactMoney | null;
    attributed_total?: ExactMoney | null;
    /** #1519 (0473, OQ-3): the hire-rate equipment charge already inside `total`, stated separately. Absent on a payload
     *  from before 0473; null when the charge exists but cannot be stated (an unmapped category). */
    equipment_charge_total?: ExactMoney | null;
    excludes_restricted_rows: boolean;
    /** Paid spending with no budget category (PMO paid-purchase basis): its amount, null when it cannot be stated
     *  in the project currency; absent when there is none. `total` is unknown while it exists. */
    uncategorized?: { amount: ExactMoney | null } | null;
    categories: Array<{
      category: string;
      mapped: boolean;
      amount: ExactMoney | null;
      tagged_amount?: ExactMoney | null;
      attributed_amount?: ExactMoney | null;
      /** #1519 (0473, OQ-3): this category's share of the hire-rate equipment charge. Absent before 0473. */
      equipment_charge_amount?: ExactMoney | null;
    }>;
  };
}

export type Margin =
  | { amount: ExactMoney; reason: null }
  | { amount: null; reason: 'different-currencies' | 'work-unavailable' | 'actuals-unavailable' | 'restricted-rows' };

export type CanonicalMarginCoverage = {
  basis: ActualPosition['basis'];
  readSucceeded: boolean;
  complete: boolean;
};

export type ActualPosition = {
  amount: ExactMoney | null;
  currency: string | null;
  asOf: string | null;
  basis: 'pmo' | 'erp' | 'unavailable';
  complete: boolean;
};

export type ProjectMoneyPositionInput = {
  projectCurrency: string;
  contractValue: number | null;
  activeBudget: number | undefined;
  ledgerBasis: ActualPosition['basis'];
  /**
   * PMO basis only: the recorded spend on the Budget tab's Spent basis (pre-tax paid purchases + the hire charge).
   * It used to carry the full ordered purchase total, which is what made a half-paid order read as fully spent
   * (#1739). The open remainder is a separate figure — see `deriveBudgetConsumption`.
   */
  pmoSpent: number | string | undefined;
  pmoSpentPending: boolean;
  pmoSpentError: boolean;
  pmoSpentComplete?: boolean;
  actuals: ProjectFinances['actuals'] | undefined;
};

export type ProjectMoneyPosition = {
  actual: ActualPosition;
  headlineState: 'available' | 'loading' | 'partial' | 'unavailable';
  coverage: { kind: 'pmo' | 'complete' | 'partial' | 'unavailable'; mapped: number; total: number };
  comparableActual: number | null;
  contractAfterCost: ExactMoney | null;
  contractAfterCostTone: 'neg' | 'pos' | undefined;
  spendPercent: number | null;
};

export function deriveActualPosition(input: {
  ledgerBasis: 'pmo' | 'erp' | 'unavailable';
  pmoSpent: number | string | undefined;
  pmoSpentPending: boolean;
  pmoSpentError: boolean;
  pmoSpentComplete?: boolean;
  projectCurrency: string;
  actuals: ProjectFinances['actuals'] | undefined;
}): ActualPosition {
  if (input.ledgerBasis === 'pmo') {
    const units = typeof input.pmoSpent === 'string' ? moneyUnits(input.pmoSpent)
      : input.pmoSpent !== undefined && Number.isFinite(input.pmoSpent)
        ? BigInt(Math.round(input.pmoSpent * 100)) : null;
    if (input.pmoSpentPending || input.pmoSpentError || input.pmoSpentComplete === false || units === null) {
      return { amount: null, currency: input.projectCurrency, asOf: null, basis: 'pmo', complete: false };
    }
    return { amount: moneyText(units), currency: input.projectCurrency, asOf: null, basis: 'pmo', complete: true };
  }
  if (input.ledgerBasis === 'unavailable') {
    return { amount: null, currency: null, asOf: null, basis: 'unavailable', complete: false };
  }
  const actuals = input.actuals;
  if (!actuals || !hasCompleteActuals(actuals)) {
    return { amount: null, currency: actuals?.currency ?? null, asOf: actuals?.as_of ?? null, basis: 'erp', complete: false };
  }
  return { amount: actuals.total, currency: actuals.currency, asOf: actuals.as_of, basis: 'erp', complete: true };
}

export function buildProjectMoneyPosition(input: ProjectMoneyPositionInput): ProjectMoneyPosition {
  const actual = deriveActualPosition(input);
  const categories = input.actuals?.categories ?? [];
  const mapped = categories.filter((row) => row.mapped).length;
  const coverage: ProjectMoneyPosition['coverage'] = {
    kind: actual.basis === 'pmo'
      ? 'pmo'
      : categories.length === 0
        ? 'unavailable'
        : mapped === categories.length && !input.actuals?.excludes_restricted_rows
          ? 'complete'
          : 'partial',
    mapped,
    total: categories.length,
  };
  const comparableActual = actual.complete && actual.currency === input.projectCurrency && actual.amount !== null
    ? Number(actual.amount)
    : null;
  const contractAfterCost = actual.complete
    ? deriveContractRemainingFromPosition(input.contractValue, actual, input.projectCurrency)
    : null;
  const remainingUnits = contractAfterCost === null ? null : moneyUnits(contractAfterCost);
  const contractAfterCostTone = remainingUnits === null ? undefined : remainingUnits < 0n ? 'neg' : 'pos';
  const headlineState: ProjectMoneyPosition['headlineState'] = actual.complete && actual.amount !== null && actual.currency
    ? 'available'
    : input.ledgerBasis === 'pmo' && input.pmoSpentPending
      ? 'loading'
      : categories.some((row) => !row.mapped) || input.actuals?.excludes_restricted_rows
        ? 'partial'
        : 'unavailable';
  const spendPercent = comparableActual !== null && (input.activeBudget ?? 0) > 0
    ? Math.round((comparableActual / (input.activeBudget ?? 0)) * 100)
    : null;

  return {
    actual,
    headlineState,
    coverage,
    comparableActual,
    contractAfterCost,
    contractAfterCostTone,
    spendPercent,
  };
}

/**
 * The one budget-consumption figure — what a single-figure budget surface is allowed to show (#1739).
 *
 * S03 owns the amount and completeness rule. This adapter only projects its canonical reading; callers must not
 * reconstruct consumption from category sums or from the older collection payload.
 */
export function deriveBudgetConsumption(reading: CanonicalBudgetReading | null | undefined): { amount: ExactMoney | null; complete: boolean } {
  const complete = reading?.complete === true && reading.consumption !== null;
  return { amount: complete ? reading.consumption : null, complete };
}

/** Budget used is recorded spending as a share of the active budget. */
export function projectBudgetUsedPercent(reading: CanonicalBudgetReading | null | undefined, projectCurrency?: string | null): number | null {
  return projectBudgetSpentPercent(reading, projectCurrency);
}

/** Remaining budget after known spending and open orders; missing inputs stay unknown. */
export function budgetLeftAfterOrders(budget: number | null, spent: number | null, committed: number | null): number | null {
  if (budget === null || spent === null || committed === null) return null;
  const b = parseExactCents(String(budget));
  const s = parseExactCents(String(spent));
  const c = parseExactCents(String(committed));
  if (b === null || s === null || c === null) return null;
  const remaining = b - s - c;
  if (remaining > BigInt(Number.MAX_SAFE_INTEGER) || remaining < BigInt(Number.MIN_SAFE_INTEGER)) return null;
  return Number(remaining) / 100;
}

/** Recorded spending as a share of the same before-tax active budget, using exact minor units. */
export function projectBudgetSpentPercent(reading: CanonicalBudgetReading | null | undefined, projectCurrency?: string | null): number | null {
  if (!reading || !reading.currency || reading.currency !== reading.budgetCurrency
    || (projectCurrency != null && reading.currency !== projectCurrency)) return null;
  const spent = reading.spent === null ? null : parseExactCents(reading.spent);
  const budget = reading.activeBudgetAmount === null ? null : parseExactCents(reading.activeBudgetAmount);
  if (spent === null || budget === null || budget <= 0n) return null;
  const magnitude = spent >= 0n ? spent : -spent;
  const roundedMagnitude = (magnitude * 100n + budget / 2n) / budget;
  const rounded = spent >= 0n ? roundedMagnitude : -roundedMagnitude;
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER) || rounded < BigInt(Number.MIN_SAFE_INTEGER)) return null;
  return Number(rounded);
}

/** A headline Actual is trustworthy only when every required category is covered. */
function categoriesComplete(
  actuals: ProjectFinances['actuals'],
  budgetedCategories?: readonly string[],
): boolean {
  const required = budgetedCategories?.length
    ? actuals.categories.filter((category) => budgetedCategories.includes(category.category))
    : actuals.categories;
  return actuals.currency !== null
    && actuals.total !== null
    && required.length > 0
    && required.every((category) => category.mapped && category.amount !== null)
    && !actuals.excludes_restricted_rows;
}

export function hasCompleteActuals(
  actuals: ProjectFinances['actuals'],
  budgetedCategories?: readonly string[],
): boolean {
  return isActualComplete({ basis: 'erp', readSucceeded: true, actuals, budgetedCategories });
}

/** PO-basis completeness is the successful read itself; an empty PO set is known zero. */
export function isActualComplete(input: {
  basis: 'pmo' | 'erp' | 'unavailable';
  readSucceeded: boolean;
  complete?: boolean | null;
  actuals?: ProjectFinances['actuals'] | null;
  categories?: ReadonlyArray<{ category: string; mapped: boolean; amount: string | null }>;
  excludesRestrictedRows?: boolean;
  coverageCount?: number | null;
  coverageTotal?: number | null;
  budgetedCategories?: readonly string[];
}): boolean {
  if (input.basis === 'pmo') return input.readSucceeded && input.complete !== false;
  if (input.basis !== 'erp' || !input.readSucceeded) return false;
  if (input.complete !== null && input.complete !== undefined) return input.complete;
  if (input.actuals) return categoriesComplete(input.actuals, input.budgetedCategories);
  if (input.coverageTotal !== null && input.coverageTotal !== undefined) {
    return input.coverageTotal > 0 && input.coverageCount !== null && input.coverageCount !== undefined
      && input.coverageCount >= input.coverageTotal && !input.excludesRestrictedRows;
  }
  const categories = input.categories ?? [];
  return categories.length > 0
    && categories.every((category) => category.mapped && category.amount !== null)
    && !input.excludesRestrictedRows;
}

/**
 * ONE Actual figure for one project in a COLLECTION read — the Projects table and the Cards view
 * both render this, so the two views cannot disagree (#2060).
 *
 * ⚑ The completeness verdict is the collection read's own `actuals.complete` (0493/0700: whether
 * every category the project's ACTIVE BUDGET carries has a mapped ledger amount). It is NOT
 * re-derived here from `actuals.categories`: that list enumerates the whole `budget_category` enum
 * (project_mapped_actuals unnests it), so it always carries categories this org never mapped
 * ('Overheads', 'Travel & accommodation', …). Judging coverage by that list made every project look
 * partial, which is what blanked the table's Actual column while the cards showed the figure.
 *
 * A withheld figure is never a blank cell: `state` tells the surface whether to explain it as
 * partial or unknown, and both render the em dash.
 */
export type CollectionActualPosition = {
  /** The whole-unit display figure (FR-L10N-020), or null when none can be trusted. */
  text: string | null;
  amount: ExactMoney | null;
  currency: string;
  /**
   * available · partial (a budgeted category's amount is unmapped/unreadable) · unknown (no
   * trustworthy total: none recorded, another currency, restricted rows) · unavailable (the
   * collection read is pending, failed, or absent — nothing to say about this row yet).
   */
  state: 'available' | 'partial' | 'unknown' | 'unavailable';
  /** Withheld because ledger rows were excluded by the restriction rule. */
  restricted: boolean;
};

export function deriveCollectionActual(input: {
  projectCurrency: string;
  money: ProjectMoneyRead | undefined;
  moneyPending?: boolean;
  moneyError?: boolean;
}): CollectionActualPosition {
  const { money, projectCurrency } = input;
  if (input.moneyPending || input.moneyError || !money) {
    return { text: null, amount: null, currency: projectCurrency, state: 'unavailable', restricted: false };
  }
  const basis = money.ledgerBasis ?? 'erp';
  const currency = money.actuals.currency || projectCurrency;
  const restricted = money.actuals.excludesRestrictedRows === true;
  // PMO spend is stated in the project's own currency; a cached figure in another one is not this project's Actual.
  const readSucceeded = basis !== 'pmo' || money.actuals.currency === projectCurrency;
  const complete = isActualComplete({
    basis,
    readSucceeded,
    complete: money.actuals.complete,
    categories: money.actuals.categories,
    excludesRestrictedRows: money.actuals.excludesRestrictedRows,
  });
  const amount = complete ? money.actuals.total : null;
  const text = amount === null ? null : formatExactMoney(amount, currency, getNumberLocale(), { wholeUnits: true });
  if (text !== null) return { text, amount, currency, state: 'available', restricted: false };
  const partial = basis === 'erp'
    && money.actuals.categories.some((category) => !category.mapped || category.amount == null);
  return { text: null, amount: null, currency, state: partial ? 'partial' : 'unknown', restricted };
}

export function deriveContractRemainingFromPosition(
  contractValue: number | null,
  actual: { amount: ExactMoney | null; currency: string | null },
  currency: string,
): ExactMoney | null {
  if (contractValue === null || !Number.isFinite(contractValue) || actual.currency !== currency) return null;
  const contract = moneyUnits(String(contractValue));
  const cost = moneyUnits(actual.amount);
  return contract === null || cost === null ? null : moneyText(contract - cost);
}

/** Signed whole-unit display money (#1437): the minus stays exact, cents do not survive to a display surface. */
export function formatSignedExactMoney(value: ExactMoney, currency: string, locale: string): string | null {
  const units = moneyUnits(value);
  if (units === null) return null;
  const formatted = formatExactMoney(moneyText(units < 0n ? -units : units), currency, locale, { wholeUnits: true });
  // A magnitude that rounds to zero loses its sign (−0.49 → "$0", never "−$0"), matching formatExactMoney.
  return formatted === null ? null : `${units <= -50n ? '−' : ''}${formatted}`;
}

export interface AssignInvoiceProjectInput {
  siId: string;
  projectId: string;
  oldProjectId: string | null;
  /** #1471: with the same project this is the kind-only correction; omitted = leave the stored kind. */
  billingKind?: BillingKind;
}

export function moneyUnits(value: ExactMoney | null): bigint | null {
  return value === null ? null : parseExactCents(value);
}

export function moneyText(units: bigint): ExactMoney {
  return formatExactCents(units);
}

export interface ContractInvoiceFigure {
  amount: ExactMoney | null;
  denominator: ExactMoney | null;
  percentage: number | null;
}

/** Selects the contract drawdown reading and denominator from the authoritative finance projection. */
export function selectContractInvoiceFigure(
  reading: Pick<ProjectFinances, 'contract_invoiced' | 'remaining_to_invoice'> | null | undefined,
): ContractInvoiceFigure {
  const amount = reading?.contract_invoiced ?? null;
  const amountUnits = moneyUnits(amount);
  const remainingUnits = moneyUnits(reading?.remaining_to_invoice ?? null);
  if (amountUnits === null || remainingUnits === null) return { amount, denominator: null, percentage: null };

  const denominatorUnits = amountUnits + remainingUnits;
  const denominator = moneyText(denominatorUnits);
  if (denominatorUnits <= 0n) return { amount, denominator, percentage: null };

  const scaled = amountUnits * 100n;
  const magnitude = scaled < 0n ? -scaled : scaled;
  const roundedMagnitude = (magnitude + denominatorUnits / 2n) / denominatorUnits;
  if (amountUnits < 0n && roundedMagnitude === 0n) return { amount, denominator, percentage: null };
  if (roundedMagnitude > BigInt(Number.MAX_SAFE_INTEGER)) return { amount, denominator, percentage: null };
  const percentage = Number(scaled < 0n ? -roundedMagnitude : roundedMagnitude);
  return { amount, denominator, percentage };
}

const receiptCashReasons: readonly ReceiptCashReason[] = [
  'allocation-unreported', 'allocation-unresolved', 'allocation-invalid', 'currency-mismatch',
  'ambiguous-withholding', 'source-inconsistent', 'invoice-lifecycle', 'posting-unconfirmed',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The excess is always derived from `remaining_to_invoice` (so a negative is never shown bare); the contributor
 *  detail is trusted only if it reconciles exactly to the contract billing and to that excess. */
export function parseContractExcess(raw: unknown, remaining: ExactMoney | null): ContractExcess | null {
  const remainingUnits = moneyUnits(remaining);
  if (remainingUnits === null || remainingUnits >= 0n) return null;
  const amount = moneyText(-remainingUnits);
  const incomplete: ContractExcess = { state: 'incomplete', amount };
  if (!isRecord(raw) || typeof raw.amount !== 'string' || typeof raw.contract_billing !== 'string'
      || !Array.isArray(raw.contributors)) return incomplete;
  if (moneyUnits(raw.amount) !== -remainingUnits) return incomplete;
  const billing = moneyUnits(raw.contract_billing);
  const contributors: ContractExcessContributor[] = [];
  let sum = 0n;
  for (const c of raw.contributors) {
    if (!isRecord(c) || typeof c.invoice_id !== 'string' || typeof c.contribution !== 'string') return incomplete;
    const units = moneyUnits(c.contribution);
    if (units === null) return incomplete;
    sum += units;
    contributors.push({ invoice_id: c.invoice_id,
      invoice_number: typeof c.invoice_number === 'string' ? c.invoice_number : null,
      invoice_date: typeof c.invoice_date === 'string' ? c.invoice_date : null, contribution: c.contribution });
  }
  if (billing === null || sum !== billing || contributors.length === 0) return incomplete;
  return { state: 'known', amount, contractBilling: raw.contract_billing, contributors };
}

function isReceiptCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function unavailableCash(reason: 'not-reported' | 'invalid-reading'): ProjectReceiptCash {
  return { state: 'unavailable', buckets: [], reason };
}

/** Parse only the additive cash field; malformed cash never invalidates otherwise sound finance readings. */
export function parseProjectReceiptCash(value: unknown): ProjectReceiptCash {
  if (value === undefined) return unavailableCash('not-reported');
  if (!isRecord(value) || !isReceiptCount(value.receipt_count) || !Array.isArray(value.buckets)) {
    return unavailableCash('invalid-reading');
  }

  if (value.state === 'known') {
    const currencies = new Set<string>();
    const buckets: Array<{ currency: string; amount: ExactMoney }> = [];
    for (const item of value.buckets) {
      if (!isRecord(item) || typeof item.currency !== 'string' || !/^[A-Z]{3}$/.test(item.currency)
        || currencies.has(item.currency) || typeof item.amount !== 'string' || item.amount.startsWith('-')) {
        return unavailableCash('invalid-reading');
      }
      const units = moneyUnits(item.amount);
      if (units === null || units < 0n) return unavailableCash('invalid-reading');
      currencies.add(item.currency);
      buckets.push({ currency: item.currency, amount: item.amount });
    }
    return { state: 'known', buckets, receipt_count: value.receipt_count };
  }

  if (value.state === 'incomplete') {
    if (value.buckets.length !== 0 || !Array.isArray(value.reasons) || value.reasons.length === 0) {
      return unavailableCash('invalid-reading');
    }
    const reasons: ReceiptCashReason[] = [];
    for (const reason of value.reasons) {
      if (typeof reason !== 'string' || !receiptCashReasons.includes(reason as ReceiptCashReason) || reasons.includes(reason as ReceiptCashReason)) {
        return unavailableCash('invalid-reading');
      }
      reasons.push(reason as ReceiptCashReason);
    }
    return { state: 'incomplete', buckets: [], receipt_count: value.receipt_count, reasons };
  }

  return unavailableCash('invalid-reading');
}

/**
 * #1271 AC-3: the attributed part of an actual, or null when there is none to show. Screens without cost rules
 * (attributed zero, absent, or not a readable amount) stay exactly as they were — the split appears only when
 * attributed cost is nonzero. `tagged` is returned only when it is itself a readable amount.
 */
export function attributedSplit(value: { tagged?: ExactMoney | null; attributed?: ExactMoney | null }):
  { attributed: ExactMoney; tagged: ExactMoney | null } | null {
  const attributed = moneyUnits(value.attributed ?? null);
  if (attributed === null || attributed === 0n) return null;
  return { attributed: value.attributed as ExactMoney, tagged: moneyUnits(value.tagged ?? null) === null ? null : (value.tagged as ExactMoney) };
}

export function deriveMargin(
  bucket: InvoiceFinanceBucket,
  actuals: ProjectFinances['actuals'],
  coverage?: CanonicalMarginCoverage,
): Margin {
  if (actuals.currency && bucket.currency !== actuals.currency) return { amount: null, reason: 'different-currencies' };
  if (actuals.excludes_restricted_rows) return { amount: null, reason: 'restricted-rows' };
  const revenue = moneyUnits(bucket.work_revenue);
  if (revenue === null || bucket.missing_work > 0) return { amount: null, reason: 'work-unavailable' };
  // The shipped all-categories check always applies; canonical coverage can only narrow it further.
  // PMO-ledger cost is committed POs, not cost incurred, so it never yields a margin.
  const canonicalComplete = !coverage
    || (coverage.basis === 'erp' && coverage.readSucceeded && coverage.complete);
  if (!hasCompleteActuals(actuals) || !canonicalComplete) return { amount: null, reason: 'actuals-unavailable' };
  const cost = moneyUnits(actuals.total);
  if (cost === null || !actuals.currency) return { amount: null, reason: 'actuals-unavailable' };
  return { amount: moneyText(revenue - cost), reason: null };
}

export function isProjectFinances(value: unknown): value is Omit<ProjectFinances, 'cash_received'> {
  const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
  const exact = (v: unknown) => v === null || (typeof v === 'string' && moneyUnits(v) !== null);
  const count = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  const currency = (v: unknown) => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
  const uuid = (v: unknown) => typeof v === 'string'
    && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
  if (!object(value) || !uuid(value.project_id) || !exact(value.contract_invoiced) || !exact(value.remaining_to_invoice)
    || !Array.isArray(value.invoices) || !value.invoices.every((v) => object(v) && currency(v.currency)
      && count(v.invoice_count) && count(v.missing_amount) && count(v.missing_outstanding) && count(v.missing_work)
      && ['inclusive', 'exclusive', 'mixed'].includes(String(v.tax_basis)) && exact(v.invoiced) && exact(v.settled)
      && exact(v.outstanding) && exact(v.work_revenue))) return false;
  const budget = value.budget;
  if (budget !== null && (!object(budget) || !uuid(budget.id) || typeof budget.name !== 'string' || !count(budget.version)
    || (budget.status !== 'Active' && budget.status !== 'Draft') || !currency(budget.currency) || !exact(budget.amount))) return false;
  const hours = (v: unknown) => typeof v === 'string' && /^\d+(\.\d+)?$/.test(v);
  const labour = (v: unknown) => v === undefined || (object(v) && typeof v.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.from)
    && exact(v.amount) && hours(v.hours) && hours(v.unpriced_hours) && typeof v.unknown === 'boolean' && (v.amount === null) === v.unknown);
  const actuals = value.actuals;
  return object(actuals) && labour(actuals.labour) && (actuals.currency === null || currency(actuals.currency))
    && (actuals.as_of === null || (typeof actuals.as_of === 'string' && Number.isFinite(Date.parse(actuals.as_of))))
    && exact(actuals.total) && typeof actuals.excludes_restricted_rows === 'boolean' && Array.isArray(actuals.categories)
    && actuals.categories.every((v) => object(v) && typeof v.category === 'string'
      && typeof v.mapped === 'boolean' && exact(v.amount));
}

export { formatExactMoney };
