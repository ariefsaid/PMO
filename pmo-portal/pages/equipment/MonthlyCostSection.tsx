import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { RecordEmptyState } from '@/src/components/blocks/RecordEmptyState';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StartHistory } from '@/src/components/dailyProfit/HomeProjectSection';
import { useToast } from '@/src/components/blocks/Toast';
import { DateField } from '@/src/components/blocks/fields';
import { CurrencyAmountField } from '@/src/components/blocks/fields/CurrencyAmountField';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { focusAfterRow } from '@/src/components/blocks/form/inlineRow';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import type { Column } from '@/src/components/templates/table';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { useAssetMonthlyCosts, useEndAssetMonthlyCost, useSaveAssetMonthlyCost } from '@/src/hooks/useEquipment';
import { useRentalTermHistory } from '@/src/hooks/useEquipmentAvailability';
import { effectiveCurrency, useGoverningCurrency } from '@/src/hooks/useGoverningCurrency';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useNonWorkingDates } from '@/src/hooks/useWorkOrderDailyTarget';
import { useRevenuePlanSettings } from '@/src/hooks/useWorkOrderRevenuePlan';
import type { MonthlyCostRow } from '@/src/lib/dailyProfit/contract';
import { formatCurrency, formatDay, formatExactMoney, formatMonthYear, normalizeLocalizedDecimal } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { parseRefusal, useRefusalText } from '@/src/lib/refusals';
import { addDays, monthEnd, monthStart } from '@/src/lib/reports/months';
import { useEquipmentCurrencyText } from './currencyText';
import { fromIso } from './equipmentWeek';

type Asset = { id: string; name: string; code: string; ownership?: string | null };
const exact = (amount: number, currency: string) => formatExactMoney(String(amount), currency, getNumberLocale(), { trimZeroFraction: true }) ?? '—';

