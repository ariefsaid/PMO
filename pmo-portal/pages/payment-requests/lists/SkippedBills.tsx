import React from 'react';
import { useTranslation } from 'react-i18next';
import { Table, TableBody, TableCell, TableRow } from '@/src/components/shadcn/table';
import type { PaymentListSkipReason } from '@/src/lib/paymentRequests/contract';
import { LINE_CELL, LineHead } from './listParts';

export interface SkippedBill { id: string; title: string; number: string | null; reason: PaymentListSkipReason; list_title: string | null }

/** The bills and claims that an addition left out, each with its reason. The picker and the Payables action show it. */
export const SkippedBills: React.FC<{ skipped: readonly SkippedBill[]; heading?: boolean }> = ({ skipped, heading = true }) => {
  const { t } = useTranslation('paymentLists');
  if (skipped.length === 0) return null;
  const why = (bill: SkippedBill) => (bill.reason === 'on_other_list' ? t('add.onList', { list: bill.list_title ?? '' }) : bill.reason === 'nothing_open' ? t('add.nothingOpen') : t('add.notLive'));
  return (
    <section className="grid gap-2">
      {heading && <h3 className="font-semibold">{t('add.left', { count: skipped.length })}</h3>}
      <div className="overflow-hidden rounded-lg ring-1 ring-border">
        <Table aria-label={t('add.left', { count: skipped.length })}>
          <LineHead columns={[{ key: 'bill', label: t('add.bill') }, { key: 'reason', label: t('add.reason'), className: 'w-1/2' }]} />
          <TableBody>
            {skipped.map((bill) => <TableRow key={bill.id}><TableCell className={`${LINE_CELL} break-words`}><span className="block font-medium">{bill.title}</span>{bill.number && <span className="block text-muted-foreground">{bill.number}</span>}</TableCell><TableCell className={LINE_CELL}>{why(bill)}</TableCell></TableRow>)}
          </TableBody>
        </Table>
      </div>
    </section>
  );
};
