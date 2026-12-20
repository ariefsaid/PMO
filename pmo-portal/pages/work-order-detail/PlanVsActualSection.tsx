import { useAreaHelp } from './useAreaHelp';
import React, { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Figure } from '@/src/components/blocks/figures';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import WorkOrderPlanModal from '../project-detail/WorkOrderPlanModal';
import { formatDay, formatQuantityUnit, formatTableMoney } from '@/src/lib/format';
import { PvaTable, type PvaCell, type PvaRow } from '../project-detail/PvaTable';
import { planVariance, sortCategoryRows, categoryStatus, type DirectCategory } from '@/src/lib/workOrderPlanVsActual';
import type { Margin } from '@/src/lib/projectFinances';
import type { ProjectPlanVsActual } from '@/src/lib/repositories/workOrderFinance';
import type { CostDiscipline } from '@/src/lib/db/workOrderCosts';
import { OtherCurrencyNote } from './AreaHelp';
import { LabourByClass } from './LabourByClass';
import { IdleCostBlock } from './IdleCostBlock';
import { CostLeftOutBlock } from './CostLeftOutBlock';
import { buildCategoryItems, filterCostGroupsByMachine, INITIAL_DATED_LINES, type SourceGroup } from '@/src/lib/workOrderCostView';
import type { CostAmountLine } from '@/src/lib/workOrderPlanVsActual';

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
}

