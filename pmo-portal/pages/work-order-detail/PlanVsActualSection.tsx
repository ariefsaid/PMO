import { useAreaHelp } from './useAreaHelp';
import React, { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { ListState } from '@/src/components/blocks/ListState';
import WorkOrderPlanModal from '../project-detail/WorkOrderPlanModal';
import { formatDay, formatQuantityUnit, formatTableMoney } from '@/src/lib/format';
import { PvaTable, type PvaCell, type PvaRow } from '../project-detail/PvaTable';
import { planVariance, sortCategoryRows, categoryStatus, UNCLASSIFIED_CATEGORY_ID, wholeOrderPlanFigures, categoryBreakdownFromRollup, isPlanPortion, type CategoryBreakdownRow, type CategoryRollupInput } from '@/src/lib/workOrderPlanVsActual';
import type { ProjectPlanVsActual } from '@/src/lib/repositories/workOrderFinance';
import type { CostDiscipline } from '@/src/lib/db/workOrderCosts';
import { OtherCurrencyNote } from './AreaHelp';
import { LabourByClass } from './LabourByClass';
import { IdleCostBlock } from './IdleCostBlock';
import { CostLeftOutBlock } from './CostLeftOutBlock';
import { CostFigures } from './CostFigures';
import { buildCategoryItems, filterCostGroupsByMachine, INITIAL_DATED_LINES, type SourceGroup } from '@/src/lib/workOrderCostView';
import type { CostAmountLine } from '@/src/lib/workOrderPlanVsActual';
import { moneyText, moneyUnits } from '@/src/lib/projectFinances';

interface Props {
  workOrderId: string;
  /** The #2519 project read (`useProjectPlanVsActual`); this section only picks its work order out of it (FR-WPVA-010). */
  query: { data?: ProjectPlanVsActual; isPending: boolean; isError: boolean; refetch: () => unknown };
  disciplines: CostDiscipline[];
  /** Needed only for the idle-time block (#2673); without it the block does not load. */
  projectId?: string;
  /** The reader may enter the plan (`manage workOrderPlan`); the Plan action then opens the project tab's dialog. */
  canPlan?: boolean;
  links?: Record<string, string>;
  labels?: Record<string, { person: string; weekStart: string }>;
  onOpenMachineLedger?: (machine: string) => void;
  ledgerGroups?: SourceGroup[] | null;
  idleScope?: { key: readonly unknown[]; read: (projectId: string) => Promise<import('@/src/lib/db/idleCost').IdleCostRow[]>; invalidate: (projectId: string) => Promise<unknown> };
  /**
   * MP3.12: the database's per-category rollup of this work order (migration 3043). When it names a category, the
   * breakdown shows the organisation's categories, Uncategorised and Unallocated; otherwise the source grouping stays.
   */
  categoryRollup?: CategoryRollupInput | null;
}

const DATED_LINES_BATCH = 20;

type CategoryBreakdownProps = { workOrderId?: string; currency: string; directPlan: string | null; directActual: string | null; hasRecords: boolean; rows: CategoryBreakdownRow[]; lines?: CostAmountLine[]; links?: Record<string, string>; labels?: Record<string, { person: string; weekStart: string }>; onOpenMachineLedger?: (machine: string) => void; ledgerGroups?: SourceGroup[] | null; lineCategoryIds?: Readonly<Record<string, string | null>> };

export const CategoryBreakdown: React.FC<CategoryBreakdownProps> = (props) => <CategoryBreakdownContent key={props.workOrderId} {...props} />;

const CategoryBreakdownContent: React.FC<CategoryBreakdownProps> = ({ currency, directPlan, directActual, rows, hasRecords, lines = [], links = {}, labels = {}, onOpenMachineLedger, ledgerGroups, lineCategoryIds }) => {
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
  if (rows.length === 0) return <div data-testid="wo-page-pva-categories-empty" className="text-control text-muted-foreground">
    {hasRecords ? t('categories.emptyWithRecords', 'No direct costs in {{currency}} are included in this breakdown. Other records may be excluded or use another currency.', { currency }) : t('categories.empty', 'No cost records are shown in this work order’s cost summary. No direct costs are counted in {{currency}}.', { currency })} <Link className="text-primary-text underline" to="/expenses">{t('categories.openCosts', 'Open costs')}</Link>
  </div>;
  return <PvaTable dense testId="wo-page-pva-categories" caption={t('categories.title', 'Cost by category')}
    firstColumn={t('categories.category', 'Category')}
    columns={[{ key: 'plan', label: t('col.planShort', 'Plan') }, { key: 'actual', label: t('col.actualShort', 'Actual') }, { key: 'diff', label: t('col.difference', 'Left or over') }, { key: 'status', label: t('categories.status', 'Status') }]}
    rows={[
      { key: 'total', testId: 'wo-category-direct-total', head: t('col.direct', 'Direct cost'), total: true, cells: [{ text: directPlan === null ? t('noPlan', 'No plan') : money(directPlan) }, { text: money(directActual) }, { text: difference(directPlan, directActual) }, { text: '—' }] },
      ...ordered.flatMap((row, index) => {
        const status = categoryStatus(row.plan, row.actual);
        const variance = planVariance(row.plan, row.actual);
        const danger = index === 0 && status === 'over';
        const atPlan = status === 'over' && variance.state === 'within';
        const statusText = atPlan ? t('categories.atPlan', 'At plan') : status === 'over' ? t('categories.over', 'Over plan') : status === 'near' ? t('categories.near', 'Near limit') : status === 'within' ? t('categories.within', 'Within plan') : status === 'no-plan' ? t('categories.noPlan', 'No plan') : t('unknown', 'Unknown');
        const items = buildCategoryItems(row, lines, currency, labels, ledgerGroups ?? [], links, lineCategoryIds);
        const categoryLabel = labelOf(row);
        const category: PvaRow = { key: row.id, testId: `wo-category-${row.id}`, head: items.length ? <button type="button" className="min-h-11 text-left" aria-expanded={openCategories.includes(row.id)} onClick={() => toggle(row.id, setOpenCategories)}>{openCategories.includes(row.id) ? '▾' : '▸'} {categoryLabel}</button> : categoryLabel, cells: [
          { text: row.plan === null ? <>—<span className="block text-muted-foreground">{t('unknown', 'Unknown')}</span></> : money(row.plan) },
          { text: money(row.actual) },
          { text: variance.by === null ? <>—<span className="sr-only">{t('unknown', 'Unknown')}</span></> : atPlan ? t('categories.atPlan', 'At plan') : status === 'over' ? t('overPlan', 'Over plan by {{amount}}', { amount: money(variance.by) }) : t('underPlan', '{{amount}} left', { amount: money(variance.by) }), tone: danger ? 'over' as const : undefined },
          { text: statusText, tone: danger ? 'over' as const : undefined },
        ] };
        if (!openCategories.includes(row.id)) return [category];
        const itemRows: PvaRow[] = items.flatMap((item, itemIndex) => {
          const itemKey = `${row.id}:${item.key}`;
          const expanded = openItems.includes(itemKey);
          const quantity = item.quantity === null ? '—' : formatQuantityUnit(item.quantity, item.quantityUnit);
          const itemRow: PvaRow = { key: itemKey, testId: `wo-category-item-${row.id}-${itemIndex}`, head: <button ref={(element) => { itemButtons.current[itemKey] = element; }} type="button" className="min-h-11 pl-4 text-left" aria-expanded={expanded} onClick={() => { if (expanded) setExtraLinesByItem((old) => ({ ...old, [itemKey]: 0 })); toggle(itemKey, setOpenItems); }}>{expanded ? '▾' : '▸'} {item.label ?? t('categories.unnamed', 'Unnamed item')}<span className="ml-2 text-muted-foreground">{quantity}</span></button>, cells: [null, { text: item.actual === null ? '—' : money(item.actual) }, null, null] };
          if (!expanded) return [itemRow];
          const visibleCount = INITIAL_DATED_LINES + (extraLinesByItem[itemKey] ?? 0);
          const remaining = item.lines.length - visibleCount;
          const nextShown = Math.min(remaining, DATED_LINES_BATCH);
          const dated: PvaRow[] = item.lines.slice(0, visibleCount).map((line, i) => {
            const href = line.recordId ? links[`${line.source}:${line.recordId}`] : undefined;
            const reason = line.reason === 'transfer' ? t('reason.transfer', 'Moved to site, still on hand') : line.reason === 'outside-basis' ? t('reason.outsideBasis', 'Not part of project actuals') : line.reason === 'not-posted' ? t('reason.notPosted', 'Not posted or approved yet') : line.reason === 'counted' ? null : t(`reason.${line.reason.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}`, line.reason);
            const amount = (line.reason === 'counted' || line.reason === 'unresolved-direct') && line.amount !== null && line.currency === currency ? money(line.amount) : <>{'—'}<span className="block text-muted-foreground">{t('workOrders:costs.amountNotShown', 'Line amount not shown')}</span></>;
            return { key: `${itemKey}:line:${line.recordId ?? i}`, testId: `wo-category-line-${line.recordId ?? i}`, head: <span className="block pl-8">{line.occurredOn ? formatDay(line.occurredOn) : '—'}{line.quantity !== null && <> · {formatQuantityUnit(line.quantity, line.quantityUnit)}</>}{reason && <span className="block text-muted-foreground">{reason}</span>}{href && <> · <Link className="text-primary-text underline" to={href}>{t('categories.openRecord', 'Open record')}</Link></>}</span>, cells: [null, { text: amount }, null, null] };
          });
          const more: PvaRow[] = remaining > 0 ? [{ key: `${itemKey}:more`, testId: `wo-category-more-${row.id}-${itemIndex}`, head: <button type="button" className="min-h-11 pl-8 max-sm:pl-0 text-left text-primary-text underline" onClick={() => { if (remaining <= DATED_LINES_BATCH) itemButtons.current[itemKey]?.focus(); setExtraLinesByItem((old) => ({ ...old, [itemKey]: (old[itemKey] ?? 0) + nextShown })); }}>{remaining > DATED_LINES_BATCH ? t('categories.moreLinesBatch', 'Show {{shown}} more ({{remaining}} left)', { shown: nextShown, remaining }) : t('categories.moreLines', 'Show {{count}} more lines', { count: remaining })}</button>, cells: [null, null, null, null] }] : [];
          const ledgerCount = item.machineFilterValue && ledgerGroups ? filterCostGroupsByMachine(ledgerGroups, item.machineFilterValue, links).reduce((sum, group) => sum + group.lines.length, 0) : 0;
          const ledger: PvaRow[] = item.machineFilterValue && onOpenMachineLedger && ledgerCount > 0 ? [{ key: `${itemKey}:ledger`, testId: `wo-category-ledger-${row.id}-${itemIndex}`, head: <button type="button" className="min-h-11 pl-8 text-left text-primary-text underline" onClick={() => onOpenMachineLedger(item.machineFilterValue!)}>{t('categories.viewLedger', 'View {{count}} lines in cost ledger', { count: ledgerCount })}</button>, cells: [null, null, null, null] }] : [];
          return [itemRow, ...dated, ...more, ...ledger];
        });
        return [category, ...itemRows];
      }),
      ...unallocated.map((row): PvaRow => ({ key: row.id, testId: `wo-category-${row.id}`, head: labelOf(row), cells: [
        { text: money(row.plan) }, { text: '—' }, { text: '—' }, { text: '—' },
      ] })),
      { key: 'subtotal', testId: 'wo-category-subtotal', head: t('categories.comparableSubtotal', 'Comparable categories subtotal'), total: true, cells: comparable.count
        ? [{ text: money(moneyText(comparable.plan)) }, { text: money(moneyText(comparable.actual)) }, { text: difference(moneyText(comparable.plan), moneyText(comparable.actual)) }, { text: '—' }]
        : [{ text: t('categories.noComparable', 'No comparable categories') }, { text: '—' }, { text: '—' }, { text: '—' }] },
    ]} />;
};

/**
 * Plan versus actual on the work order's own page (#2570, FR-WPVA-040): planned and actual cost, revenue, both
 * margins, discipline rows and the work order's share of shared cost. Shows ONLY what `rollupProject` derived for
 * this work order, so it equals the project tab's row (AC-WPVA-016). Overspend reads in words (FR-WPVA-041); a role
 * that cannot read the money sees "restricted", never a zero (FR-WPVA-013).
 */
export const PlanVsActualSection: React.FC<Props> = ({ workOrderId, query, disciplines, projectId, canPlan = false, links, labels, onOpenMachineLedger, ledgerGroups, idleScope, categoryRollup }) => {
  const { t } = useTranslation('workOrderPva');
  useAreaHelp('cost-basis', t('title', 'Plan vs actual'), t('actualBasis', 'Actual follows project financial actuals; the costs below include other records.'));
  const [planning, setPlanning] = useState(false);
  const [costView, setCostView] = useState<'category' | 'discipline'>('category');
  const title = t('title', 'Plan vs actual');
  if (query.isPending) return <RecordSection title={title} data-testid="wo-page-pva"><ListState variant="loading" shape="table" rows={3} section={title} holdClass="min-h-48" /></RecordSection>;
  if (query.isError || !query.data) {
    return (
      <RecordSection title={title} data-testid="wo-page-pva">
        <CostFigures failed retry={() => void query.refetch()} />
      </RecordSection>
    );
  }
  const { rollup, workOrders } = query.data;
  if (rollup.restricted) {
    return <p role="status" className="text-control text-muted-foreground">{t('restrictedNote', 'Work-order cost and margin are restricted for your role.')}</p>;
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
    return <RecordSection title={title} actions={planAction} data-testid="wo-page-pva"><p className="text-control text-muted-foreground">{t('pageEmpty', 'No plan or actuals for this work order yet.')}</p>{planModal}</RecordSection>;
  }
  const cur = w.currency;
  const byCategory = categoryRollup && categoryRollup.categories.length > 0 ? categoryBreakdownFromRollup(categoryRollup, f.lines) : null;
  const money = (value: string | null, currency = cur) =>
    value === null ? t('unknown', 'Unknown') : formatTableMoney(value, currency) ?? t('unknown', 'Unknown');
  const nameOf = (id: string | null) => (id === null ? t('noDiscipline', 'No discipline') : disciplines.find((d) => d.id === id)?.name ?? t('unknownDiscipline', 'Archived discipline'));
  // The project tab's table family (PvaTable): Plan · Actual · Left or over, the overspend in danger text and words.
  const planCell = (plan: string | null, testId?: string): PvaCell => plan === null ? { text: t('noPlan', 'No plan'), tone: 'words', testId } : { text: money(plan), testId };
  const diffCell = (plan: string | null, actual: string | null): PvaCell => {
    const v = planVariance(plan, actual);
    if (v.state === 'no-plan') return { text: '—', tone: 'words' };
    if (v.state === 'unknown') return { text: t('unknown', 'Unknown'), tone: 'words' };
    return v.state === 'over'
      ? { text: t('overPlan', 'Over plan by {{amount}}', { amount: money(v.by) }), tone: 'over' }
      : { text: t('underPlan', '{{amount}} left', { amount: money(v.by) }), tone: 'words' };
  };
  const legRow = (key: string, head: React.ReactNode, plan: string | null, actual: string | null, planId?: string, actualId?: string): PvaRow =>
    ({ key, head, testId: key.startsWith('d:') ? `wo-page-pva-discipline-${key.slice(2)}` : undefined,
      cells: [planCell(plan, planId), { text: money(actual), testId: actualId }, diffCell(plan, actual)] });
  const columns = [{ key: 'plan', label: t('col.planShort', 'Plan') }, { key: 'actual', label: t('col.actualShort', 'Actual') }, { key: 'diff', label: t('col.difference', 'Left or over') }];
  return (
    <RecordSection title={title} actions={<><ViewToggle semantics="toggle" variant="segmented" ariaLabel={t('views.label', 'Cost breakdown view')} value={costView} onChange={setCostView} options={[{ value: 'category', label: t('views.category', 'By category') }, { value: 'discipline', label: t('views.discipline', 'By discipline') }]} />{planAction}</>} data-testid="wo-page-pva">
      <CostFigures work={w} figures={f} retry={() => void query.refetch()} onOpenPlan={planAction ? () => setPlanning(true) : undefined} />
      {(f.directMargin.reason === 'different-currencies' || f.result.reason === 'different-currencies') && <OtherCurrencyNote />}
      <div hidden={costView !== 'category'}><CategoryBreakdown workOrderId={workOrderId} currency={cur} directPlan={f.plan.direct_budget} directActual={f.direct} hasRecords={f.lines.length > 0}
        lines={f.lines} links={links} labels={labels} onOpenMachineLedger={onOpenMachineLedger} ledgerGroups={ledgerGroups}
        rows={byCategory ? byCategory.rows : f.categoryBreakdown ? f.categoryBreakdown.rows : Object.entries(f.directByCategory).map(([id, actual]) => ({ id, plan: null, actual: actual ?? null, kind: 'source' as const }))}
        lineCategoryIds={byCategory ? byCategory.lineCategoryIds : f.categoryBreakdown?.lineCategoryIds} /></div>
      <section hidden={costView !== 'discipline'} className="mt-4 border-t border-border pt-4" data-testid="wo-page-pva-disciplines">
        <h3 className="mb-1 text-control font-semibold">{t('byDiscipline', 'By discipline')}</h3>
        {f.disciplines.length > 0 ? <PvaTable dense caption={t('byDiscipline', 'By discipline')} firstColumn={t('col.discipline', 'Discipline')} columns={columns}
          rows={f.disciplines.flatMap((d) => [
            legRow(`d:${d.disciplineId ?? 'none'}`, <>{nameOf(d.disciplineId)} <span className="text-muted-foreground">· {t('directShort', 'direct')}</span></>, d.planDirect, d.direct),
            legRow(`s:${d.disciplineId ?? 'none'}`, <>{nameOf(d.disciplineId)} <span className="text-muted-foreground">· {t('sharedShort', 'shared')}</span></>, d.planIndirect, d.allocated),
          ])} /> : <p className="text-control text-muted-foreground">{t('views.noDisciplines', 'No discipline costs or plans are recorded.')}</p>}
      </section>
      {f.lines.some((line) => line.reason === 'commitment' && ['purchase_request', 'purchase_order', 'goods_receipt'].includes(line.source)) && <p data-testid="wo-cost-commitments" className="mt-3 text-control"><strong>{t('figures.commitments', 'Purchase commitments')}</strong> · {t('figures.commitmentsReason', 'Not counted until the supplier bill is recorded')}</p>}
      <PvaTable dense testId="wo-page-pva-cost" caption={title} firstColumn={<span className="sr-only">{t('col.cost', 'Cost')}</span>} columns={columns} rows={[
        legRow('direct', t('col.direct', 'Direct cost'), f.plan.direct_budget, f.direct, 'wo-page-pva-plan-direct', 'wo-page-pva-direct'),
        legRow('shared', t('col.shared', 'Shared cost'), f.plan.indirect_budget, f.allocated, 'wo-page-pva-plan-indirect', 'wo-page-pva-allocated'),
      ]} />
      <CostLeftOutBlock workOrderId={workOrderId} />
      {f.otherCurrency.map((o) => <p key={o.currency} className="mt-3 text-control">{t('otherCurrency', 'Cost in {{currency}}, listed apart', { currency: o.currency })}: <span data-testid={`wo-page-pva-other-${o.currency}`}>{money(o.amount, o.currency)}</span></p>)}
      {f.labour && f.labour.length > 0 && <LabourByClass labour={f.labour} currency={cur} testId="wo-page-pva-labour" />}
      <IdleCostBlock projectId={projectId} workOrderId={workOrderId} testId="wo-page-pva-idle" scope={idleScope} />
      {planModal}
    </RecordSection>
  );
};
