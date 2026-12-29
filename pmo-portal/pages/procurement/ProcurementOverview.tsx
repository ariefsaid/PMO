import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardDescription, CardHeader } from '@/src/components/shadcn/card';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { Badge } from '@/src/components/reui/badge';
import { Figure } from '@/src/components/blocks/figures';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/src/components/shadcn/table';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { formatCurrency, formatDay, formatNumber } from '@/src/lib/format';
import { itemsNetTotal } from '@/src/lib/itemsNet';
import type { ProcurementDetail } from '@/src/lib/db/procurementLifecycle';
import type { DetailRow } from './ProcurementOverviewTab';

// A line's amount from the same shared money code as the total, so a row and the total cannot differ.
const lineAmount = (item: { quantity: unknown; rate: unknown }, currency: string): string => {
  const amount = itemsNetTotal([{ quantity: item.quantity, rate: item.rate }]);
  return amount == null ? '—' : formatCurrency(amount, currency);
};

const day = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const shown = formatDay(value);
  return shown === '—' ? null : shown;
};

/**
 * The Overview body of a purchase: a details card of label and value pairs, then the line items with a totals box.
 * It reads the record only. Editing stays on the Details and Line items tabs.
 */
export const ProcurementOverview: React.FC<{ p: ProcurementDetail; detailRows: DetailRow[]; onAddLine?: () => void; children?: React.ReactNode }> = ({ p, detailRows, onAddLine, children }) => {
  const { t } = useTranslation('procurementRecord');
  const maySeePrices = useMaySeePrices();
  // The case code only: the header's pr_number and po_number columns are not proof that such a record exists.
  const reference = p.code ?? null;
  const rental = p.rental_from ? [day(p.rental_from), day(p.rental_to)].filter(Boolean).join(' - ') : null;
  const candidates: Array<DetailRow | null> = [
    reference ? { label: t('overview.reference', 'Reference'), value: <span className="record-id">{reference}</span> } : null,
    { label: t('overview.created', 'Created'), value: day(p.created_at) ?? '—' },
    day(p.needed_by) ? { label: t('overview.neededBy', 'Needed by'), value: day(p.needed_by) } : null,
    rental ? { label: t('overview.rental', 'Rental period'), value: rental } : null,
    maySeePrices ? { label: t('overview.value', 'Value'), value: <Figure>{formatCurrency(Number(p.total_value), p.currency)}</Figure> } : null,
    { label: t('overview.updated', 'Updated'), value: <time dateTime={p.updated_at}>{day(p.updated_at) ?? '—'}</time> },
  ];
  const extra = candidates.filter((row): row is DetailRow => row !== null);
  const rows = [...detailRows, ...extra];
  const net = itemsNetTotal(p.items);

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-0 py-0">
      <div data-testid="procurement-overview-details" role="region" aria-labelledby="po-overview-details" className="py-4">
        <CardHeader><h2 id="po-overview-details" data-slot="card-title" className="text-base leading-snug text-group font-semibold">{t('overview.details', 'Order details')}</h2><CardDescription>{t('recordFrame.details', 'Who asked, who approved and where it is booked.')}</CardDescription></CardHeader>
        <CardContent className="pt-3">
        <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2 sm:gap-y-3">
          {rows.map((row) => (
            // Phone: label on the left, value on the right, one line per fact. From sm up: the label over its value.
            <div key={row.label} className="flex min-w-0 items-baseline justify-between gap-4 border-b border-border py-2 last:border-b-0 sm:block sm:border-b-0 sm:py-0">
              <dt className="shrink-0 text-support font-medium text-muted-foreground">{row.label}</dt>
              <dd className="min-w-0 break-words text-right text-sm sm:mt-0.5 sm:text-left">{row.value}</dd>
            </div>
          ))}
        </dl>
        </CardContent>
      </div>
      <div data-testid="procurement-overview-lines" role="region" aria-labelledby="po-overview-lines" className="border-t border-border py-4">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2"><h2 id="po-overview-lines" data-slot="card-title" className="text-base leading-snug text-group font-semibold">{t('overview.lines', 'Line items')}</h2><Badge variant="secondary">{t('overview.linesCount', { count: p.items.length, defaultValue: '{{count}} lines' })}</Badge></div>
            {onAddLine && <Button variant="outline" size="sm" onClick={onAddLine}><Icon name="plus" />{t('recordFrame.addLine', 'Add line')}</Button>}
          </div>
          <CardDescription>{t('recordFrame.lines', 'Items, quantities and amounts.')}</CardDescription>
        </CardHeader>
        {p.items.length === 0 ? <div className="px-4"><ListState variant="empty" quiet title={t('overview.noLines', 'No line items yet.')} /></div> : (
          <Table scrollLabel={t('overview.linesTable', 'Line items table')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('overview.item', 'Item')}</TableHead>
                <TableHead className="text-right">{t('overview.quantity', 'Qty')}</TableHead>
                {maySeePrices && <TableHead className="text-right">{t('overview.unitPrice', 'Unit price')}</TableHead>}
                {maySeePrices && <TableHead className="text-right">{t('overview.amount', 'Amount')}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="whitespace-normal">
                    <span className="block font-medium">{item.name}</span>
                    {item.description && <span className="block text-support text-muted-foreground">{item.description}</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(Number(item.quantity))}</TableCell>
                  {maySeePrices && <TableCell className="text-right">{item.rate == null ? '—' : <Figure>{formatCurrency(Number(item.rate), p.currency)}</Figure>}</TableCell>}
                  {maySeePrices && <TableCell className="text-right"><Figure>{lineAmount(item, p.currency)}</Figure></TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {p.items.length > 0 && maySeePrices && (
          <div data-testid="procurement-overview-totals" className="flex justify-end border-t border-border px-4 py-3">
              <dl className="grid w-full max-w-xs grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 text-sm">
                {net != null && <><dt className="text-muted-foreground">{t('overview.subtotal', 'Line items total')}</dt><dd className="text-right"><Figure>{formatCurrency(net, p.currency)}</Figure></dd></>}
                <dt className="font-semibold">{t('overview.total', 'Request total')}</dt>
                <dd className="text-right"><Figure>{formatCurrency(Number(p.total_value), p.currency)}</Figure></dd>
              </dl>
          </div>
        )}
      </div>
      </Card>
      {children}
    </div>
  );
};