/** Whole months from `from` up to and including `last`. */
function wholeMonths(from: string, last: string): number {
  const end = addDays(last, 1);
  const months = (Number(end.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(end.slice(5, 7)) - Number(from.slice(5, 7));
  return Math.max(0, months - (end.slice(8) < from.slice(8) ? 1 : 0));
}

/** How many working days the month of a day has: the working weekdays less the non-working dates. Null while the calendar is not known. */
function useWorkingDaysIn(enabled: boolean): (day: string) => number | null {
  const weekdays = useRevenuePlanSettings(enabled).data?.workingWeekdays;
  const dates = useNonWorkingDates(enabled).data;
  return (day) => {
    if (!weekdays || !dates) return null;
    const off = new Set(dates.map((d) => d.date));
    const last = monthEnd(monthStart(day));
    let days = 0;
    for (let d = monthStart(day); d <= last; d = addDays(d, 1)) if (weekdays.includes(new Date(`${d}T00:00:00Z`).getUTCDay() || 7) && !off.has(d)) days += 1;
    return days || null;
  };
}

/** Who may save the monthly cost of an owned machine. The record and the daily profit list share this rule. */
// eslint-disable-next-line react-refresh/only-export-components -- hook co-located with its section and shared with the daily profit list; HMR-only lint concern
export function useMaySetMachineCost(): boolean {
  const { realRole, effectiveRole } = useEffectiveRole();
  return usePermission()('transition', 'equipmentAvailability', { record: { viewOnly: realRole !== effectiveRole, ownership: 'owned' } });
}

/** The monthly cost of a machine, for daily profit. An owned machine has its own cost; a rented machine reads its rental terms. */
export function MonthlyCostSection({ asset }: { asset: Asset }) {
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const record = { viewOnly: realRole !== effectiveRole, ownership: asset.ownership ?? undefined };
  const mayWrite = may('transition', 'equipmentAvailability', { record });
  if (!mayWrite && !may('view', 'equipmentCosting')) return null;
  return asset.ownership === 'rented'
    ? <RentedCost asset={asset} mayOpenTerms={may('manage', 'equipmentAvailability', { record })} />
    : <OwnedCost asset={asset} mayWrite={mayWrite} />;
}

function RentedCost({ asset, mayOpenTerms }: { asset: Asset; mayOpenTerms: boolean }) {
  const { t } = useTranslation();
  const today = useOrgToday();
  const q = useRentalTermHistory(asset.id, true);
  const term = (q.data ?? []).find((r) => r.rented_from <= today && (r.rented_to === null || r.rented_to >= today));
  const rate = () => {
    const amount = exact(term!.rate, term!.currency);
    if (term!.basis === 'month') return t('dailyProfit:monthlyCost.perMonth', '{{amount}} per month', { amount });
    return term!.basis === 'day' ? t('dailyProfit:monthlyCost.rentedRateDay', '{{amount}} per day', { amount }) : t('dailyProfit:monthlyCost.rentedRateHour', '{{amount}} per hour', { amount });
  };
  return (
    <RecordSection title={t('dailyProfit:monthlyCost.title', 'Monthly cost')} data-testid="monthly-cost-section">
      {q.isPending ? <ListState variant="loading" rows={1} />
        : q.isError ? <ListState variant="error" title={t('dailyProfit:monthlyCost.loadError', 'The monthly cost could not be loaded.')} onRetry={() => void q.refetch()} retryLabel={t('dailyProfit:home.retry', 'Retry')} />
        : <div className="text-sm">
            {term ? <>
              <p className="text-base font-semibold tabular-nums">{rate()}</p>
              <p className="text-muted-foreground">{t('dailyProfit:monthlyCost.since', 'Since {{date}}', { date: formatDay(term.rented_from) })}</p>
            </> : <p>{t('dailyProfit:monthlyCost.rentedNone', 'No rental terms are in force today.')}</p>}
            <p className="mt-2 text-muted-foreground">{t('dailyProfit:monthlyCost.rentedReadOnly', 'From the rental terms. Change it there.')}{' '}
              {mayOpenTerms && <a href="#rental-terms" className="font-medium text-primary-text underline-offset-2 hover:underline">{t('dailyProfit:monthlyCost.openTerms', 'Open rental terms')}</a>}</p>
          </div>}
    </RecordSection>
  );
}

function OwnedCost({ asset, mayWrite }: { asset: Asset; mayWrite: boolean }) {
  const { t } = useTranslation();
  const today = useOrgToday();
  const q = useAssetMonthlyCosts(asset.id);
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState<MonthlyCostRow | null>(null);
  const rows = q.data ?? [];
  const current = rows.find((r) => r.startsOn <= today && (r.endsOn === null || r.endsOn >= today));
  const planned = rows.filter((r) => r.startsOn > today);
  const workingDaysIn = useWorkingDaysIn(Boolean(current) || adding);
  const days = workingDaysIn(today);
  const perMonth = (r: MonthlyCostRow) => t('dailyProfit:monthlyCost.perMonth', '{{amount}} per month', { amount: exact(r.amount, r.currency) });
  const used = (r: MonthlyCostRow) => {
    if (r.startsOn > today) return t('dailyProfit:monthlyCost.notUsed', 'Not used yet');
    const count = wholeMonths(r.startsOn, r.endsOn !== null && r.endsOn < today ? r.endsOn : today);
    return count ? t('dailyProfit:monthlyCost.usedFor', { count, defaultValue_one: 'Used for {{count}} month', defaultValue_other: 'Used for {{count}} months' })
      : t('dailyProfit:monthlyCost.usedForShort', 'Used for less than a month');
  };
  const addRef = useRef<HTMLButtonElement>(null);
  const endRef = useRef<HTMLButtonElement>(null);
  const add = (size?: 'sm') => <Button ref={addRef} variant="outline" size={size} className="max-sm:min-h-11" onClick={() => setAdding(true)}>{t('dailyProfit:monthlyCost.new', 'New cost')}</Button>;
  const columns: Column<MonthlyCostRow>[] = [
    { key: 'amount', header: t('dailyProfit:monthlyCost.columnAmount', 'Cost'), kind: 'primary', rowHeader: true, cell: (r) => <span className="whitespace-nowrap tabular-nums">{perMonth(r)}</span> },
    { key: 'from', header: t('dailyProfit:monthlyCost.columnFrom', 'Start'), cell: (r) => <span className="whitespace-nowrap">{formatDay(r.startsOn)}</span> },
    { key: 'until', header: t('dailyProfit:monthlyCost.columnUntil', 'End'), cell: (r) => <span className="whitespace-nowrap">{r.endsOn ? formatDay(r.endsOn) : t('dailyProfit:home.now', 'Now')}</span> },
    { key: 'used', header: t('dailyProfit:monthlyCost.columnUsed', 'Used'), cell: used },
    ...(mayWrite && current ? [{
      key: 'actions', kind: 'actions' as const, sortable: false,
      header: <span className="sr-only">{t('dailyProfit:leftOut.columns.action', 'Action')}</span>,
      cell: (r: MonthlyCostRow) => r.id === current.id
        ? <Button ref={endRef} variant="outline" size="sm" className="max-sm:min-h-11" onClick={() => setEnding(r)}>{t('dailyProfit:monthlyCost.end', 'End cost')}</Button>
        : null,
    }] : []),
  ];

  return (
    <RecordSection title={t('dailyProfit:monthlyCost.title', 'Monthly cost')} data-testid="monthly-cost-section" actions={mayWrite && rows.length > 0 ? add('sm') : undefined}>
      {q.isPending && <ListState variant="loading" rows={2} />}
      {!q.isPending && q.isError && <ListState variant="error" title={t('dailyProfit:monthlyCost.loadError', 'The monthly cost could not be loaded.')}
        onRetry={() => void q.refetch()} retryLabel={t('dailyProfit:home.retry', 'Retry')} />}
      {!q.isPending && !q.isError && (rows.length === 0
        ? <RecordEmptyState icon="dollar" title={t('dailyProfit:monthlyCost.empty', 'No monthly cost yet')}
            description={t('dailyProfit:monthlyCost.emptyBody', 'Without a monthly cost, the working days of this machine carry no cost. This machine is on the list of what is not counted.')}
            action={mayWrite ? add() : undefined} />
        : <div className="flex flex-col gap-[var(--space-group)]">
            <div className="text-sm text-muted-foreground">
              {current && <p>{t('dailyProfit:monthlyCost.current', 'Current monthly cost')}</p>}
              <p className="text-base font-semibold tabular-nums text-foreground">{current ? perMonth(current) : t('dailyProfit:monthlyCost.none', 'No monthly cost now')}</p>
              {current && <p>{t('dailyProfit:monthlyCost.since', 'Since {{date}}', { date: formatDay(current.startsOn) })}</p>}
              {current && days && <p>{t('dailyProfit:monthlyCost.perWorkingDay', 'Each working day in {{month}} carries 1/{{days}}: {{amount}}', { month: formatMonthYear(fromIso(today)), days, amount: formatCurrency(current.amount / days, current.currency) })}</p>}
              {planned.map((r) => <p key={r.id}>{t('dailyProfit:monthlyCost.planned', '{{amount}} per month from {{date}}', { amount: exact(r.amount, r.currency), date: formatDay(r.startsOn) })}</p>)}
            </div>
            <StartHistory<MonthlyCostRow> title={t('dailyProfit:monthlyCost.history', 'Cost history')} rows={rows} columns={columns} tableId="machine-monthly-costs" />
          </div>)}
      {adding && <CostDialog asset={asset} latest={rows[0]} today={today} workingDaysIn={workingDaysIn} onClose={() => { setAdding(false); focusAfterRow(() => addRef.current); }} />}
      {ending && <EndCostDialog asset={asset} row={ending} next={rows[rows.indexOf(ending) - 1]} onClose={() => { setEnding(null); focusAfterRow(() => endRef.current ?? addRef.current); }} />}
    </RecordSection>
  );
}

/** `latest`: the cost with the latest start, also one that is planned. A new cost starts after it, so no earlier cost is overwritten. */
function CostDialog({ asset, latest, today, workingDaysIn, onClose }: { asset: Asset; today: string; latest: MonthlyCostRow | undefined; workingDaysIn: (day: string) => number | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const save = useSaveAssetMonthlyCost();
  const refusal = useRefusalText();
  const currencyText = useEquipmentCurrencyText();
  const governing = useGoverningCurrency({});
  const currency = effectiveCurrency(governing);
  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | undefined>(undefined);
  const [startsOn, setStartsOn] = useState('');
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);

  const first = latest ? addDays(latest.startsOn, 1) : undefined;
  const tooEarly = Boolean(first && startsOn && startsOn < first);
  const days = startsOn && !tooEarly ? workingDaysIn(startsOn) : null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const value = normalizeLocalizedDecimal(amount, 2);
    const badAmount = value === null || Number(value) <= 0;
    if (badAmount) setAmountError(t('dailyProfit:monthlyCost.amountInvalid', 'Enter an amount above 0 with at most 2 decimals'));
    if (badAmount || tooEarly) { focusFirstInvalid(); return; }
    if (!startsOn || currency === null) return;
    try {
      await save.mutateAsync({ assetId: asset.id, amount: value, startsOn, currency });
      toast(t('dailyProfit:monthlyCost.saved', 'Monthly cost saved'), undefined, 'success');
      onClose();
    } catch (err) {
      if (parseRefusal(err)?.code === 'DP_BAD_AMOUNT') setAmountError(t('dailyProfit:monthlyCost.amountInvalid', 'Enter an amount above 0 with at most 2 decimals'));
      else { const { headline, detail } = refusal(err); setSubmitError({ headline, detail }); }
    }
  };

  return (
    <EntityFormModal open appValidates onClose={onClose} onSubmit={(e) => void submit(e)} title={t('dailyProfit:monthlyCost.formTitle', 'New monthly cost')}
      submitLabel={t('dailyProfit:monthlyCost.save', 'Save cost')} submitDisabled={!amount || !startsOn || currency === null} loading={save.isPending}
      dirty={Boolean(amount || startsOn)} submitError={submitError}>
      <p className="mb-[var(--space-group)] text-sm"><span className="font-medium">{asset.name}</span> <span className="text-muted-foreground">{asset.code}</span></p>
      <FormGrid>
        <CurrencyAmountField required label={t('dailyProfit:monthlyCost.amount', 'Amount per month')} value={amount} onChange={(v) => { setAmount(v); setAmountError(undefined); }}
          governing={governing} text={currencyText} error={amountError} />
        <DateField required label={t('dailyProfit:monthlyCost.start', 'Starts on')} value={startsOn} onChange={setStartsOn} min={first}
          error={tooEarly && latest && first ? (
            <span>{latest.startsOn > today
              ? t('dailyProfit:monthlyCost.earliestPlanned', 'A monthly cost is planned from {{date}}. Earliest {{first}}.', { date: formatDay(latest.startsOn), first: formatDay(first) })
              : t('dailyProfit:monthlyCost.earliest', 'The monthly cost started {{date}}. Earliest {{first}}.', { date: formatDay(latest.startsOn), first: formatDay(first) })}
              <Button type="button" size="sm" variant="outline" className="mt-2 flex text-foreground max-sm:min-h-11" onClick={() => setStartsOn(first)}>{t('dailyProfit:home.useDate', 'Use {{date}}', { date: formatDay(first) })}</Button></span>
          ) : undefined}
          helper={days ? t('dailyProfit:monthlyCost.perDayHint', 'Each working day in {{month}} carries 1/{{days}} of this amount', { month: formatMonthYear(fromIso(startsOn)), days }) : undefined} />
      </FormGrid>
    </EntityFormModal>
  );
}

/** Ends a monthly cost on its last day. `next`: the cost that starts after it, if any. */
function EndCostDialog({ asset, row, next, onClose }: { asset: Asset; row: MonthlyCostRow; next: MonthlyCostRow | undefined; onClose: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const end = useEndAssetMonthlyCost();
  const refusal = useRefusalText();
  const [endsOn, setEndsOn] = useState('');
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);

  const beforeNext = next ? addDays(next.startsOn, -1) : undefined;
  const tooEarly = Boolean(endsOn && endsOn < row.startsOn);
  const tooLate = Boolean(beforeNext && endsOn && endsOn > beforeNext);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (tooEarly || tooLate) { focusFirstInvalid(); return; }
    if (!endsOn) return;
    try {
      await end.mutateAsync({ id: row.id, endsOn });
      toast(t('dailyProfit:monthlyCost.ended', 'Monthly cost ended'), undefined, 'success');
      onClose();
    } catch (err) {
      const { headline, detail } = refusal(err);
      setSubmitError({ headline, detail });
    }
  };

  return (
    <EntityFormModal open appValidates onClose={onClose} onSubmit={(e) => void submit(e)} title={t('dailyProfit:monthlyCost.endTitle', 'End monthly cost')}
      submitLabel={t('dailyProfit:monthlyCost.end', 'End cost')} submitDisabled={!endsOn || end.isPending} loading={end.isPending}
      dirty={Boolean(endsOn)} submitError={submitError}>
      <p className="mb-[var(--space-group)] text-sm"><span className="font-medium">{asset.name}</span> <span className="text-muted-foreground">{asset.code}</span></p>
      <FormGrid>
        <DateField required label={t('dailyProfit:monthlyCost.endsOn', 'Last day')} value={endsOn} onChange={setEndsOn} min={row.startsOn} max={beforeNext} disabled={end.isPending}
          error={tooEarly
            ? t('dailyProfit:monthlyCost.endBeforeStart', 'The last day cannot be before {{date}}.', { date: formatDay(row.startsOn) })
            : tooLate && next && beforeNext
              ? t('dailyProfit:monthlyCost.endAfterNext', 'The next monthly cost starts {{date}}. Latest {{latest}}.', { date: formatDay(next.startsOn), latest: formatDay(beforeNext) })
              : undefined} />
      </FormGrid>
    </EntityFormModal>
  );
}
