import React, { useState } from 'react';
import type { TFunction } from 'i18next';
import { Link } from 'react-router';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { cn } from '@/src/components/shadcn/cn';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/src/components/shadcn/table';
import { Drawer, DrawerTotals, type DrawerTotalRow } from '@/src/components/templates/Drawer';
import { useDailyProfitDay } from '@/src/hooks/useDailyProfit';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import type { CostGroupSetting, DailyProfitDay, DayRecord, GroupCell, ProfitDay } from '@/src/lib/dailyProfit/contract';
import { formatDecisionDateTime, formatTableMoney } from '@/src/lib/format';
import { dayLabel } from '../dailySalesSummary';
import { profitKind } from './dailyProfitAddress';
import { DayBadge, LossBadge, dayOffNote, groupName, money, peopleAndMachines, percent } from './dailyProfitWords';
import { LINK } from './ProfitSummaryPanel';

/** Records a group shows before "Show more". */
const FIRST_RECORDS = 5;
/** An amount with its currency code, so two currencies on one line cannot be mistaken. */
const withCode = (amount: number, currency: string) => formatTableMoney(amount, currency, { code: true }) ?? '—';

const Subtle: React.FC<{ children: React.ReactNode; warn?: boolean }> = ({ children, warn }) => <span className={cn('block text-control', warn ? 'text-warning-foreground' : 'text-muted-foreground')}>{children}</span>;
const Mark: React.FC<{ children: React.ReactNode; warn?: boolean }> = ({ children, warn }) => <span className={cn('ms-2 whitespace-nowrap text-control font-normal', warn ? 'text-warning-foreground' : 'text-muted-foreground')}>{children}</span>;

/** What needs a look stands first: unused people and machines, then records without a price, then the largest amount. */
const recordRank = (r: DayRecord) => (r.unused ? 0 : r.missing || r.foreign ? 1 : 2);
const ordered = (records: DayRecord[]) => [...records].sort((a, b) => recordRank(a) - recordRank(b) || (b.amount ?? 0) - (a.amount ?? 0));

function RecordRow({ t, record, currency, wide }: { t: TFunction; record: DayRecord; currency: string; wide: boolean }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={wide ? 2 : 1} className="ps-8 whitespace-normal">
        <span className="block break-words">{record.label}{record.unused && <Mark warn>{t('day.unusedMark')}</Mark>}</span>
        {record.hours !== null && <Subtle>{t('day.hours', { count: record.hours })}</Subtle>}
        {record.isEstimate && <Subtle warn>{t('day.estimateNote')}</Subtle>}
      </TableCell>
      <TableCell className="text-right align-top tabular-nums">
        {record.countedWithPurchase ? <span className="text-muted-foreground">{t('day.countedWithPurchase')}</span> : record.missing ? <span className="text-warning-foreground">{t('day.noPrice')}</span> : record.foreign ? <span className="text-muted-foreground">{t('day.foreignOut')}</span> : record.amount === null ? '—' : money(record.amount, currency)}
      </TableCell>
      {wide && <TableCell />}
    </TableRow>
  );
}

interface GroupRowsProps { t: TFunction; group: CostGroupSetting; cell: GroupCell; records: DayRecord[]; cost: number; largest: boolean; pay: boolean; currency: string; wide: boolean; onRetry: () => void }

