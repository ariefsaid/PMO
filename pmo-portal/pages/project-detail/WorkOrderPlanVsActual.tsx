import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Drawer } from '@/src/components/templates/Drawer';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type Column } from '@/src/components/templates/table';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { RowOpenControl } from '@/src/components/blocks/RowOpenControl';
import { usePermission } from '@/src/auth/usePermission';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { formatNumberExact, formatTableMoney } from '@/src/lib/format';
import { useProjectPlanVsActual } from '@/src/hooks/useWorkOrderPlanVsActual';
import { useCostDisciplines } from '@/src/hooks/useWorkOrderCosts';
import {
  hoursVariance,
  planVariance,
  wholeOrderPlanFigures,
  isPlanPortion,
  earlierLabour,
  type CostAmountLine,
  type PvaWorkOrder,
  type WorkOrderFigures,
} from '@/src/lib/workOrderPlanVsActual';
import type { Margin } from '@/src/lib/projectFinances';
import WorkOrderPlanModal from './WorkOrderPlanModal';
import SharedCostSplitModal from './SharedCostSplitModal';
import { cn } from '@/src/lib/ui/cn';
import { PvaTable, type PvaCell, type PvaRow } from './PvaTable';
import { EarlierLabourLine } from './LabourInCost';
import { LabourByClass } from '../work-order-detail/LabourByClass';
import { IdleCostBlock } from '../work-order-detail/IdleCostBlock';

/**
 * Plan versus actual and profit per work order (#2519, spec docs/specs/work-order-plan-vs-actual.spec.md).
 *
 * Renders ONLY what `rollupProject` derived (FR-WPVA-010: never re-summed here). An unknown figure reads as such in
 * words; overspend reads "over plan by X" in text, never colour alone (FR-WPVA-041). A role that cannot read
 * work-order money sees "restricted", never a zero (FR-WPVA-013).
 */
interface Props { projectId: string }


