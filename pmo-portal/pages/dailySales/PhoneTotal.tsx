import React, { useId, useState } from 'react';
import type { TFunction } from 'i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { cn } from '@/src/components/shadcn/cn';
import type { PhoneTotalRow } from './dailySalesSummary';

/**
 * The totals on a phone (picture ds-phone, middle frame). Closed, one line: "Validated" and its short amount. Opened,
 * both figures with their exact amount and lines, then the findings, one to a line. The opened part stays in the page,
 * hidden while closed.
 */
export const PhoneTotal: React.FC<{ t: TFunction; rows: PhoneTotalRow[]; findings: React.ReactNode; notice?: React.ReactNode }> = ({ t, rows, findings, notice }) => {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const first = rows[0];
  if (!first) return null;
  return (
    <div data-testid="daily-sales-phone-total" className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left"
      >
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2"><span>{first.label}</span><span className="font-semibold tabular-nums">{first.short}</span></span>
        <Icon name="chev" className={cn('size-4 shrink-0 transition-transform', open ? '-rotate-90' : 'rotate-90')} aria-hidden="true" />
      </button>
      <div id={panel} role="region" aria-label={t('phone.total')} hidden={!open} className="border-t px-3 pb-2">
        {rows.map((row) => (
          <button key={row.key} type="button" data-testid={`daily-sales-figure-${row.key}`} onClick={row.onClick} className="flex w-full items-start justify-between gap-3 py-2 text-left">
            <span className="flex min-w-0 flex-col"><span>{row.label}</span><span className="text-muted-foreground">{row.lines}</span></span>
            <span className="shrink-0 font-medium tabular-nums">{row.amount}</span>
          </button>
        ))}
        {notice && <div className="pt-1">{notice}</div>}
        {findings}
      </div>
    </div>
  );
};
