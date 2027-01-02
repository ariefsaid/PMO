import { useAreaHelp } from './useAreaHelp';
import React, { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { ListState } from '@/src/components/blocks/ListState';
import WorkOrderPlanModal from '../project-detail/WorkOrderPlanModal';
import { isReadRefusal } from '@/src/lib/isReadRefusal';
import { formatDayYear, formatQuantityUnit, formatTableMoney } from '@/src/lib/format';
import { BreakdownTable, type BreakdownTableRow } from '@/src/components/blocks/BreakdownTable';
import { planVariance, sortCategoryRows, categoryStatus, UNCLASSIFIED_CATEGORY_ID, wholeOrderPlanFigures, categoryBreakdownFromRollup, isPlanPortion, earlierLabour, isEarlierLabour, type EarlierLabour, type CategoryBreakdownRow, type CategoryRollupInput } from '@/src/lib/workOrderPlanVsActual';
import type { ProjectPlanVsActual } from '@/src/lib/repositories/workOrderFinance';
import type { CostDiscipline } from '@/src/lib/db/workOrderCosts';
import { OtherCurrencyNote } from './AreaHelp';
import { EarlierLabourLine } from '../project-detail/LabourInCost';
import { LabourByClass } from './LabourByClass';
import { IdleCostBlock } from './IdleCostBlock';
import { CostLeftOutBlock } from './CostLeftOutBlock';
import { CostFigures } from './CostFigures';
import { buildCategoryItems, countNounKey, filterCostGroupsByMachine, INITIAL_DATED_LINES, type SourceGroup } from '@/src/lib/workOrderCostView';
import type { CostAmountLine } from '@/src/lib/workOrderPlanVsActual';
import { moneyText, moneyUnits } from '@/src/lib/projectFinances';

interface Props {
  workOrderId: string;
  /** The #2519 project read (`useProjectPlanVsActual`); this section only picks its work order out of it (FR-WPVA-010). */
  query: { data?: ProjectPlanVsActual; isPending: boolean; isError: boolean; error?: unknown; refetch: () => unknown };
  disciplines: CostDiscipline[];
  /** Needed only for the idle-time block (#2673); without it the block does not load. */
  projectId?: string;
  /** The reader may enter the plan (`manage workOrderPlan`); the Plan action then opens the project tab's dialog. */
  canPlan?: boolean;
  links?: Record<string, string>;
  labels?: Record<string, { person: string; weekStart: string }>;
  onOpenMachineLedger?: (machine: string) => void;
  /** Opens the whole cost ledger (the breakdown does not draw it). */
  onOpenLedger?: () => void;
  ledgerGroups?: SourceGroup[] | null;
  idleScope?: { key: readonly unknown[]; read: (projectId: string) => Promise<import('@/src/lib/db/idleCost').IdleCostRow[]>; invalidate: (projectId: string) => Promise<unknown> };
  /**
   * MP3.12: the database's per-category rollup of this work order (migration 3043). When it names a category, the
   * breakdown shows the organisation's categories, Uncategorised and Unallocated; otherwise the source grouping stays.
   */
  categoryRollup?: CategoryRollupInput | null;
  /** The state of that rollup read. Until it answers, its state stands in for the category table; the other figures stay. */
  categoryRead?: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  /** #3873: what the page places between the cost figures and the cost by category. It shows in every state of the cost read. */
  afterFigures?: React.ReactNode;
}

const DATED_LINES_BATCH = 20;

type CategoryBreakdownProps = { workOrderId?: string; currency: string; directPlan: string | null; directActual: string | null; hasRecords: boolean; sharedPlan?: string | null; sharedActual?: string | null; commitmentCount?: number; rows: CategoryBreakdownRow[]; lines?: CostAmountLine[]; links?: Record<string, string>; labels?: Record<string, { person: string; weekStart: string }>; onOpenMachineLedger?: (machine: string) => void; onOpenLedger?: () => void; ledgerGroups?: SourceGroup[] | null; lineCategoryIds?: Readonly<Record<string, string | null>>; /** This work order's labour before the start date, and that date. */ earlier?: EarlierLabour | null; labourFrom?: string | null };

export const CategoryBreakdown: React.FC<CategoryBreakdownProps> = (props) => <CategoryBreakdownContent key={props.workOrderId} {...props} />;

const CategoryBreakdownContent: React.FC<CategoryBreakdownProps> = ({ currency, directPlan, directActual, rows, hasRecords, sharedPlan, sharedActual, commitmentCount = 0, lines = [], links = {}, labels = {}, onOpenMachineLedger, onOpenLedger, ledgerGroups, lineCategoryIds, earlier = null, labourFrom }) => {
  const { t } = useTranslation(['workOrderPva', 'workOrders']);
  const [openCategories, setOpenCategories] = useState<string[]>([]);
  const [openItems, setOpenItems] = useState<string[]>([]);
  const [extraLinesByItem, setExtraLinesByItem] = useState<Record<string, number>>({});
  const itemButtons = useRef<Record<string, HTMLButtonElement | null>>({});
  const toggle = (value: string, setter: React.Dispatch<React.SetStateAction<string[]>>) => setter((old) => old.includes(value) ? old.filter((v) => v !== value) : [...old, value]);
  const money = (value: string | null) => value === null ? t('unknown', 'Unknown') : formatTableMoney(value, currency) ?? t('unknown', 'Unknown');
  const labelOf = (row: CategoryBreakdownRow) =>
    row.kind === 'unclassified' || row.id === UNCLASSIFIED_CATEGORY_ID
      ? t('categories.unclassified', 'Uncategorised')
      : row.kind === 'unallocated'
        ? t('categories.unallocated', 'Unallocated')
        : row.archived ? `${row.name ?? row.id} (${t('categories.archived', 'archived')})` : row.name ?? t(`categories.${row.id}`, row.id);
  // MP3.12 ruling 9: the Unallocated plan is not a category; it closes the list, after the sorted categories.
  const unallocated = rows.filter((row) => row.kind === 'unallocated');
  const ordered = sortCategoryRows(rows.filter((row) => row.kind !== 'unallocated'));
  const comparable = rows.reduce<{ plan: bigint; actual: bigint; count: number }>((sum, row) => {
    const plan = moneyUnits(row.plan);
    const actual = moneyUnits(row.actual);
    return plan === null || actual === null ? sum : { plan: sum.plan + plan, actual: sum.actual + actual, count: sum.count + 1 };
  }, { plan: 0n, actual: 0n, count: 0 });
  const difference = (plan: string | null, actual: string | null) => {
    const variance = planVariance(plan, actual);
    return variance.by === null ? '—' : variance.state === 'over'
      ? t('overPlan', 'Over plan by {{amount}}', { amount: money(variance.by) })
      : t('underPlan', '{{amount}} left', { amount: money(variance.by) });
  };
  const statusOf = (plan: string | null, actual: string | null) => {
    const status = categoryStatus(plan, actual);
    const atPlan = status === 'over' && planVariance(plan, actual).state === 'within';
    return atPlan ? t('categories.atPlan', 'At plan') : status === 'over' ? t('categories.over', 'Over plan') : status === 'near' ? t('categories.near', 'Near limit') : status === 'within' ? t('categories.within', 'Within plan') : status === 'no-plan' ? t('categories.noPlan', 'No plan') : t('unknown', 'Unknown');
  };
  const commitmentLedgerCount = (ledgerGroups ?? []).filter((group) => ['purchase_request', 'purchase_order', 'goods_receipt'].includes(group.source)).reduce((sum, group) => sum + group.lines.length, 0);
  // "3 machines · 184 days": how many items a category holds and, when they share one unit, their total quantity.
  const categoryMeta = (items: ReturnType<typeof buildCategoryItems>): React.ReactNode => {
    if (items.length === 0) return undefined;
    const units = new Set(items.map((item) => item.quantityUnit ?? ''));
    const sum = items.every((item) => item.quantity !== null) && units.size === 1 ? items.reduce((total, item) => total + Number(item.quantity), 0) : null;
    // The noun follows the kind of the cost lines: machines, invoices, items, people, claims. Mixed kinds count plain items.
    const countKey = countNounKey(items);
    const count = t(`categories.count.${countKey}`, { count: items.length, defaultValue_one: '{{count}} item', defaultValue_other: '{{count}} items' });
    return sum === null ? count : `${count} · ${formatQuantityUnit(Math.round(sum * 100) / 100, items[0].quantityUnit)}`;
  };
  // A plan nobody has entered reads as a dash with "not known yet", the same as an unread category plan.
  const unknownPlan = <span className="grid justify-items-end leading-tight"><span className="text-muted-foreground">—</span><span className="text-label font-normal text-muted-foreground">{t('categories.unknownPlan', 'Not known yet')}</span></span>;
  const tableRows: BreakdownTableRow[] = [
    { key: 'total', testId: 'wo-category-direct-total', label: t('categories.directTotal', 'Total direct cost'), total: true, cells: { plan: <span data-testid="wo-page-pva-plan-direct">{directPlan === null ? unknownPlan : money(directPlan)}</span>, actual: <span data-testid="wo-page-pva-direct">{money(directActual)}</span>, difference: difference(directPlan, directActual), status: statusOf(directPlan, directActual) } },
    ...ordered.flatMap((row, index): BreakdownTableRow[] => {
      const status = categoryStatus(row.plan, row.actual);
      const variance = planVariance(row.plan, row.actual);
      const danger = index === 0 && status === 'over';
      const atPlan = status === 'over' && variance.state === 'within';
      const items = buildCategoryItems(row, lines, currency, labels, ledgerGroups ?? [], links, lineCategoryIds);
      const category: BreakdownTableRow = { key: row.id, testId: `wo-category-${row.id}`, label: labelOf(row), meta: categoryMeta(items), expandable: items.length > 0, expanded: openCategories.includes(row.id), onToggle: () => toggle(row.id, setOpenCategories), danger, cells: {
        plan: row.plan === null ? <span className="grid justify-items-end leading-tight"><span className="text-muted-foreground">—</span><span className="text-label text-muted-foreground">{t('categories.unknownPlan', 'Not known yet')}</span></span> : money(row.plan),
        actual: row.actual === null ? unknownPlan : money(row.actual),
        difference: variance.by === null ? <span className="text-muted-foreground">—</span> : atPlan ? t('categories.atPlan', 'At plan') : status === 'over' ? t('overPlan', 'Over plan by {{amount}}', { amount: money(variance.by) }) : t('underPlan', '{{amount}} left', { amount: money(variance.by) }),
        status: statusOf(row.plan, row.actual),
      } };
      if (!openCategories.includes(row.id)) return [category];
      const itemRows: BreakdownTableRow[] = items.flatMap((item, itemIndex): BreakdownTableRow[] => {
        const itemKey = `${row.id}:${item.key}`;
        const expanded = openItems.includes(itemKey);
        // A dash only where some lines carry a quantity and the total cannot be said; an item with no quantity at all shows no note.
        const quantity = item.quantity !== null ? formatQuantityUnit(item.quantity, item.quantityUnit) : item.lines.some((line) => line.quantity !== null) ? '—' : null;
        // A machine reads by its name, with its code after the count: "Welding machine 4" over "UXG-WM4 · 72 h".
        const nameParts = item.machineFilterValue && item.label ? item.label.split(' · ') : [];
        // The code is the part without spaces, whichever side of the dot it is on.
        const codeFirst = nameParts.length === 2 && !/\s/.test(nameParts[0].trim());
        const codeSecond = nameParts.length === 2 && !codeFirst && !/\s/.test(nameParts[1].trim());
        const [machineCode, machineName] = codeFirst ? [nameParts[0], nameParts[1]] : codeSecond ? [nameParts[1], nameParts[0]] : [null, null];
        const itemRow: BreakdownTableRow = { key: itemKey, testId: `wo-category-item-${row.id}-${itemIndex}`, depth: 1, label: machineName ?? item.label ?? t('categories.unnamed', 'Unnamed item'), meta: machineCode ? [machineCode, quantity].filter(Boolean).join(' · ') : quantity ?? undefined, expandable: true, expanded,
          toggleRef: (element) => { itemButtons.current[itemKey] = element; },
          onToggle: () => { if (expanded) setExtraLinesByItem((old) => ({ ...old, [itemKey]: 0 })); toggle(itemKey, setOpenItems); },
          cells: { actual: item.actual === null ? '—' : money(item.actual) } };
        if (!expanded) return [itemRow];
        const visibleCount = INITIAL_DATED_LINES + (extraLinesByItem[itemKey] ?? 0);
        const remaining = item.lines.length - visibleCount;
        const nextShown = Math.min(remaining, DATED_LINES_BATCH);
        const dated: BreakdownTableRow[] = item.lines.slice(0, visibleCount).map((line, i) => {
          const href = line.recordId ? links[`${line.source}:${line.recordId}`] : undefined;
          const reason = line.reason === 'transfer' ? t('reason.transfer', 'Moved to site, still on hand') : line.reason === 'outside-basis' ? t('reason.outsideBasis', 'Not part of project actuals') : line.reason === 'counted-with-purchase' ? t('reason.countedWithPurchase', 'Counted with its purchase') : line.reason === 'not-posted' ? t('reason.notPosted', 'Not posted or approved yet') : line.reason === 'counted' ? null : t(`reason.${line.reason.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}`, line.reason);
          const amount = (line.reason === 'counted' || line.reason === 'unresolved-direct') && line.amount !== null && line.currency === currency ? money(line.amount) : line.reason === 'counted-with-purchase' ? '—' : <>{'—'}<span className="block text-muted-foreground">{t('workOrders:costs.amountNotShown', 'Line amount not shown')}</span></>;
          return { key: `${itemKey}:line:${line.recordId ?? i}`, testId: `wo-category-line-${line.recordId ?? i}`, depth: 2, label: <span className="font-normal text-muted-foreground">{line.occurredOn ? formatDayYear(line.occurredOn) : '—'}</span>, meta: line.quantity !== null || reason ? <>{line.quantity !== null && formatQuantityUnit(line.quantity, line.quantityUnit)}{reason && <span className="block">{reason}</span>}</> : undefined, href, cells: { actual: amount, status: href ? <Link className="text-primary-text" to={href}>{t('categories.openRecord', 'Open record')}</Link> : undefined } };
        });
        const moreButton = remaining > 0 ? <span data-testid={`wo-category-more-${row.id}-${itemIndex}`}><Button variant="ghost" className="h-auto min-h-11 max-sm:pl-0 justify-start px-0 text-left text-primary-text" onClick={() => { if (remaining <= DATED_LINES_BATCH) itemButtons.current[itemKey]?.focus(); setExtraLinesByItem((old) => ({ ...old, [itemKey]: (old[itemKey] ?? 0) + nextShown })); }}>{remaining > DATED_LINES_BATCH ? t('categories.moreLinesBatch', 'Show {{shown}} more ({{remaining}} left)', { shown: nextShown, remaining }) : t('categories.moreLines', 'Show {{count}} more lines', { count: remaining })}</Button></span> : null;
        const ledgerCount = item.machineFilterValue && ledgerGroups ? filterCostGroupsByMachine(ledgerGroups, item.machineFilterValue, links).reduce((sum, group) => sum + group.lines.length, 0) : 0;
        const ledgerButton = item.machineFilterValue && onOpenMachineLedger && ledgerCount > 0 ? <span data-testid={`wo-category-ledger-${row.id}-${itemIndex}`}><Button variant="ghost" className="h-auto min-h-11 max-sm:pl-0 justify-start px-0 text-left text-primary-text" onClick={() => onOpenMachineLedger(item.machineFilterValue!)}>{t('categories.viewLedger', 'View {{count}} lines in cost ledger', { count: ledgerCount })}</Button></span> : null;
                // The ledger link reaches every line of the machine, so it stands alone. Items without a ledger link keep "show more".
        const action = ledgerButton ?? moreButton;
        const actions: BreakdownTableRow[] = action ? [{ key: `${itemKey}:actions`, depth: 2, label: action, cells: {} }] : [];
        return [itemRow, ...dated, ...actions];
      });
      return [category, ...itemRows];
    }),
    // MP3.12 ruling 9: Unallocated closes the category list, before the subtotal.
    ...unallocated.map((row): BreakdownTableRow => ({ key: row.id, testId: `wo-category-${row.id}`, label: labelOf(row), cells: { plan: money(row.plan), actual: '—', difference: '—', status: '—' } })),
    ...(rows.length === 0 || comparable.count === 0 ? [] : [{ key: 'subtotal', testId: 'wo-category-subtotal', label: t('categories.comparableSubtotal', 'Comparable categories subtotal'), total: true, cells: comparable.count
      ? { plan: money(moneyText(comparable.plan)), actual: money(moneyText(comparable.actual)), difference: difference(moneyText(comparable.plan), moneyText(comparable.actual)), status: '—' }
      : {} } satisfies BreakdownTableRow]),
    ...(commitmentCount > 0 ? [{ key: 'commitments', testId: 'wo-cost-commitments', label: t('figures.commitments', 'Purchase commitments'), meta: <>{t('figures.commitmentsReason', 'Not counted until the supplier bill is recorded')}{commitmentLedgerCount > 0 && onOpenLedger && <Button variant="ghost" className="ml-2 h-auto min-h-11 justify-start px-0 text-left text-primary-text" onClick={onOpenLedger}>{t('categories.viewLedger', 'View {{count}} lines in cost ledger', { count: commitmentLedgerCount })}</Button>}</>, cells: { plan: '—', actual: '—', difference: '—', status: t('categories.notCounted', 'Not counted yet') } } satisfies BreakdownTableRow] : []),
    ...(sharedActual !== undefined ? [{ key: 'shared', testId: 'wo-category-shared', label: t('col.shared', 'Shared cost'), meta: t('categories.allocated', 'allocated'), cells: { plan: <span data-testid="wo-page-pva-plan-indirect">{sharedPlan == null ? unknownPlan : money(sharedPlan)}</span>, actual: <span data-testid="wo-page-pva-allocated">{money(sharedActual)}</span>, difference: difference(sharedPlan ?? null, sharedActual), status: statusOf(sharedPlan ?? null, sharedActual) } } satisfies BreakdownTableRow] : []),
  ];
  const emptyNote = rows.length === 0 && <div data-testid="wo-page-pva-categories-empty" className="flex min-h-40 flex-col items-start gap-2 px-[var(--space-content-inset)] text-control">
    <p className="text-foreground">{hasRecords ? t('categories.emptyWithRecords', 'No direct costs in {{currency}} are included in this breakdown. Other records may be excluded or use another currency.', { currency }) : t('categories.empty', 'No costs are recorded for this work order yet.', { currency })}</p>
    <Link className="text-primary-text" to="/expenses">{t('categories.openCosts', 'Open costs')} <span aria-hidden>›</span></Link>
  </div>;
  // Nothing recorded: one message and its link, no table of empty rows.
  if (rows.length === 0 && commitmentCount === 0 && directPlan === null && (sharedActual == null || moneyUnits(sharedActual) === 0n)) return <>{emptyNote}<EarlierLabourLine labour={earlier} from={labourFrom} testId="wo-page-pva-earlier-labour" /></>;
  return <>{emptyNote}<EarlierLabourLine labour={earlier} from={labourFrom} testId="wo-page-pva-earlier-labour">{(cells) => <BreakdownTable testId="wo-page-pva-categories" caption={t('categories.title', 'Cost by category')} firstColumn={t('categories.category', 'Category')}
    columns={['plan', 'actual', 'difference', 'status']} tableId="wo-category-breakdown"
    columnLabels={{ plan: t('col.planShort', 'Plan'), actual: t('col.actualShort', 'Actual'), difference: t('col.difference', 'Difference'), quantity: t('col.quantity', 'Quantity'), status: t('categories.status', 'Status') }}
    rows={cells ? [...tableRows, { key: 'earlier-labour', band: true, label: cells.title, cells: { actual: cells.amount, status: cells.marker } }] : tableRows} />}</EarlierLabourLine></>;
};

/**
 * Plan versus actual on the work order's own page (#2570, FR-WPVA-040): planned and actual cost, revenue, both
 * margins, discipline rows and the work order's share of shared cost. Shows ONLY what `rollupProject` derived for
 * this work order, so it equals the project tab's row (AC-WPVA-016). Overspend reads in words (FR-WPVA-041); a role
 * that cannot read the money sees "restricted", never a zero (FR-WPVA-013).
 */
export const PlanVsActualSection: React.FC<Props> = ({ workOrderId, query, disciplines, projectId, canPlan = false, links, labels, onOpenMachineLedger, onOpenLedger, ledgerGroups, idleScope, categoryRollup, categoryRead, afterFigures }) => {
  const { t } = useTranslation(['workOrderPva', 'workOrders']);
  useAreaHelp('cost-basis', t('categories.section', 'Cost by category'), t('actualBasis', 'Actual follows project financial actuals; the costs below include other records.'));
  const [planning, setPlanning] = useState(false);
  const [costView, setCostView] = useState<'category' | 'discipline'>('category');
  const title = t('categories.section', 'Cost by category');
  // One shape for every state, so `afterFigures` keeps its place, its open month and its reads while the cost read settles.
  const frame = (figures: React.ReactNode, panel: React.ReactNode, hidden = false) => (
    <div data-testid={hidden ? undefined : 'wo-page-pva'} className="space-y-4">
      <React.Fragment key="figures">{figures}</React.Fragment>
      <React.Fragment key="after-figures">{afterFigures}</React.Fragment>
      <React.Fragment key="panel">{panel}</React.Fragment>
    </div>
  );
  if (query.isPending) return frame(<CostFigures loading retry={() => void query.refetch()} />, <RecordSection title={title}><ListState variant="loading" shape="table" rows={3} section={title.toLowerCase()} holdClass="min-h-48" /></RecordSection>);
  if (isReadRefusal(query.error)) return frame(null, <RecordSection title={title}><ListState variant="refused" quiet section={t('workOrders:pageIndex.cost', 'Cost and plan')} /></RecordSection>);
  if (query.isError || !query.data) {
    return frame(<CostFigures failed retry={() => void query.refetch()} />, (
      <RecordSection title={title}>
        <ListState variant="error" section={title} holdClass="min-h-48" onRetry={() => void query.refetch()} />
      </RecordSection>
    ));
  }
  const { rollup, workOrders } = query.data;
  if (rollup.restricted) {
    return frame(<p role="status" data-testid="wo-page-pva-hidden" className="text-control text-muted-foreground">{t('workOrders:costs.pricesHidden', 'Cost and plan are hidden for your role. Ask an administrator for access.')}{onOpenLedger && <> <button type="button" className="text-primary-text" onClick={onOpenLedger}>{t('workOrders:costs.openRecords', 'Open cost records')}</button></>}</p>, null, true);
  }
  const f = rollup.workOrders.find((x) => x.workOrderId === workOrderId);
  const w = workOrders.find((x) => x.id === workOrderId);
  // Walk PC3: the plan is entered where a manager reads it, with the project tab's own dialog and gate.
  const planAction = canPlan && projectId && w && w.status !== 'Cancelled'
    ? <Button variant="outline" size="sm" onClick={() => setPlanning(true)} data-testid="wo-page-pva-plan">{t('editPlan', 'Plan')}</Button>
    : undefined;
  const planModal = planning && projectId && w && (
    <WorkOrderPlanModal projectId={projectId} workOrder={w}
      plans={wholeOrderPlanFigures(query.data.plans, w.id)}
      portions={query.data.plans.filter((p) => p.workOrderId === w.id && isPlanPortion(p))}
      onClose={() => setPlanning(false)} />
  );
  if (!f || !w) {
    return frame(null, <RecordSection title={title} actions={planAction}><p className="text-control text-muted-foreground">{t('pageEmpty', 'No plan or actuals for this work order yet.')}</p>{planModal}</RecordSection>);
  }
  const cur = w.currency;
  const earlier = earlierLabour(f.lines);
  const byCategory = categoryRollup && categoryRollup.categories.length > 0 ? categoryBreakdownFromRollup(categoryRollup, f.lines) : null;
  const money = (value: string | null, currency = cur) =>
    value === null ? t('unknown', 'Unknown') : formatTableMoney(value, currency) ?? t('unknown', 'Unknown');
  const nameOf = (id: string | null) => (id === null ? t('noDiscipline', 'No discipline') : disciplines.find((d) => d.id === id)?.name ?? t('unknownDiscipline', 'Archived discipline'));
  // Every cost record stays reachable: the ledger is not drawn under the breakdown, so one link opens all of it.
  const ledgerLineCount = (ledgerGroups ?? []).reduce((sum, group) => sum + group.lines.length, 0);
  // The discipline view is the same light table as the category view: Plan · Actual · Difference per discipline, direct and shared.
  const diffText = (plan: string | null, actual: string | null): React.ReactNode => {
    const v = planVariance(plan, actual);
    if (v.state === 'no-plan') return '—';
    if (v.state === 'unknown') return t('unknown', 'Unknown');
    return v.state === 'over' ? t('overPlan', 'Over plan by {{amount}}', { amount: money(v.by) }) : t('underPlan', '{{amount}} left', { amount: money(v.by) });
  };
  const legRow = (key: string, name: string, kind: string, plan: string | null, actual: string | null): BreakdownTableRow =>
    ({ key, label: name, meta: kind, testId: key.startsWith('d:') ? `wo-page-pva-discipline-${key.slice(2)}` : undefined,
      cells: { plan: plan === null ? <span className="grid justify-items-end leading-tight"><span className="text-muted-foreground">—</span><span className="text-label text-muted-foreground">{t('categories.unknownPlan', 'Not known yet')}</span></span> : money(plan), actual: money(actual), difference: diffText(plan, actual) } });
  // Plan and actual per category come from the database's rollup; without one the source grouping stays, its plan unknown.
  const breakdown = byCategory ?? f.categoryBreakdown;
  const categoryRows: CategoryBreakdownRow[] = breakdown?.rows ?? Object.entries(f.directByCategory).map(([id, actual]) => ({ id, plan: null, actual: actual ?? null, kind: 'source' as const }));
  // A refused read is not a fault: it reads as hidden, the same line as a restricted cost read.
  const categoryRefused = categoryRead?.isError && isReadRefusal(categoryRead.error);
  const categoryState = categoryRefused
    ? <p role="status" data-testid="wo-page-pva-categories-hidden" className="text-control text-muted-foreground">{t('workOrders:costs.pricesHidden', 'Cost and plan are hidden for your role. Ask an administrator for access.')}</p>
    : categoryRead?.isError ? <ListState variant="error" section={title} holdClass="min-h-48" onRetry={() => void categoryRead.refetch()} />
      : categoryRead?.isPending ? <ListState variant="loading" shape="table" rows={3} section={title.toLowerCase()} holdClass="min-h-48" /> : null;
  return frame(<>
      <CostFigures work={w} figures={f} overCategories={categoryRows.filter((r) => planVariance(r.plan, r.actual).state === 'over').length} retry={() => void query.refetch()} onOpenLedger={onOpenLedger} onOpenPlan={planAction ? () => setPlanning(true) : undefined} />
      {(f.directMargin.reason === 'different-currencies' || f.result.reason === 'different-currencies') && <OtherCurrencyNote />}
    </>,
    <RecordSection title={title} actions={<><ViewToggle semantics="toggle" variant="framed" ariaLabel={t('views.label', 'Cost breakdown view')} value={costView} onChange={setCostView} options={[{ value: 'category', label: t('views.category', 'By category') }, { value: 'discipline', label: t('views.discipline', 'By discipline') }]} />{planAction}</>}>
      {categoryState ? <div hidden={costView !== 'category'}>{categoryState}</div> : <div hidden={costView !== 'category'} className="-mx-[var(--space-content-inset)]"><CategoryBreakdown workOrderId={workOrderId} currency={cur} directPlan={f.plan.direct_budget} directActual={f.direct} hasRecords={f.lines.length > 0} sharedPlan={f.plan.indirect_budget} sharedActual={f.allocated ?? null} commitmentCount={f.lines.filter((line) => line.reason === 'commitment' && ['purchase_request', 'purchase_order', 'goods_receipt'].includes(line.source)).length}
        earlier={earlier} labourFrom={query.data.labour?.from}
        lines={f.lines.filter((line) => !isEarlierLabour(line))} links={links} labels={labels} onOpenMachineLedger={onOpenMachineLedger} onOpenLedger={onOpenLedger} ledgerGroups={ledgerGroups}
        rows={categoryRows} lineCategoryIds={breakdown?.lineCategoryIds} /></div>}
      <section hidden={costView !== 'discipline'} data-testid="wo-page-pva-disciplines">
        <h3 className="sr-only">{t('byDiscipline', 'By discipline')}</h3>
        {f.disciplines.length > 0 ? <div className="-mx-[var(--space-content-inset)]"><BreakdownTable caption={t('byDiscipline', 'By discipline')} firstColumn={t('col.discipline', 'Discipline')} tableId="wo-discipline-breakdown"
          columns={['plan', 'actual', 'difference']} columnLabels={{ plan: t('col.planShort', 'Plan'), actual: t('col.actualShort', 'Actual'), difference: t('col.difference', 'Difference'), quantity: t('col.quantity', 'Quantity'), status: t('categories.status', 'Status') }}
          rows={f.disciplines.flatMap((d) => [
            legRow(`d:${d.disciplineId ?? 'none'}`, nameOf(d.disciplineId), t('directShort', 'direct'), d.planDirect, d.direct),
            legRow(`s:${d.disciplineId ?? 'none'}`, nameOf(d.disciplineId), t('sharedShort', 'shared'), d.planIndirect, d.allocated),
          ])} /></div> : <p className="text-control text-muted-foreground">{t('views.noDisciplines', 'No discipline costs or plans are recorded.')}</p>}
      </section>
      {onOpenLedger && ledgerLineCount > 0 && <p className="-mt-2"><Button variant="ghost" data-testid="wo-cost-ledger-open" className="h-auto min-h-11 justify-start px-0 text-left text-primary-text" onClick={onOpenLedger}>{t('categories.viewAllLedger', { count: ledgerLineCount, defaultValue_one: 'View all {{count}} line in cost ledger', defaultValue_other: 'View all {{count}} lines in cost ledger' })}</Button></p>}
      <CostLeftOutBlock workOrderId={workOrderId} />
      {f.otherCurrency.map((o) => <p key={o.currency} className="mt-3 text-control">{t('otherCurrency', 'Cost in {{currency}}, listed apart', { currency: o.currency })}: <span data-testid={`wo-page-pva-other-${o.currency}`}>{money(o.amount, o.currency)}</span></p>)}
      {f.labour && f.labour.length > 0 && <LabourByClass labour={f.labour} withEarlier={earlier !== null} currency={cur} testId="wo-page-pva-labour" />}
      <IdleCostBlock projectId={projectId} workOrderId={workOrderId} testId="wo-page-pva-idle" scope={idleScope} />
      {planModal}
    </RecordSection>,
  );
};