const WorkOrderPlanVsActual: React.FC<Props> = ({ projectId }) => {
  const { t } = useTranslation('workOrderPva');
  const may = usePermission();
  const maySeePrices = useMaySeePrices();
  const canView = may('view', 'workOrderPlan', { record: { pricesHidden: !maySeePrices } });
  const canPlan = may('manage', 'workOrderPlan', { record: { pricesHidden: !maySeePrices } });
  const canSplit = may('manage', 'sharedCostSplit');
  const query = useProjectPlanVsActual(projectId, canView);
  const disciplines = useCostDisciplines(canView);
  const [planFor, setPlanFor] = useState<PvaWorkOrder | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [openBasis, setOpenBasis] = useState<string | null>(null);

  const disciplineName = useMemo(() => {
    const m = new Map((disciplines.data ?? []).map((d) => [d.id, d.name]));
    return (id: string | null) => (id === null ? t('noDiscipline', 'No discipline') : m.get(id) ?? t('unknownDiscipline', 'Archived discipline'));
  }, [disciplines.data, t]);

  if (!canView) return null;

  const money = (value: string | null, currency: string) =>
    value === null ? t('unknown', 'Unknown') : formatTableMoney(value, currency) ?? t('unknown', 'Unknown');

  const marginText = (m: Margin, currency: string) => {
    if (m.amount !== null) return money(m.amount, currency);
    switch (m.reason) {
      case 'restricted-rows': return t('restricted', 'Restricted');
      case 'different-currencies': return t('notComparable', 'Not comparable (other currency)');
      case 'work-unavailable': return t('revenueUnknown', 'Revenue unknown');
      default: return t('costUnknown', 'Cost unknown');
    }
  };

  const data = query.data;
  const title = t('title', 'Plan vs actual');

  if (query.isPending || query.isError || !data) {
    return (
      <Card className="min-w-0" data-testid="wo-plan-vs-actual">
        <CardHead level={2} className="text-base">{title}</CardHead>
        <CardPad className="pt-0">
          {query.isError
            ? <ListState variant="error" title={t('loadError', 'Plan vs actual could not be loaded.')} retryLabel={t('retry', 'Try again')} onRetry={() => void query.refetch()} />
            : <ListState variant="loading" rows={3} />}
        </CardPad>
      </Card>
    );
  }

  const { rollup, workOrders } = data;
  const figures = new Map(rollup.workOrders.map((f) => [f.workOrderId, f]));

  if (rollup.restricted) {
    return (
      <Card className="min-w-0" data-testid="wo-plan-vs-actual">
        <CardHead level={2} className="text-base">{title}</CardHead>
        <CardPad className="pt-0">
          <p role="status" className="text-sm text-muted-foreground">
            {t('restrictedNote', 'Work-order cost and margin are restricted for your role.')}
          </p>
        </CardPad>
      </Card>
    );
  }

  const basisNote = (() => {
    const { basis, stale, mixedCurrency, byCurrency } = rollup.allocation;
    const parts: string[] = [];
    const message = (item: typeof basis) => {
      if (item === 'custom') return t('basisCustom', 'Shared cost uses the saved split.');
      if (item === 'direct-share') return t('basisDirect', 'Shared cost is split by each work order\'s share of direct cost.');
      if (item === 'none') return t('basisNone', 'Shared cost remains unassigned until a custom split is saved.');
      return null;
    };
    if (stale) parts.push(t('splitStale', 'The saved split is stale: a work order was added or cancelled since. The default is used until someone saves it again.'));
    if (mixedCurrency) {
      parts.push(t('splitMixed', 'Work orders use more than one currency, so shared cost is split within each currency.'));
      byCurrency.forEach((item) => { const note = message(item.basis); if (note) parts.push(`${item.currency}: ${note}`); });
    } else {
      const note = message(basis);
      if (note) parts.push(note);
    }
    return parts;
  })();

  const variantText = (plan: string | null, actual: string | null, currency: string) => {
    const v = planVariance(plan, actual);
    if (v.state === 'over') return t('overPlan', 'Over plan by {{amount}}', { amount: money(v.by, currency) });
    if (v.state === 'within') return t('underPlan', '{{amount}} left', { amount: money(v.by, currency) });
    if (v.state === 'unknown') return t('unknown', 'Unknown');
    return t('noPlan', 'No plan');
  };

  const hoursText = (plan: number | null, actual: number) => {
    const v = hoursVariance(plan, actual);
    if (v.state === 'over') return t('overPlanHours', 'Over plan by {{hours}} h', { hours: formatNumberExact(v.by) });
    if (v.state === 'within') return t('underPlanHours', '{{hours}} h left', { hours: formatNumberExact(v.by) });
    return t('noPlan', 'No plan');
  };

  // FR-WPVA-012: crew hours are Approved weeks only; hours on a week not yet approved are named, never counted.
  const pendingText = (hours: number) => t('pendingCrewHours', '{{hours}} h on timesheets not yet approved are not counted.', { hours: formatNumberExact(hours) });

  const reasonText = (l: CostAmountLine) => l.beforeStart && l.reason === 'counted' ? t('reason.beforeStart', 'Not counted in project cost') : ({
    counted: t('reason.counted', 'Counted'),
    commitment: t('reason.commitment', 'Commitment, not summed (its bill carries the cost)'),
    stocked: t('reason.stocked', 'Bought into stock, counted when issued'),
    transfer: t('reason.transfer', 'Moved to site, still on hand'),
    'no-rate': t('reason.noRate', 'Hours only, no rate set'),
    'not-posted': t('reason.notPosted', 'Not posted or approved yet'),
    unassigned: t('reason.unassigned', 'Not assigned to a work order'),
    'split-when-custom': t('reason.splitWhenCustom', 'Split only when a custom split is set'),
    'outside-basis': t('reason.outsideBasis', 'Not part of project actuals'),
    'counted-with-purchase': t('reason.countedWithPurchase', 'Counted with its purchase'),
    'unresolved-direct': t('reason.unresolvedDirect', 'Work-order cost cannot be determined'),
    'other-revenue': t('reason.otherRevenue', 'Other billed work'),
    'hours-only': t('reason.hoursOnly', 'Crew hours, cost in the labour total'),
  })[l.reason];

  const sourceText = (l: CostAmountLine) => t(`source.${l.source}`, l.source);

  const basisColumns: Column<CostAmountLine>[] = [
    {
      key: 'record',
      header: t('col.record', 'Record'),
      rowHeader: true,
      cell: (l) => <>{sourceText(l)}{l.reference ? ` ${l.reference}` : ''}</>,
    },
    { key: 'discipline', header: t('col.discipline', 'Discipline'), cell: (l) => disciplineName(l.disciplineId) },
    {
      key: 'amount',
      header: t('col.amount', 'Amount'),
      align: 'num',
      cell: (l) => l.amount !== null && l.currency ? money(l.amount, l.currency)
        : l.quantity !== null ? `${formatNumberExact(l.quantity)} ${l.quantityUnit === 'days' ? t('days', 'd') : t('hours', 'h')}` : '',
    },
    { key: 'counts', header: t('col.counted', 'How it counts'), cell: (l) => reasonText(l) },
  ];
  const basisTable = (lines: CostAmountLine[], id: string) => (
    <div id={id} className="py-2">
      {lines.length === 0
        ? <p className="text-sm text-muted-foreground">{t('noLines', 'No cost records yet.')}</p>
        : <DataTable<CostAmountLine> tableId="work-order-plan-vs-actual"
          embedded
          sortable={false}
          rows={lines}
          columns={basisColumns}
          rowKey={(l) => `${l.source}:${l.recordId ?? `${l.reason}-${lines.indexOf(l)}`}`}
          accessibleName={t('basisCaption', 'Cost records behind these figures')}
        />}
    </div>
  );

  // The row's drawer (triage): what is behind this work order's figures; the full page stays the depth.
  const drawerBody = (w: PvaWorkOrder, f: WorkOrderFigures) => {
    const legRow = (key: string, head: React.ReactNode, plan: string | null, actual: string | null): PvaRow =>
      ({ key, head, cells: [planCell(plan, w.currency), cell(money(actual, w.currency)), diffCell(plan, actual, w.currency)] });
    const hoursRow = (key: string, head: string, plan: number | null, actual: number): PvaRow =>
      ({ key, head, cells: [hoursPlan(plan), cell(formatNumberExact(actual)), hoursDiff(plan, actual)] });
    const figure = (label: string, c: PvaCell) => (
      <div className="min-w-0"><dt className="text-muted-foreground">{label}</dt>
        <dd className={cn('mt-1 font-medium tabular-nums', c.tone === 'words' && 'font-normal text-muted-foreground', c.tone === 'over' && 'text-destructive-text')}>{c.text}</dd></div>
    );
    return (
      <div className="space-y-6 text-control" data-testid={`wo-pva-drawer-${w.id}`}>
        <PvaTable dense caption={title} firstColumn={<span className="sr-only">{t('col.cost', 'Cost')}</span>} columns={legColumns('wo')} rows={[
          legRow('direct', t('col.direct', 'Direct cost'), f.plan.direct_budget, f.direct),
          legRow('shared', t('col.shared', 'Shared cost'), f.plan.indirect_budget, f.allocated),
          hoursRow('eq', t('equipmentHours', 'Equipment hours'), f.plan.equipment_hours, f.equipmentHours),
          hoursRow('crew', t('crewHours', 'Crew hours'), f.plan.crew_hours, f.crewHours),
        ]} />
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-border pt-4">
          {figure(t('orderValue', 'Order value (ceiling)'), w.orderValue == null ? cell('—', true) : cell(money(w.orderValue, w.currency)))}
          {figure(t('col.revenue', 'Billed revenue'), w.revenue === null || !w.revenueComplete ? cell(t('revenueUnknown', 'Revenue unknown'), true) : cell(money(w.revenue, w.currency)))}
          {figure(t('col.directMargin', 'Direct margin'), marginCell(f.directMargin, w.currency))}
          {figure(t('col.result', 'After shared cost'), marginCell(f.result, w.currency))}
          {f.otherCurrency.map((o) => <React.Fragment key={o.currency}>{figure(t('otherCurrency', 'Cost in {{currency}}, listed apart', { currency: o.currency }), cell(money(o.amount, o.currency)))}</React.Fragment>)}
          {f.equipmentDays > 0 && figure(t('equipmentDays', 'Equipment days (kept apart)'), cell(formatNumberExact(f.equipmentDays)))}
          {figure(t('crewSize', 'People with hours'), cell(formatNumberExact(f.crewSize)))}
        </dl>
        {(f.pendingCrewHours > 0 || f.uncostedHours > 0) && (
          <div className="space-y-1 text-muted-foreground">
            {f.pendingCrewHours > 0 && <p>{pendingText(f.pendingCrewHours)}</p>}
            {f.uncostedHours > 0 && <p>{t('uncosted', '{{hours}} h carry no rate and are not in the cost.', { hours: formatNumberExact(f.uncostedHours) })}</p>}
          </div>
        )}
        {f.disciplines.length > 0 && (
          <section>
            <h3 className="mb-1 font-semibold">{t('byDiscipline', 'By discipline')}</h3>
            <PvaTable dense caption={t('byDiscipline', 'By discipline')} firstColumn={t('col.discipline', 'Discipline')} columns={legColumns('wo-d')}
              rows={f.disciplines.flatMap((d) => [
                legRow(`${d.disciplineId ?? 'none'}-d`, <>{disciplineName(d.disciplineId)} <span className="text-muted-foreground">· {t('directShort', 'direct')}</span></>, d.planDirect, d.direct),
                legRow(`${d.disciplineId ?? 'none'}-s`, <>{disciplineName(d.disciplineId)} <span className="text-muted-foreground">· {t('sharedShort', 'shared')}</span></>, d.planIndirect, d.allocated),
              ])} />
          </section>
        )}
        {f.labour && f.labour.length > 0 && <LabourByClass labour={f.labour} withEarlier={earlierLabour(f.lines) !== null} currency={w.currency} testId={`wo-pva-labour-${w.id}`} />}
        <EarlierLabourLine labour={earlierLabour(f.lines)} from={data.labour?.from} testId={`wo-pva-drawer-earlier-${w.id}`} inset="" />
        <IdleCostBlock projectId={projectId} workOrderId={w.id} testId={`wo-pva-idle-${w.id}`} />
        <details className="border-t border-border pt-4">
          <summary className="cursor-pointer font-semibold">{t('basisCaption', 'Cost records behind these figures')} <span className="font-normal text-muted-foreground">({formatNumberExact(f.lines.length)})</span></summary>
          {basisTable(f.lines, `wo-pva-basis-${w.id}`)}
        </details>
      </div>
    );
  };

  // Same family as the work order page's own section: Plan · Actual per leg, and what is left or over in its own column.
  const cell = (text: string, words = false, testId?: string): PvaCell => ({ text, tone: words ? 'words' : undefined, testId });
  const planCell = (plan: string | null, currency: string, testId?: string) => plan === null ? cell(t('noPlan', 'No plan'), true, testId) : cell(money(plan, currency), false, testId);
  const diffCell = (plan: string | null, actual: string | null, currency: string, testId?: string): PvaCell => {
    const v = planVariance(plan, actual);
    if (v.state === 'over') return { text: variantText(plan, actual, currency), tone: 'over', testId };
    if (v.state === 'no-plan') return { text: '—', tone: 'words', testId };
    return cell(variantText(plan, actual, currency), true, testId);
  };
  const hoursDiff = (plan: number | null, actual: number): PvaCell => {
    const v = hoursVariance(plan, actual);
    if (v.state === 'no-plan') return { text: '—', tone: 'words' };
    return { text: hoursText(plan, actual), tone: v.state === 'over' ? 'over' : 'words' };
  };
  const hoursPlan = (plan: number | null): PvaCell => plan === null ? cell(t('noPlan', 'No plan'), true) : cell(formatNumberExact(plan));
  const marginCell = (m: Margin, currency: string, testId?: string): PvaCell =>
    ({ text: marginText(m, currency), testId, tone: m.amount === null ? 'words' : m.amount.startsWith('-') && !/^-0(\.0+)?$/.test(m.amount) ? 'over' : undefined });
  const planShort = t('col.planShort', 'Plan');
  const actualShort = t('col.actualShort', 'Actual');
  const diffShort = t('col.difference', 'Difference');
  const legColumns = (leg: string) => [
    { key: `${leg}-plan`, label: planShort }, { key: `${leg}-actual`, label: actualShort }, { key: `${leg}-diff`, label: diffShort },
  ];
  const multiCurrency = rollup.totals.length > 1;
  const totalLabel = (currency: string) => multiCurrency ? `${t('projectTotal', 'Project and contract total')} (${currency})` : t('projectTotal', 'Project and contract total');
  const live = workOrders.filter((w) => figures.has(w.id));
  const zero = (v: string | null) => v === null || /^-?0(\.0+)?$/.test(v);
  // Both values come from the same exact-cent rollup. When the entire cost is unassigned,
  // name both facts on that row and show the amount there only once.
  const allCostUnassigned = (tot: (typeof rollup.totals)[number]) =>
    tot.total !== null && tot.notAssigned !== null && !zero(tot.notAssigned) && tot.total === tot.notAssigned;
  // Nothing planned and nothing spent: one line and the Plan action, never a wall of zeros.
  const nothingYet = live.length > 0 && rollup.totals.every((tot) => tot.planDirect === null && tot.planIndirect === null && zero(tot.total) && zero(tot.notAssigned) && zero(tot.revenue) && !tot.hasOtherRevenue)
    && live.every((w) => { const f = figures.get(w.id)!; return zero(w.revenue) && zero(f.direct) && zero(f.allocated) && f.plan.direct_budget === null && f.plan.indirect_budget === null && f.plan.equipment_hours === null && f.plan.crew_hours === null && f.equipmentHours === 0 && f.equipmentDays === 0 && f.crewHours === 0 && f.otherCurrency.length === 0; });

  const woHead = (w: PvaWorkOrder) => (
    <RowOpenControl href={`/work-orders/${w.id}`} label={t('openDetails', '{{number}} {{title}}, details', { number: w.woNumber ?? t('draftNumber', 'Draft'), title: w.title })} onActivate={() => setOpenBasis(w.id)}>
      <span className="font-medium text-foreground underline-offset-2 hover:underline">{w.woNumber ?? t('draftNumber', 'Draft')}</span>
      <span className="block text-muted-foreground">{w.title}</span>
    </RowOpenControl>
  );
  const planAction = (w: PvaWorkOrder) => canPlan && w.status !== 'Cancelled'
    ? <Button variant="outline" size="sm" onClick={() => setPlanFor(w)}>{t('editPlan', 'Plan')}</Button> : undefined;

  const costRows: PvaRow[] = [
    ...live.map((w): PvaRow => {
      const f = figures.get(w.id)!;
      return {
        key: w.id, testId: `wo-pva-row-${w.id}`, head: woHead(w), action: planAction(w),
        cells: [
          planCell(f.plan.direct_budget, w.currency, 'wo-pva-plan-direct'), cell(money(f.direct, w.currency), false, 'wo-pva-direct'), diffCell(f.plan.direct_budget, f.direct, w.currency, 'wo-pva-difference'),
          planCell(f.plan.indirect_budget, w.currency, 'wo-pva-plan-indirect'), cell(money(f.allocated, w.currency), false, 'wo-pva-allocated'), diffCell(f.plan.indirect_budget, f.allocated, w.currency, 'wo-pva-shared-difference'),
        ],
      };
    }),
    ...rollup.totals.flatMap((tot): PvaRow[] => [
      ...(zero(tot.notAssigned) ? [] : [{ key: `na-${tot.currency}`, testId: `wo-pva-not-assigned-${tot.currency}`, head: <>{t('notAssigned', 'Not assigned')}{allCostUnassigned(tot) && <span className="block text-control font-normal text-muted-foreground">{multiCurrency ? `${t('totalCost', 'Total cost, direct and shared')} (${tot.currency})` : t('totalCost', 'Total cost, direct and shared')}</span>}</>,
        cells: [null, null, null, null, cell(money(tot.notAssigned, tot.currency)), null] }]),
      { key: `tot-${tot.currency}`, testId: `wo-pva-total-${tot.currency}`, head: totalLabel(tot.currency), total: true,
        cells: [planCell(tot.planDirect, tot.currency), cell(money(tot.direct, tot.currency)), diffCell(tot.planDirect, tot.direct, tot.currency),
          planCell(tot.planIndirect, tot.currency), null, null] },
    ]),
  ];

  const billedRows: PvaRow[] = [
    ...live.map((w): PvaRow => {
      const f = figures.get(w.id)!;
      return {
        key: w.id, testId: `wo-pva-margin-row-${w.id}`, head: woHead(w),
        cells: [
          w.orderValue == null ? cell('—', true) : cell(money(w.orderValue, w.currency), false, 'wo-pva-order-value'),
          w.revenue === null || !w.revenueComplete ? cell(t('revenueUnknown', 'Revenue unknown'), true, 'wo-pva-revenue') : cell(money(w.revenue, w.currency), false, 'wo-pva-revenue'),
          marginCell(f.directMargin, w.currency, 'wo-pva-direct-margin'), marginCell(f.result, w.currency, 'wo-pva-result'),
        ],
      };
    }),
    ...rollup.totals.flatMap((tot): PvaRow[] => [
      ...(tot.hasOtherRevenue ? [{ key: `or-${tot.currency}`, head: t('source.other_revenue', 'Other revenue'), cells: [null, cell(money(tot.otherRevenue, tot.currency)), null, null] }] : []),
      { key: `tot-${tot.currency}`, testId: `wo-pva-margin-total-${tot.currency}`, head: totalLabel(tot.currency), total: true,
        cells: [null, cell(money(tot.revenue, tot.currency)), marginCell(tot.directMargin, tot.currency, 'wo-pva-total-direct-margin'), marginCell(tot.result, tot.currency, 'wo-pva-total-result')] },
    ]),
  ];

  // One line under the total, never in it: approved labour before the start date of labour in project cost.
  const earlier = earlierLabour(data.costLines ?? []);
  const hours = rollup.hours;
  const showDays = (hours?.equipmentDays ?? 0) > 0 || live.some((w) => (figures.get(w.id)?.equipmentDays ?? 0) > 0);
  const hoursColumns = [...legColumns('eq'), ...legColumns('crew'), { key: 'people', label: t('crewSize', 'People with hours') },
    ...(showDays ? [{ key: 'days', label: t('equipmentDays', 'Equipment days (kept apart)') }] : [])];
  const hoursRows: PvaRow[] = [
    ...live.map((w): PvaRow => {
      const f = figures.get(w.id)!;
      return {
        key: w.id, testId: `wo-pva-hours-row-${w.id}`, head: woHead(w),
        cells: [hoursPlan(f.plan.equipment_hours), cell(formatNumberExact(f.equipmentHours)), hoursDiff(f.plan.equipment_hours, f.equipmentHours),
          hoursPlan(f.plan.crew_hours), cell(formatNumberExact(f.crewHours)), hoursDiff(f.plan.crew_hours, f.crewHours), cell(formatNumberExact(f.crewSize)),
          ...(showDays ? [cell(formatNumberExact(f.equipmentDays))] : [])],
      };
    }),
    ...(hours ? [{ key: 'tot', testId: 'wo-pva-hours-total', head: t('projectTotal', 'Project and contract total'), total: true,
      cells: [{ ...hoursPlan(hours.planEquipmentHours), testId: 'wo-pva-hours-plan-equipment' }, cell(formatNumberExact(hours.equipmentHours), false, 'wo-pva-hours-equipment'), hoursDiff(hours.planEquipmentHours, hours.equipmentHours),
        { ...hoursPlan(hours.planCrewHours), testId: 'wo-pva-hours-plan-crew' }, cell(formatNumberExact(hours.crewHours), false, 'wo-pva-hours-crew'), hoursDiff(hours.planCrewHours, hours.crewHours), cell(formatNumberExact(hours.crewSize)),
        ...(showDays ? [cell(formatNumberExact(hours.equipmentDays))] : [])] }] : []),
  ];
  const showHours = hours !== null && (live.length > 0 || hours.equipmentHours > 0 || hours.equipmentDays > 0 || hours.crewHours > 0);
  const pendingNote = hours && hours.pendingCrewHours > 0 ? <p className="mt-3 text-control text-muted-foreground">{pendingText(hours.pendingCrewHours)}</p> : null;

  const disciplineRows: PvaRow[] = rollup.disciplines.map((d) => ({
    key: `${d.currency}:${d.disciplineId ?? ''}`, head: disciplineName(d.disciplineId),
    cells: [planCell(d.planDirect, d.currency), cell(money(d.direct, d.currency)), diffCell(d.planDirect, d.direct, d.currency),
      planCell(d.planIndirect, d.currency), cell(money(d.allocated, d.currency)), diffCell(d.planIndirect, d.allocated, d.currency)],
  }));
  const legGroups: Array<[string, number]> = [[t('col.direct', 'Direct cost'), 3], [t('col.shared', 'Shared cost'), 3]];
  const opened = live.find((w) => w.id === openBasis) ?? null;
  const openedFigures = opened ? figures.get(opened.id) ?? null : null;

  return (
    <>
    <Card className="min-w-0" data-testid="wo-plan-vs-actual">
      <CardHead level={2} actions={canSplit && workOrders.some((w) => w.status !== 'Cancelled')
        ? <Button variant="outline" size="sm" onClick={() => setSplitOpen(true)}>{t('editSplit', 'Shared-cost split')}</Button> : undefined}>
        {title}
      </CardHead>
      <CardPad className="pt-0">
        {workOrders.length === 0 && <p className="mb-3 text-control text-muted-foreground">{t('empty', 'No work orders on this project yet.')}</p>}
        {nothingYet
          ? <>
              <p className="text-control text-muted-foreground" data-testid="wo-pva-nothing-yet">{t('nothingYet', 'Nothing planned or spent yet. Plan a work order to compare its cost with the plan.')}</p>
              <div className="mt-3">
                <PvaTable caption={title} firstColumn={t('col.workOrder', 'Work order')} actionsLabel={t('col.actions', 'Actions')}
                  columns={[{ key: 'ov', label: t('orderValue', 'Order value (ceiling)') }]}
                  rows={live.map((w) => ({ key: w.id, testId: `wo-pva-row-${w.id}`, head: woHead(w), action: planAction(w),
                    cells: [w.orderValue == null ? cell('—', true) : cell(money(w.orderValue, w.currency), false, 'wo-pva-order-value')] }))} />
              </div>
              <EarlierLabourLine labour={earlier} from={data.labour?.from} testId="wo-pva-earlier-labour" />
              {pendingNote}
            </>
          : (workOrders.length > 0 || rollup.totals.length > 0) && <>
              <EarlierLabourLine labour={earlier} from={data.labour?.from} testId="wo-pva-earlier-labour" inset="px-4 md:px-3">{(cells) => (
                <PvaTable caption={title} firstColumn={t('col.workOrder', 'Work order')} groups={legGroups} columns={[...legColumns('direct'), ...legColumns('shared')]}
                  actionsLabel={t('col.actions', 'Actions')} rows={costRows}
                  band={cells && { label: cells.title, values: { 'direct-actual': cells.amount, 'shared-actual': cells.marker } }} />
              )}</EarlierLabourLine>
              {rollup.totals.filter((tot) => tot.total !== null && !allCostUnassigned(tot)).map((tot) => (
                <p key={tot.currency} className="mt-3 flex flex-wrap justify-between gap-x-6 border-t border-border pt-3 text-control font-semibold" data-testid={`wo-pva-total-cost-${tot.currency}`}>
                  <span>{multiCurrency ? `${t('totalCost', 'Total cost, direct and shared')} (${tot.currency})` : t('totalCost', 'Total cost, direct and shared')}</span>
                  <span className="tabular-nums">{money(tot.total, tot.currency)}</span>
                </p>
              ))}
              {basisNote.map((n) => <p key={n} className="mt-3 text-control text-muted-foreground" data-testid="wo-pva-basis-note">{n}</p>)}
              {rollup.sharedLines.length > 0 && (
                <details className="mt-3 text-control">
                  <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{t('sharedBasis', 'Shared cost records')}</summary>
                  {basisTable(rollup.sharedLines, 'wo-pva-shared-basis')}
                </details>
              )}
            </>}
      </CardPad>
    </Card>
    {!nothingYet && live.length > 0 && (
      <Card className="min-w-0" data-testid="wo-pva-billed">
        <CardHead level={2}>{t('billedTitle', 'Billed and margin')}</CardHead>
        <CardPad className="pt-0">
          <PvaTable caption={t('billedTitle', 'Billed and margin')} firstColumn={t('col.workOrder', 'Work order')}
            columns={[{ key: 'ov', label: t('orderValue', 'Order value (ceiling)') }, { key: 'rev', label: t('col.revenue', 'Billed revenue') },
              { key: 'dm', label: t('col.directMargin', 'Direct margin') }, { key: 'res', label: t('col.result', 'After shared cost') }]}
            rows={billedRows} />
        </CardPad>
      </Card>
    )}
    {!nothingYet && showHours && (
      <Card className="min-w-0" data-testid="wo-pva-project-hours">
        <CardHead level={2}>{t('projectHours', 'Project and contract hours')}</CardHead>
        <CardPad className="pt-0">
          <PvaTable caption={t('projectHours', 'Project and contract hours')} firstColumn={t('col.workOrder', 'Work order')}
            groups={[[t('equipmentHours', 'Equipment hours'), 3], [t('crewHours', 'Crew hours'), 3]]} columns={hoursColumns} rows={hoursRows} />
          {pendingNote}
        </CardPad>
      </Card>
    )}
    {!nothingYet && rollup.disciplines.length > 0 && (
      <Card className="min-w-0" data-testid="wo-pva-disciplines">
        <CardHead level={2}>{t('byDisciplineTitle', 'Cost by discipline')}</CardHead>
        <CardPad className="pt-0">
          <PvaTable caption={t('byDiscipline', 'By discipline')} firstColumn={t('col.discipline', 'Discipline')} groups={legGroups}
            columns={[...legColumns('direct'), ...legColumns('shared')]} rows={disciplineRows} />
        </CardPad>
      </Card>
    )}
    <Drawer open={opened !== null} onClose={() => setOpenBasis(null)} width="lg" icon={<Icon name="chev" />}
      title={opened ? opened.woNumber ?? t('draftNumber', 'Draft') : ''}
      subtitle={opened?.title}
      nestedOpen={planFor !== null}
      headerActions={opened ? <>
        {planAction(opened)}
        <Link to={`/work-orders/${opened.id}`} className={buttonClasses('outline', 'sm')} data-testid="wo-pva-open-page">{t('openPage', 'Open full page')}</Link>
      </> : undefined}>
      {opened && openedFigures && drawerBody(opened, openedFigures)}
    </Drawer>
      {planFor && (
        <WorkOrderPlanModal
          projectId={projectId}
          workOrder={planFor}
          plans={wholeOrderPlanFigures(data.plans, planFor.id)}
          portions={data.plans.filter((p) => p.workOrderId === planFor.id && isPlanPortion(p))}
          onClose={() => setPlanFor(null)}
        />
      )}
      {splitOpen && (
        <SharedCostSplitModal
          projectId={projectId}
          workOrders={workOrders.filter((w) => w.status !== 'Cancelled')}
          split={data.split}
          onClose={() => setSplitOpen(false)}
        />
      )}
    </>
  );
};

export default WorkOrderPlanVsActual;