/** One cost group with its mark, its amount and its share, and the records behind it. People stay one total without the pay right. */
function GroupRows({ t, group, cell, records, cost, largest, pay, currency, wide, onRetry }: GroupRowsProps) {
  const [all, setAll] = useState(false);
  const people = cell.peopleCount !== null;
  const closed = people && !pay;
  // A total row of a group repeats the amount that the group already shows.
  const list = closed ? [] : ordered(records.filter((r) => r.kind !== 'people_total' && r.kind !== 'machine_total'));
  const shown = all ? list : list.slice(0, FIRST_RECORDS);
  const unused = peopleAndMachines(t, cell.unusedPeople ?? 0, cell.unusedMachines ?? 0);
  return (
    <>
      <TableRow data-testid={`daily-profit-group-${group.key}`} className="hover:bg-transparent">
        <TableHead scope="row" className="h-auto whitespace-normal py-2.5 font-medium text-foreground">
          {groupName(t, group)}
          {largest && <Mark>{t('day.largest')}</Mark>}
          {cell.estimate > 0 && <Mark warn>{t('day.estimateMark')}</Mark>}
          {cell.missingCount > 0 && <Subtle warn>{t('state.noPrice', { count: cell.missingCount })}</Subtle>}
          {cell.foreignCount > 0 && <Subtle warn>{t('state.foreignRecords', { count: cell.foreignCount })}</Subtle>}
          {!wide && <span className="block text-control font-normal text-muted-foreground">{[t(`marks.${group.mark}`), cost > 0 && cell.amount ? percent(cell.amount / cost) : null].filter(Boolean).join(' · ')}</span>}
        </TableHead>
        {wide && <TableCell className="align-top text-muted-foreground">{t(`marks.${group.mark}`)}</TableCell>}
        <TableCell className="text-right align-top font-medium tabular-nums">
          {cell.failed
            ? <span className="flex flex-col items-end gap-1 text-destructive-text">{t('state.failedRead')}<Button type="button" variant="outline" size="sm" onClick={onRetry}>{t('state.retry')}</Button></span>
            : cell.amount === null ? t('state.notShown') : money(cell.amount, currency)}
        </TableCell>
        {wide && <TableCell className="text-right align-top tabular-nums">{cost > 0 && cell.amount ? percent(cell.amount / cost) : '—'}</TableCell>}
      </TableRow>
      {closed && (cell.peopleCount ?? 0) > 0 && (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={wide ? 4 : 2} className="whitespace-normal ps-8 text-muted-foreground">
            <span className="flex items-start gap-2"><span className="flex h-lh items-center"><Icon name="lock" aria-hidden className="size-4" /></span>{t('day.lock')}</span>
            <span className="block">{[t('notice.people', { count: cell.peopleCount ?? 0 }), unused && t('day.unusedCounts', { list: unused })].filter(Boolean).join('. ')}</span>
          </TableCell>
        </TableRow>
      )}
      {shown.map((record, index) => <RecordRow key={`${record.kind}-${record.recordId ?? ''}-${index}`} t={t} record={record} currency={currency} wide={wide} />)}
      {list.length > FIRST_RECORDS && (
        <TableRow className="hover:bg-transparent"><TableCell colSpan={wide ? 4 : 2} className="ps-8"><button type="button" aria-expanded={all} className={cn(LINK, 'min-h-6')} onClick={() => setAll((v) => !v)}>{all ? t('day.less') : t('day.more', { count: list.length - FIRST_RECORDS })}</button></TableCell></TableRow>
      )}
    </>
  );
}

/** The cost groups, fixed first and then variable, each side with its total. The largest group stands first in its side. */
function GroupTable({ t, answer, groups, currency, onRetry }: { t: TFunction; answer: DailyProfitDay; groups: readonly CostGroupSetting[]; currency: string; onRetry: () => void }) {
  // A phone has two columns: the mark and the share stand under the name of the group.
  const wide = useIsDesktop(640);
  const { cells: day, records } = answer;
  const pay = answer.payAccess === 'full';
  const amountOf = (g: CostGroupSetting) => day.byGroup[g.key].amount ?? 0;
  const top = Math.max(...groups.map(amountOf));
  // Only a monthly cost runs on a day without a record, so these two groups hold every unused person and machine.
  const idle = peopleAndMachines(t, day.byGroup.people_monthly.unusedPeople ?? 0, day.byGroup.machines_monthly.unusedMachines ?? 0);
  const capacity = pay
    ? (day.unused ?? 0) > 0 && [t('day.capacity', { amount: money(day.unused ?? 0, currency), share: percent(day.fixed ? (day.unused ?? 0) / day.fixed : 0) }), idle && t('day.unusedCounts', { list: idle })].filter(Boolean).join(', ')
    : idle && t('day.unusedCounts', { list: idle });
  const estimate = (amount: number) => amount > 0 && t('day.estimatePart', { amount: money(amount, currency) });
  const side = (mark: CostGroupSetting['mark'], parts: (string | false)[]) => (
    <TableBody>
      <TableRow className="bg-muted/50 hover:bg-muted/50">
        <TableHead scope="rowgroup" colSpan={wide ? 2 : 1} className="h-auto whitespace-normal py-2 font-semibold text-foreground">{t(`cols.${mark}`)}{parts.filter(Boolean).map((part) => <span key={String(part)} className="block text-control font-normal text-muted-foreground">{part}</span>)}</TableHead>
        <TableCell className="text-right align-top font-semibold tabular-nums">{day[mark] === null ? t('state.notShown') : money(day[mark] ?? 0, currency)}</TableCell>
        {wide && <TableCell />}
      </TableRow>
      {groups.filter((g) => g.mark === mark).sort((a, b) => amountOf(b) - amountOf(a)).map((group) => (
        <GroupRows key={group.key} t={t} group={group} cell={day.byGroup[group.key]} records={records.filter((r) => r.groupKey === group.key)} cost={day.failed ? 0 : day.cost ?? 0} largest={!day.failed && top > 0 && amountOf(group) === top} pay={pay} currency={currency} wide={wide} onRetry={onRetry} />
      ))}
    </TableBody>
  );
  return (
    <div data-testid="daily-profit-day-groups" className="overflow-hidden rounded-card border border-border">
      <Table className="text-sm">
        <TableHeader className="max-sm:sr-only">
          <TableRow className="hover:bg-transparent"><TableHead>{t('day.group')}</TableHead>{wide && <TableHead>{t('day.kind')}</TableHead>}<TableHead className="text-right">{t('day.amount')}</TableHead>{wide && <TableHead className="text-right">{t('day.share')}</TableHead>}</TableRow>
        </TableHeader>
        {side('fixed', [capacity, estimate(day.estimateFixed)])}
        {side('variable', [estimate(day.estimateVariable)])}
      </Table>
    </div>
  );
}

