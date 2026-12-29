import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import type { PayBlock, PayBlockReason } from '@/src/lib/procurement/payBlock';

export interface PayBlockNoteProps {
  /** Why the pay buttons are off; null while they are on. */
  block: PayBlock | null;
  /** A bill's match could not be read: the buttons stay as they are and the database still checks the payment. */
  readFailed: boolean;
  billLabel: string;
  /** The person may write bill lines (record_bill_match_lines). */
  canFill: boolean;
  onFill: () => void;
  onView: () => void;
  onRetry: () => void;
}

/**
 * #3864: the line beside the off "Mark as Paid" and payment-record buttons. A bill with no lines says so and offers the
 * bill lines dialog; a bill held for another reason names it in the words of the match drawer. Presentational: the rule is
 * `payBlock`, the database stays the authority.
 */
export const PayBlockNote: React.FC<PayBlockNoteProps> = ({ block, readFailed, billLabel, canFill, onFill, onView, onRetry }) => {
  const { t } = useTranslation(['procurement', 'common']);
  if (!block && !readFailed) return null;
  if (!block) {
    return (
      <p role="status" data-testid="pay-block-read-failed" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>{t('procurement:threeWayMatch.payOff.readFailed', 'The bill match could not be read. A payment is still checked when you record it.')}</span>
        <Button variant="ghost" size="sm" onClick={onRetry}>{t('common:admin.retry', 'Retry')}</Button>
      </p>
    );
  }
  const reasonText: Record<PayBlockReason, string> = {
    no_lines: t('procurement:threeWayMatch.reason.noLines', 'No match lines recorded'),
    amount_mismatch: t('procurement:threeWayMatch.reason.amountMismatch', 'Bill amount differs from its lines'),
    not_on_order: t('procurement:threeWayMatch.reason.notOnOrder', 'Not on the order'),
    over_received: t('procurement:threeWayMatch.reason.overReceived', 'Billed more than received'),
    over_ordered: t('procurement:threeWayMatch.reason.overOrdered', 'Billed more than ordered'),
    price_variance: t('procurement:threeWayMatch.reason.priceVariance', 'Rate above the order rate'),
  };
  const noLines = block.kind === 'noLines';
  return (
    <div role="status" data-testid="pay-block-note" className="flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center">
      <p>
        {noLines
          ? t('procurement:threeWayMatch.payOff.noLines', 'Payment cannot be recorded yet. The lines of bill {{bill}} are not filled, so the bill cannot be matched to the order.', { bill: billLabel })
          : t('procurement:threeWayMatch.payOff.held', 'Payment cannot be recorded yet. {{reason}}', { reason: block.reasons.map((reason) => reasonText[reason]).join(' · ') })}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {noLines && canFill && <Button variant="primary" size="sm" className="min-h-11 sm:min-h-0" onClick={onFill}>{t('procurement:threeWayMatch.payOff.fill', 'Fill bill lines')}</Button>}
        <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-0" onClick={onView}>{t('procurement:threeWayMatch.payOff.view', 'View match')}</Button>
      </div>
    </div>
  );
};