export const CategoryBreakdown: React.FC<{ currency: string; directPlan: string | null; directActual: string | null; hasRecords: boolean; rows: Array<{ id: DirectCategory; plan: string | null; actual: string | null }>; lines?: CostAmountLine[]; links?: Record<string, string>; labels?: Record<string, { person: string; weekStart: string }>; onOpenMachineLedger?: (machine: string) => void; ledgerGroups?: SourceGroup[] | null }> = ({ currency, directPlan, directActual, rows, hasRecords, lines = [], links = {}, labels = {}, onOpenMachineLedger, ledgerGroups }) => {
  const { t } = useTranslation(['workOrderPva', 'workOrders']);
  const [openCategories, setOpenCategories] = useState<string[]>([]);
  const [openItems, setOpenItems] = useState<string[]>([]);
  const toggle = (value: string, setter: React.Dispatch<React.SetStateAction<string[]>>) => setter((old) => old.includes(value) ? old.filter((v) => v !== value) : [...old, value]);
  const money = (value: string | null) => value === null ? t('unknown', 'Unknown') : formatTableMoney(value, currency) ?? t('unknown', 'Unknown');
  const ordered = sortCategoryRows(rows);
  if (rows.length === 0) return <div data-testid="wo-page-pva-categories-empty" className="text-control text-muted-foreground">
    {hasRecords ? t('categories.emptyWithRecords', 'No direct costs in {{currency}} are included in this breakdown. Other records may be excluded or use another currency.', { currency }) : t('categories.empty', 'No cost records are shown in this work order’s cost summary. No direct costs are counted in {{currency}}.', { currency })} <Link className="text-primary-text underline" to="/expenses">{t('categories.openCosts', 'Open costs')}</Link>
  </div>;
  return <PvaTable dense testId="wo-page-pva-categories" caption={t('categories.title', 'Cost by category')}
    firstColumn={t('categories.category', 'Category')}
    columns={[{ key: 'plan', label: t('col.planShort', 'Plan') }, { key: 'actual', label: t('col.actualShort', 'Actual') }, { key: 'diff', label: t('col.difference', 'Left or over') }, { key: 'status', label: t('categories.status', 'Status') }]}
    rows={[
      { key: 'total', head: t('col.direct', 'Direct cost'), total: true, cells: [{ text: directPlan === null ? t('noPlan', 'No plan') : money(directPlan) }, { text: money(directActual) }, { text: '—' }, { text: '—' }] },
      ...ordered.flatMap((row, index) => {
        const status = categoryStatus(row.plan, row.actual);
        const variance = planVariance(row.plan, row.actual);
        const danger = index === 0 && status === 'over';
        const statusText = status === 'over' ? t('categories.over', 'Over plan') : status === 'near' ? t('categories.near', 'Near limit') : status === 'within' ? t('categories.within', 'Within plan') : status === 'no-plan' ? t('categories.noPlan', 'No plan') : t('unknown', 'Unknown');
        const items = buildCategoryItems(row.id, lines, currency, labels, ledgerGroups ?? [], links);
        const category: PvaRow = { key: row.id, testId: `wo-category-${row.id}`, head: items.length ? <button type="button" className="min-h-11 text-left" aria-expanded={openCategories.includes(row.id)} onClick={() => toggle(row.id, setOpenCategories)}>{openCategories.includes(row.id) ? '▾' : '▸'} {t(`categories.${row.id}`, row.id)}</button> : t(`categories.${row.id}`, row.id), cells: [
          { text: row.plan === null ? <>—<span className="block text-muted-foreground">{t('unknown', 'Unknown')}</span></> : money(row.plan) },
          { text: money(row.actual) },
          { text: variance.by === null ? <>—<span className="sr-only">{t('unknown', 'Unknown')}</span></> : status === 'over' ? t('overPlan', 'Over plan by {{amount}}', { amount: money(variance.by) }) : t('underPlan', '{{amount}} left', { amount: money(variance.by) }), tone: danger ? 'over' as const : undefined },
          { text: statusText, tone: danger ? 'over' as const : undefined },
        ] };
        if (!openCategories.includes(row.id)) return [category];
        const itemRows: PvaRow[] = items.flatMap((item, itemIndex) => {
          const itemKey = `${row.id}:${item.key}`;
          const expanded = openItems.includes(itemKey);
          const quantity = item.quantity === null ? null : formatQuantityUnit(item.quantity, item.quantityUnit);
          const itemRow: PvaRow = { key: itemKey, testId: `wo-category-item-${row.id}-${itemIndex}`, head: <button type="button" className="min-h-11 pl-4 text-left" aria-expanded={expanded} onClick={() => toggle(itemKey, setOpenItems)}>{expanded ? '▾' : '▸'} {item.label ?? t('categories.unnamed', 'Unnamed item')}{quantity && <span className="ml-2 text-muted-foreground">{quantity}</span>}</button>, cells: [null, { text: item.actual === null ? '—' : money(item.actual) }, null, null] };
          if (!expanded) return [itemRow];
          const dated: PvaRow[] = item.lines.slice(0, INITIAL_DATED_LINES).map((line, i) => {
            const href = line.recordId ? links[`${line.source}:${line.recordId}`] : undefined;
            const reason = line.reason === 'transfer' ? t('reason.transfer', 'Moved to site, still on hand') : line.reason === 'outside-basis' ? t('reason.outsideBasis', 'Not part of project actuals') : line.reason === 'not-posted' ? t('reason.notPosted', 'Not posted or approved yet') : line.reason === 'counted' ? null : t(`reason.${line.reason.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}`, line.reason);
            const amount = (line.reason === 'counted' || line.reason === 'unresolved-direct') && line.amount !== null && line.currency === currency ? money(line.amount) : <>{'—'}<span className="block text-muted-foreground">{t('workOrders:costs.amountNotShown', 'Line amount not shown')}</span></>;
            return { key: `${itemKey}:line:${line.recordId ?? i}`, testId: `wo-category-line-${line.recordId ?? i}`, head: <span className="block pl-8">{line.occurredOn ? formatDay(line.occurredOn) : '—'}{line.quantity !== null && <> · {formatQuantityUnit(line.quantity, line.quantityUnit)}</>}{reason && <span className="block text-muted-foreground">{reason}</span>}{href && <> · <Link className="text-primary-text underline" to={href}>{t('categories.openRecord', 'Open record')}</Link></>}</span>, cells: [null, { text: amount }, null, null] };
          });
          const ledgerCount = item.machineFilterValue && ledgerGroups ? filterCostGroupsByMachine(ledgerGroups, item.machineFilterValue, links).reduce((sum, group) => sum + group.lines.length, 0) : 0;
          const ledger: PvaRow[] = item.machineFilterValue && onOpenMachineLedger && ledgerCount > 0 ? [{ key: `${itemKey}:ledger`, testId: `wo-category-ledger-${row.id}-${itemIndex}`, head: <button type="button" className="min-h-11 pl-8 text-left text-primary-text underline" onClick={() => onOpenMachineLedger(item.machineFilterValue!)}>{t('categories.viewLedger', 'View {{count}} lines in cost ledger', { count: ledgerCount })}</button>, cells: [null, null, null, null] }] : [];
          return [itemRow, ...dated, ...ledger];
        });
        return [category, ...itemRows];
      }),
    ]} />;
};

