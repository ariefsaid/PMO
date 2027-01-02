import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type Column } from '@/src/components/templates/table';
import { formatDay, formatQuantityUnit, formatTableMoney } from '@/src/lib/format';
import { isReadRefusal } from '@/src/lib/isReadRefusal';
import { NO_DISCIPLINE, filterCostGroupsByMachine, type CostMoney, type SourceGroup } from '@/src/lib/workOrderCostView';
import type { CostDiscipline } from '@/src/lib/db/workOrderCosts';

interface Props {
  links: Record<string, string>;
  /** `source:recordId` → the cost read's reason (absent when the caller cannot read it). */
  reasons?: Record<string, string>;
  labels: Record<string, { person: string; weekStart: string }>;
  groups: SourceGroup[] | null;
  disciplines: CostDiscipline[];
  isPending: boolean;
  isError: boolean;
  /** The refusal among the reads, if one was refused: the card then shows one line and no Retry. */
  error?: unknown;
  onRetry: () => void;
  /** The money read is still running: totals are not decided yet. */
  moneyPending: boolean;
  machineFilter?: string | null;
  onClearMachineFilter?: () => void;
}

const COMMITMENT_DEFAULTS: Record<string, string> = {
  purchase_request: 'Not counted as direct cost yet: a request counts once its supplier bill is recorded.',
  purchase_order: 'Not counted as direct cost yet: an order counts once its supplier bill is recorded.',
  goods_receipt: 'Received, but not counted as direct cost yet: a receipt counts once its supplier bill is recorded.',
};
const COMMITMENT_SOURCES: readonly string[] = ['purchase_request', 'purchase_order', 'goods_receipt'];
/** Sources whose money this section never reads: their lines carry hours or quantities only. */
const HOURS_ONLY: readonly string[] = ['timesheet_entry', 'attendance_day', 'stock_document', 'equipment_usage'];

/** A reference is "code · name"; a record whose name is its code reads once ("CR-1", not "CR-1 · CR-1"). */
/** #3163: a machine's days or hours across the day-by-day lines, so nobody sums 83 rows by hand. Per machine and unit (days and hours stay apart). */
const machineTotals = (g: SourceGroup): Array<{ key: string; machine: string | null; quantity: number; unit: string | null }> => {
  if (g.source !== 'equipment_usage') return [];
  const sums = new Map<string, { machine: string | null; quantity: number; unit: string | null }>();
  for (const l of g.lines) {
    if (l.quantity == null) continue;
    const key = `${l.reference ?? ''}|${l.quantityUnit ?? ''}`;
    const row = sums.get(key) ?? { machine: l.reference, quantity: 0, unit: l.quantityUnit };
    row.quantity += Number(l.quantity);
    sums.set(key, row);
  }
  return [...sums.entries()].map(([key, v]) => ({ key, ...v })).sort((a, b) => (a.machine ?? '').localeCompare(b.machine ?? ''));
};

const oneName = (reference: string | null): string | null => {
  if (!reference) return reference;
  const parts = reference.split(' · ');
  return parts.length === 2 && parts[0].trim() === parts[1].trim() ? parts[0].trim() : reference;
};

/** One row of the cost table: a source's heading, a note, a machine's total, a discipline's subtotal or one record. */
interface CostRow {
  key: string;
  /** The row's `data-testid`; empty for a note row, which no selector names. */
  testId: string;
  record: React.ReactNode;
  date: React.ReactNode;
  quantity: React.ReactNode;
  amount: React.ReactNode;
}