/** What the day still waits for, or why it has no profit (REQ-33, REQ-34). */
function OpenDay({ t, day, currency, waiting }: { t: TFunction; day: ProfitDay; currency: string; waiting: number }) {
  const hidden = t('state.notShown');
  const box = (rows: DrawerTotalRow[], text: string) => (
    <div className="space-y-3 rounded-card border border-border p-4"><DrawerTotals rows={rows} /><p className="text-control text-muted-foreground">{text}</p></div>
  );
  if (day.state === 'not_complete' && day.expectedProfit !== null) {
    return box([
      { label: t('day.profitSoFar'), value: day.profit !== null ? money(day.profit, currency) : day.revenueValidated === null ? '—' : hidden },
      { label: t('cols.revenueWaiting'), value: day.revenueWaiting === null ? hidden : `+${money(day.revenueWaiting, currency)}` },
      { label: t('day.pendingCost'), value: day.pendingCost === null ? hidden : money(-day.pendingCost, currency) },
      { label: t('cols.expected'), value: money(day.expectedProfit, currency), strong: true },
    ], [waiting > 0 && t('day.waitsReports', { count: waiting }), t('day.waits')].filter(Boolean).join(' '));
  }
  if (day.state === 'no_report') {
    return box([
      { label: t('cols.revenue'), value: '—' },
      { label: t('cols.fixed'), value: day.fixed === null ? hidden : money(day.fixed, currency) },
      { label: t('cols.variable'), value: day.variable === null ? hidden : money(day.variable, currency) },
      { label: t('day.silentTotal'), value: day.failed || day.cost === null ? hidden : money(day.cost, currency), strong: true },
    ], t('day.noReportNote'));
  }
  return null;
}

/** A cost in another currency stands beside the profit with its rate, and is never added to it (REQ-40). */
function ForeignCost({ t, day, currency }: { t: TFunction; day: ProfitDay; currency: string }) {
  if (day.foreign.length === 0) return null;
  return (
    <div className="space-y-2 rounded-card border border-border p-4 text-control">
      <h3 className="font-semibold">{t('day.foreignTitle')}</h3>
      {day.foreign.map((f) => (
        <p key={f.currency} className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className="font-medium">{withCode(f.amount, f.currency)}</span>
          <span className="text-muted-foreground">{f.equivalent !== null && f.rate !== null ? t('day.foreignRate', { equivalent: withCode(f.equivalent, currency), rate: withCode(f.rate, currency) }) : t('day.foreignNoRate')}</span>
        </p>
      ))}
    </div>
  );
}

