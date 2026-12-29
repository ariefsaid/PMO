import { ListState } from '@/src/components/blocks/ListState';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { cn } from '@/src/components/shadcn/cn';
import { Icon } from '@/src/components/blocks/Icon';
import { SheetSubRows } from '@/src/components/templates/FormLines';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { formatDay } from '@/src/lib/format';
import { quantityText } from '@/src/lib/stockFormat';
import { usePriorRequests } from '@/src/hooks/useMaterialRequests';

interface Props {
  workOrderId: string;
  itemId: string;
  excludeRequestId?: string | null;
  /** The "already requested" figure the line shows. */
  prior: number;
}

/** The "already requested N" figure, made tappable (a 44px target): it opens the earlier requests that add up to it. */
export const PriorRequestsToggle: React.FC<{ prior: number; open: boolean; onToggle: () => void; children: React.ReactNode }> = ({ prior, open, onToggle, children }) => {
  const { t } = useTranslation('materialRequests');
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} aria-label={t('form.priorToggle', { defaultValue: 'already requested {{prior}}', prior })}
      className="touch-target inline-flex min-h-11 items-center gap-1 sheet-grid:min-h-[var(--control-height)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      data-testid="mrq-prior-toggle">
      {children}
      <Icon name="chev" aria-hidden="true" className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
    </button>
  );
};

/**
 * The earlier requests behind the "already requested" figure, read only while open, as rows on the line grid's own columns:
 * request number and status under Item, needed-by under Plan, quantity under Requested before (so the rows add up in the
 * figure's column). What the requests do not cover is stock already sent to the work order, and the list says so instead of
 * leaving the figure unexplained. From `md` up it spans the whole line; on a phone it is a small list, quantity at the right.
 */
export const PriorRequestsList: React.FC<Props & { open: boolean; unit?: string }> = ({ workOrderId, itemId, excludeRequestId, prior, open, unit }) => {
  const { t } = useTranslation('materialRequests');
  const list = usePriorRequests(workOrderId, itemId, excludeRequestId, open);
  const hold = useHeldFailure(list.isError, list.isPending, { identity: `${workOrderId}|${itemId}`, fetching: open });
  if (!open) return null;
  const requested = (list.data ?? []).reduce((sum, r) => sum + r.quantity, 0);
  const sent = Math.max(0, Math.round((prior - requested) * 1000) / 1000);
  const qty = (n: number) => <>{quantityText(n)}{unit && <span className="text-muted-foreground"> {unit}</span>}</>;
  const row = 'grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 border-b border-border py-2.5 last:border-b-0 sheet-card:first:pt-0 sheet-card:last:pb-0 sheet-grid:items-center sheet-grid:gap-x-4 sheet-grid:[grid-template-columns:var(--form-lines-cols)]';
  const qtyCell = 'col-start-2 row-start-1 text-right tabular-nums sheet-grid:col-start-3';
  return (
    <SheetSubRows role="region" aria-label={t('form.priorTitle', 'Earlier requests for this item')} data-testid="mrq-prior-list" className="text-control text-foreground sheet-card:order-5 sheet-card:col-span-3">
      {hold.pending ? <p className="py-2.5">…</p>
        : hold.failed ? <ListState variant="error" quiet title={t('form.priorError', 'The earlier requests could not be loaded.')} retrying={hold.retrying} onRetry={() => void list.refetch()} />
          : (
            <>
              <div aria-hidden className="hidden gap-2 border-b border-border py-1.5 text-muted-foreground sheet-grid:grid sheet-grid:gap-x-4 sheet-grid:[grid-template-columns:var(--form-lines-cols)]">
                <span>{t('form.priorHeads.request', 'Earlier request')}</span>
                <span className="text-right">{t('form.priorHeads.needed', 'Needed by')}</span>
                <span className="text-right">{t('form.priorHeads.quantity', 'Quantity')}</span>
              </div>
              <ul>
                {(list.data ?? []).map((r) => (
                  <li key={r.requestId} className={row}>
                    <span className="flex min-w-0 flex-wrap items-center gap-2"><span className="record-id">{r.number}</span><StatusPill record="materialRequest" state={r.status} dot /></span>
                    <span className={qtyCell}>{qty(r.quantity)}</span>
                    <span className="col-start-1 row-start-2 text-muted-foreground sheet-grid:col-start-2 sheet-grid:row-start-1 sheet-grid:text-right sheet-grid:text-foreground">
                      <span className="sheet-grid:hidden">{t('form.priorNeeded', 'Needed by {{date}}', { date: formatDay(r.neededBy) })}</span>
                      <span className="hidden sheet-grid:inline">{formatDay(r.neededBy)}</span>
                    </span>
                  </li>
                ))}
                {sent > 0 && (
                  <li className={cn(row, 'text-muted-foreground')}>
                    <span className="sheet-grid:col-span-2">{t('form.priorSentLabel', 'Stock already sent to this work order')}</span>
                    <span className={qtyCell}>{qty(sent)}</span>
                  </li>
                )}
                {(list.data ?? []).length === 0 && sent === 0 && <li className="py-2.5">{t('form.priorNone', 'No earlier request for this item')}</li>}
                <li className={cn(row, 'font-semibold')}>
                  <span className="sheet-grid:col-span-2">{t('form.figures.prior', 'Requested before')}</span>
                  <span className={qtyCell}>{qty(prior)}</span>
                </li>
              </ul>
              <p className="py-2.5 text-muted-foreground" data-testid="mrq-prior-counted">{t('form.prior.counted', 'Counted: requests that are pending or approved, and stock already moved to the project. Draft, rejected and cancelled requests are not counted.')}</p>
            </>
          )}
    </SheetSubRows>
  );
};
