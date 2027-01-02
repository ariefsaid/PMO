import React from 'react';
import { useTranslation } from 'react-i18next';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { formatDay, formatNumberExact, formatTableMoney } from '@/src/lib/format';
import { cn } from '@/src/lib/ui/cn';
import type { ProjectLabourCost } from '@/src/lib/projectFinances';
import type { EarlierLabour } from '@/src/lib/workOrderPlanVsActual';

/** What a table puts in its own columns: the title, the amount, and the marker for a column that holds no figure. */
export interface EarlierLabourCells { title: React.ReactNode; amount: React.ReactNode | null; marker: React.ReactNode }

interface Props {
  labour: EarlierLabour | null;
  /** The start date of labour in project cost (`YYYY-MM-DD`); null when that read failed. */
  from: string | null | undefined;
  testId: string;
  /** The side inset of the list above, so the line stands on the same edges; a drawer has none. */
  inset?: string;
  /** The table above the line. On a desktop it receives the cells to draw as its own last row; on a phone, and when there is nothing before the date, it receives null. */
  children?: (cells: EarlierLabourCells | null) => React.ReactNode;
}

/**
 * Labour before the start date: worked and approved, but not in project cost. One line, the same words on every page.
 * No hour before the date = no line, never a zero. A reader who may not see prices gets the hours; nothing says that
 * an amount exists. It names no person, no rate and no single day.
 */
export const EarlierLabourLine: React.FC<Props> = ({ labour, from, testId, inset = 'px-4', children }) => {
  const { t } = useTranslation('workOrderPva');
  const desktop = useIsDesktop();
  const maySeePrices = useMaySeePrices();
  if (!labour) return <>{children?.(null)}</>;

  const title = from
    ? t('earlierLabour.title', 'Labour before {{date}}', { date: formatDay(from) })
    : t('earlierLabour.titleNoDate', 'Labour before the start date');
  const unknown = t('earlierLabour.unknown', 'Unknown');
  const amount = !maySeePrices ? null : labour.amount === null || labour.currency === null ? unknown : formatTableMoney(labour.amount, labour.currency) ?? unknown;
  const hours = formatNumberExact(labour.hours);
  const note = labour.unpricedHours > 0
    ? t('earlierLabour.noteUnpriced', { count: labour.hours, hours, unpriced: formatNumberExact(labour.unpricedHours), defaultValue_one: '{{hours}} hour, {{unpriced}} without a rate. Not counted in project cost.', defaultValue_other: '{{hours}} hours, {{unpriced}} hours without a rate. Not counted in project cost.' })
    : t('earlierLabour.note', { count: labour.hours, hours, defaultValue_one: '{{hours}} hour. Not counted in project cost.', defaultValue_other: '{{hours}} hours. Not counted in project cost.' });
  const amountText = amount === null ? null : <span className="font-normal tabular-nums text-muted-foreground" data-testid={`${testId}-amount`}>{amount}</span>;
  const titleText = <span className="font-medium text-muted-foreground" data-testid={`${testId}-title`}>{title}</span>;

  if (children && desktop) return (
    <>
      {children({ title: titleText, amount: amountText, marker: <span className="font-normal text-muted-foreground">—</span> })}
      <p className={cn('border-b border-border bg-surface-table-head pb-3 text-sm text-muted-foreground', inset)} data-testid={testId}>{note}</p>
    </>
  );
  return (
    <>
      {children?.(null)}
      <div className={cn('border-t border-border py-3 text-sm text-muted-foreground', inset)} data-testid={testId}>
        <p className="flex items-baseline justify-between gap-4">{titleText}{amountText}</p>
        <p className="mt-1">{note}</p>
      </div>
    </>
  );
};

/** Says how much labour the project cost of a report holds. Nothing while the organisation does not count labour, or when it could not be added. */
export const LabourIncludedNote: React.FC<{ labour: ProjectLabourCost | undefined; currency: string | null }> = ({ labour, currency }) => {
  const { t } = useTranslation('workOrderPva');
  const amount = labour?.amount && currency ? formatTableMoney(labour.amount, currency) : null;
  return amount ? <p className="text-sm text-muted-foreground" data-testid="labour-included">{t('labourIncluded.amount', 'Project cost includes labour {{amount}}, hours times rate.', { amount })}</p> : null;
};