function DayBody({ t, answer, groups, currency, onRetry }: { t: TFunction; answer: DailyProfitDay; groups: readonly CostGroupSetting[]; currency: string; onRetry: () => void }) {
  const day = answer.cells;
  const loss = profitKind(day) === 'loss';
  const waiting = answer.reports.filter((report) => report.status !== 'validated').length;
  const hidden = t('state.notShown');
  const noProfit = day.failed || day.state === 'complete' || (day.state === 'not_complete' && day.revenueValidated !== null) ? hidden : '—';
  const figures: [string, string, boolean][] = [
    [t('cols.revenue'), day.revenueValidated === null ? '—' : money(day.revenueValidated, currency), false],
    [t('cols.cost'), day.cost === null ? hidden : money(day.cost, currency), false],
    [t('cols.profit'), day.failed || day.profit === null ? noProfit : money(day.profit, currency), loss],
    [t('cols.margin'), day.failed || day.state === 'not_complete' || day.margin === null ? '—' : percent(day.margin), loss && day.margin !== null],
  ];
  return (
    <div className="space-y-4">
      <dl data-testid="daily-profit-day-figures" className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {figures.map(([label, value, red]) => (
          <div key={label} className="min-w-0"><dt className="text-control text-muted-foreground">{label}</dt><dd className={cn('text-lg font-semibold tabular-nums', red && 'text-destructive-text')}>{value}</dd></div>
        ))}
      </dl>
      {answer.changes.map((change) => (
        <StatusNotice key={change.id} tone="neutral" density="inset" foreground>
          <p className="font-semibold">{t('day.change')}</p>
          <p className="text-muted-foreground">
            {formatDecisionDateTime(new Date(change.settledAt))}. {change.causes.map((cause) => t(`day.changeCause.${cause}`)).join(' ')}{' '}
            {change.amountsShown && change.oldProfit !== null && change.newProfit !== null ? t('day.changeProfit', { old: money(change.oldProfit, currency), new: money(change.newProfit, currency) }) : t('day.changeHidden')}
          </p>
        </StatusNotice>
      ))}
      <OpenDay t={t} day={day} currency={currency} waiting={waiting} />
      <ForeignCost t={t} day={day} currency={currency} />
      {day.revenueMissingCount > 0 && <p className="text-control text-warning-foreground">{t('state.revenueNoRate')}</p>}
      {(day.costIncomplete || day.failed) && <p className="text-control text-muted-foreground">{t('day.incompleteNote')}</p>}
      <GroupTable t={t} answer={answer} groups={groups} currency={currency} onRetry={onRetry} />
    </div>
  );
}

/** A day opened over the table (REQ-37). It reads nothing before it opens, and its address is the day. */
export const DayDrawer: React.FC<{ t: TFunction; projectId: string; projectName: string; date: string; groups: readonly CostGroupSetting[]; currency: string; onClose: () => void }> = ({ t, projectId, projectName, date, groups, currency, onClose }) => {
  const read = useDailyProfitDay(projectId, date, true);
  const phone = !useIsDesktop(640);
  const answer = read.isError ? undefined : read.data;
  const day = answer?.cells;
  const reports = answer?.reports ?? [];
  const retry = () => void read.refetch();
  const reportLink = reports.length === 0 ? null : (
    <Link className={LINK} to={reports.length === 1 ? `/site-reports/${reports[0].id}` : `/daily-sales?project=${encodeURIComponent(projectId)}&from=${date}&to=${date}`}>
      {reports.length === 1 ? t('day.openReport') : t('day.openReports', { count: reports.length })}
    </Link>
  );
  return (
    <Drawer
      open
      width="wide"
      sheetOnPhone
      onClose={onClose}
      title={`${dayLabel(date)} ${date.slice(0, 4)}`}
      subtitle={(
        <span className="flex flex-wrap items-center gap-2">
          {day && <DayBadge t={t} day={day} />}
          {day && <LossBadge t={t} day={day} />}
          {day?.state === 'non_working' && <span>{dayOffNote(t, day)}</span>}
          {projectName && <span>{projectName}</span>}
          {reportLink}
        </span>
      )}
      footer={phone ? undefined : <Button type="button" variant="ghost" onClick={onClose}>{t('page.close')}</Button>}
    >
      {read.isPending ? <ListState variant="loading" rows={6} />
        : !answer ? <ListState variant="error" title={t('day.readFailed')} retryLabel={t('state.retry')} onRetry={retry} retrying={read.isFetching} />
          : <DayBody t={t} answer={answer} groups={groups} currency={currency} onRetry={retry} />}
    </Drawer>
  );
};