/**
 * Plan versus actual on the work order's own page (#2570, FR-WPVA-040): planned and actual cost, revenue, both
 * margins, discipline rows and the work order's share of shared cost. Shows ONLY what `rollupProject` derived for
 * this work order, so it equals the project tab's row (AC-WPVA-016). Overspend reads in words (FR-WPVA-041); a role
 * that cannot read the money sees "restricted", never a zero (FR-WPVA-013).
 */
export const PlanVsActualSection: React.FC<Props> = ({ workOrderId, query, disciplines, projectId, canPlan = false, links, labels, onOpenMachineLedger, ledgerGroups }) => {
  const { t } = useTranslation('workOrderPva');
  useAreaHelp('cost-basis', t('title', 'Plan vs actual'), t('actualBasis', 'Actual follows project financial actuals; the costs below include other records.'));
  const [planning, setPlanning] = useState(false);
  const title = t('title', 'Plan vs actual');
  if (query.isPending) return <RecordSection title={title} data-testid="wo-page-pva"><ListState variant="loading" shape="table" rows={3} section={title} holdClass="min-h-48" /></RecordSection>;
  if (query.isError || !query.data) {
    return (
      <RecordSection title={title} data-testid="wo-page-pva">
        <ListState variant="error" section={title} holdClass="min-h-48" retryLabel={t('retry', 'Try again')} onRetry={() => void query.refetch()} />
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
      plans={query.data.plans.filter((p) => p.workOrderId === w.id && p.disciplineId === null && (p.sectionId ?? null) === null)}
      onClose={() => setPlanning(false)} />
  );
  if (!f || !w) {
    return <RecordSection title={title} actions={planAction} data-testid="wo-page-pva"><p className="text-control text-muted-foreground">{t('pageEmpty', 'No plan or actuals for this work order yet.')}</p>{planModal}</RecordSection>;
  }
  const cur = w.currency;
  const money = (value: string | null, currency = cur) =>
    value === null ? t('unknown', 'Unknown') : formatTableMoney(value, currency) ?? t('unknown', 'Unknown');
  const marginText = (m: Margin) => {
    if (m.amount !== null) return money(m.amount);
    switch (m.reason) {
      case 'restricted-rows': return t('restricted', 'Restricted');
      // Said once for the area (OtherCurrencyNote), not in each figure.
      case 'different-currencies': return '—';
      case 'work-unavailable': return t('revenueUnknown', 'Revenue unknown');
      default: return t('costUnknown', 'Cost unknown');
    }
  };
  const revenue = w.revenue === null || !w.revenueComplete ? t('revenueUnknown', 'Revenue unknown') : money(w.revenue);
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
  const tone = (m: Margin) => m.amount === null ? 'font-normal text-muted-foreground' : m.amount.startsWith('-') && !/^-0(\.0+)?$/.test(m.amount) ? 'text-destructive' : '';
  const figure = (testId: string, label: string, value: React.ReactNode, className = '') => (
    <div key={testId} className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1" data-testid={testId}><Figure className={className}>{value}</Figure></dd>
    </div>
  );
  return (
    <RecordSection title={title} actions={planAction} data-testid="wo-page-pva">
      {(f.directMargin.reason === 'different-currencies' || f.result.reason === 'different-currencies') && <OtherCurrencyNote />}
      <PvaTable dense testId="wo-page-pva-cost" caption={title} firstColumn={<span className="sr-only">{t('col.cost', 'Cost')}</span>} columns={columns} rows={[
        legRow('direct', t('col.direct', 'Direct cost'), f.plan.direct_budget, f.direct, 'wo-page-pva-plan-direct', 'wo-page-pva-direct'),
        legRow('shared', t('col.shared', 'Shared cost'), f.plan.indirect_budget, f.allocated, 'wo-page-pva-plan-indirect', 'wo-page-pva-allocated'),
      ]} />
      <CategoryBreakdown currency={cur} directPlan={f.plan.direct_budget} directActual={f.direct} hasRecords={f.lines.length > 0}
        lines={f.lines} links={links} labels={labels} onOpenMachineLedger={onOpenMachineLedger} ledgerGroups={ledgerGroups}
        rows={Object.entries(f.directByCategory).map(([id, actual]) => ({ id: id as DirectCategory, plan: null, actual: actual ?? null }))} />
      <CostLeftOutBlock workOrderId={workOrderId} />
      <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-4 border-t border-border pt-4 text-control sm:grid-cols-3">
        {figure('wo-page-pva-revenue', t('col.revenue', 'Billed revenue'), w.revenue === null || !w.revenueComplete ? '—' : revenue, w.revenue === null || !w.revenueComplete ? 'font-normal text-muted-foreground' : '')}
        {figure('wo-page-pva-direct-margin', t('col.directMargin', 'Direct margin'), f.directMargin.amount === null ? '—' : marginText(f.directMargin), tone(f.directMargin))}
        {figure('wo-page-pva-result', t('col.result', 'After shared cost'), f.result.amount === null ? '—' : marginText(f.result), tone(f.result))}
        {f.otherCurrency.map((o) => figure(`wo-page-pva-other-${o.currency}`, t('otherCurrency', 'Cost in {{currency}}, listed apart', { currency: o.currency }), money(o.amount, o.currency)))}
      </dl>
      {(w.revenue === null || !w.revenueComplete || f.directMargin.amount === null || f.result.amount === null) && <p className="mt-3 text-control text-muted-foreground">{[...new Set([w.revenue === null || !w.revenueComplete ? t('revenueUnknown', 'Revenue unknown') : null, f.directMargin.amount === null ? marginText(f.directMargin) : null, f.result.amount === null ? marginText(f.result) : null].filter(Boolean))].join(' · ')}</p>}
      {f.labour && f.labour.length > 0 && <LabourByClass labour={f.labour} currency={cur} testId="wo-page-pva-labour" />}
      <IdleCostBlock projectId={projectId} workOrderId={workOrderId} testId="wo-page-pva-idle" />
      {f.disciplines.length > 0 && (
        <section className="mt-4 border-t border-border pt-4" data-testid="wo-page-pva-disciplines">
          <h3 className="mb-1 text-control font-semibold">{t('byDiscipline', 'By discipline')}</h3>
          <PvaTable dense caption={t('byDiscipline', 'By discipline')} firstColumn={t('col.discipline', 'Discipline')} columns={columns}
            rows={f.disciplines.flatMap((d) => [
              legRow(`d:${d.disciplineId ?? 'none'}`, <>{nameOf(d.disciplineId)} <span className="text-muted-foreground">· {t('directShort', 'direct')}</span></>, d.planDirect, d.direct),
              legRow(`s:${d.disciplineId ?? 'none'}`, <>{nameOf(d.disciplineId)} <span className="text-muted-foreground">· {t('sharedShort', 'shared')}</span></>, d.planIndirect, d.allocated),
            ])} />
        </section>
      )}
      {planModal}
    </RecordSection>
  );
};