/** Costs (FR-WORP-021/022): lines grouped by source then discipline; a total only where the money is readable. */
export const CostSection: React.FC<Props> = ({ reasons = {}, labels, links, groups, disciplines, isPending, isError, error, onRetry, moneyPending, machineFilter, onClearMachineFilter }) => {
  const { t } = useTranslation(['workOrders', 'workOrderPva']);
  // A stock document is not costed on the work order by design (its bill carries the cost): say which state it is in.
  const stockState = (recordId: string) => {
    const reason = reasons[`stock_document:${recordId}`];
    return reason === 'outside-basis' ? t('workOrderPva:reason.outsideBasis', 'Not part of project actuals')
      : reason === 'transfer' ? t('workOrderPva:reason.transfer', 'Moved to site, still on hand')
      : reason === 'not-posted' ? t('workOrderPva:reason.notPosted', 'Not posted or approved yet') : null;
  };
  // The database says when the purchase of a claim carries its amount (3309).
  const withPurchase = (l: { source: string; recordId: string }) => reasons[`${l.source}:${l.recordId}`] === 'counted-with-purchase';
  const title = t('costs.title', 'Costs');
  if (isPending) return <RecordSection title={title}><ListState variant="loading" rows={3} /></RecordSection>;
  if (isReadRefusal(error)) return <RecordSection title={title}><ListState variant="refused" quiet section={title} /></RecordSection>;
  if (isError || !groups) {
    return <RecordSection title={title}><ListState variant="error" title={t('costs.error', 'The costs could not be loaded.')} onRetry={onRetry} /></RecordSection>;
  }
  if (groups.length === 0) {
    return <RecordSection title={title} actions={<Link to="/expenses" className="text-control text-primary-text hover:underline">{t('costs.open', 'Open expenses')}</Link>}><p className="text-control text-muted-foreground">{t('costs.empty', 'No costs are visible to you for this work order.')}</p></RecordSection>;
  }
  const nameOf = (id: string) => (id === NO_DISCIPLINE ? t('costs.noDiscipline', 'No discipline') : disciplines.find((d) => d.id === id)?.name ?? t('costs.unknownDiscipline', 'Discipline'));
  const money = (m: CostMoney) => formatTableMoney(m.amount, m.currency) ?? '—';
  // One row for every cost: a source row carries its total on the amount column, a discipline row its subtotal,
  // and each record is one row (what, when, how much of it, what it cost). A note that replaces a total sits on its own row.
  const groupNote = (g: SourceGroup) => {
    if (g.totals.length > 0) return null;
    if (g.restricted) return <span data-testid={`cost-restricted-${g.source}`}>{t('costs.restricted', 'Amount restricted for your role')}</span>;
    if (moneyPending) return <span>{t('costs.loadingTotal', 'Total loading…')}</span>;
    if (COMMITMENT_SOURCES.includes(g.source)) return <span data-testid={`cost-commitment-${g.source}`}>{t(`costs.commitment.${g.source}`, COMMITMENT_DEFAULTS[g.source] ?? '')}</span>;
    if (g.lines?.length > 0 && g.lines.every(withPurchase)) return null;   // each record says it
    if (!HOURS_ONLY.includes(g.source)) return <span>{t('costs.unavailable', 'Amount unavailable')}</span>;
    return null;
  };
  const visibleGroups = filterCostGroupsByMachine(groups, machineFilter, links);
  const rows: CostRow[] = visibleGroups.flatMap((g) => {
    const groupRows: CostRow[] = [{
      key: `group-${g.source}`,
      testId: `cost-group-${g.source}`,
      record: <span className="font-medium">{t(`costs.source.${g.source}`, g.source)}</span>,
      date: null,
      quantity: null,
      amount: g.totals.length > 0 ? <span className="font-medium" data-testid={`cost-total-${g.source}`}>{g.totals.map(money).join(' · ')}</span> : null,
    }];
    const note = groupNote(g);
    if (note) groupRows.push({ key: `note-${g.source}`, testId: '', record: <span className="block text-muted-foreground">{note}</span>, date: null, quantity: null, amount: null });
    for (const m of machineTotals(g)) {
      groupRows.push({
        key: `machine-${g.source}-${m.key}`,
        testId: `cost-machine-total-${m.machine ?? 'none'}-${m.unit ?? ''}`,
        record: <span className="pl-4 text-muted-foreground">{t('costs.machineTotal', '{{machine}}: total', { machine: m.machine ?? t('costs.machineUnnamed', 'Equipment') })}</span>,
        date: null,
        quantity: <span className="text-muted-foreground">{formatQuantityUnit(Math.round(m.quantity * 100) / 100, m.unit)}</span>,
        amount: null,
      });
    }
    for (const d of g.disciplines) {
      groupRows.push({
        key: `discipline-${g.source}-${d.disciplineId}`,
        testId: `cost-discipline-${g.source}-${d.disciplineId}`,
        record: <span className="pl-4 text-muted-foreground">{nameOf(d.disciplineId)}</span>,
        date: null,
        quantity: null,
        amount: d.totals.length > 0 ? <span className="text-muted-foreground">{d.totals.map(money).join(' · ')}</span> : null,
      });
      for (const l of d.lines) {
        const href = links[`${l.source}:${l.recordId}`];
        const sheet = labels[l.recordId];
        const label = l.source === 'timesheet_entry'
          ? sheet ? t('costs.timesheetLabel', '{{person}}, week of {{week}}', { person: sheet.person, week: formatDay(sheet.weekStart) }) : t('costs.timesheetFallback', 'Timesheet')
          : l.source === 'attendance_day' ? t('costs.attendanceLabel', 'Attendance')
          : oneName(l.reference) ?? l.recordId.slice(0, 8);
        const lineMoney = g.moneyByRecord?.[l.recordId];
        const notShown = !lineMoney && (l.source === 'timesheet_entry' || l.source === 'attendance_day' || l.source === 'stock_document'
          || (l.source === 'equipment_usage' && !g.restricted));
        const state = l.source === 'stock_document' ? stockState(l.recordId)
          : withPurchase(l) ? t('workOrderPva:reason.countedWithPurchase', 'Counted with its purchase')
          : lineMoney?.beforeStart ? t('workOrderPva:reason.beforeStart', 'Not counted in project cost') : null;
        groupRows.push({
          key: `line-${g.source}-${l.recordId}`,
          testId: `cost-line-${l.recordId}`,
          record: (
            <span className="block pl-8">
              {href ? <Link className="underline" to={href}>{label}</Link> : label}
              {state && <span className="block text-muted-foreground">{state}</span>}
            </span>
          ),
          date: l.occurredOn ? formatDay(l.occurredOn) : '—',
          quantity: l.quantity != null ? formatQuantityUnit(l.quantity, l.quantityUnit) : '—',
          amount: lineMoney ? <span>{money(lineMoney)}</span> : notShown ? <span className="text-muted-foreground">{t('costs.amountNotShown', 'Line amount not shown')}</span> : '—',
        });
      }
    }
    return groupRows;
  });
  const columns: Column<CostRow>[] = [
    { key: 'record', header: t('costs.col.record', 'Record'), cell: (r) => r.record },
    { key: 'date', header: t('costs.col.date', 'Date'), align: 'num', cell: (r) => r.date },
    { key: 'quantity', header: t('costs.col.quantity', 'Quantity'), align: 'num', cell: (r) => r.quantity },
    { key: 'amount', header: t('costs.col.amount', 'Amount'), align: 'num', cell: (r) => r.amount },
  ];
  // The filter can be the machine's address: it is never shown. No line on that machine reads as the empty text, without an empty table.
  const machineLabel = !machineFilter ? null : rows.length === 0 ? t('costs.empty', 'No costs are visible to you for this work order.')
    : oneName(visibleGroups[0]?.lines[0]?.reference ?? null) ?? t('costs.machineUnnamed', 'Equipment');
  return (
    <RecordSection title={title} flush>
      {machineFilter && <p data-testid="cost-machine-filter" className="px-4 py-2">{machineLabel} · <button type="button" className="min-h-11 text-primary-text underline" onClick={onClearMachineFilter}>{t('workOrderPva:categories.showAllCosts', 'Show all costs')}</button></p>}
      {rows.length > 0 && <DataTable<CostRow>
        embedded
        sortable={false}
        rows={rows}
        columns={columns}
        rowKey={(r) => r.key}
        rowTestId={(r) => r.testId}
        tableId="work-order-costs"
        accessibleName={title}
      />}
    </RecordSection>
  );
};
