import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { DecisionBar } from '@/src/components/blocks/DecisionBar';
import type { DecisionQueueKind } from './decisionQueueItems';

type Translate = (key: string, fallback: string) => string;

/** The record's own name for the button. One literal call per kind so the catalogue gate finds each key. */
function recordName(kind: DecisionQueueKind, t: Translate): string {
  switch (kind) {
    case 'material': return t('approvalInbox:recordBar.names.material', 'material request');
    case 'daily_report': return t('approvalInbox:recordBar.names.daily_report', 'daily report');
    case 'work_order_issue': return t('approvalInbox:recordBar.names.work_order_issue', 'work order');
    case 'delivery_record': return t('approvalInbox:recordBar.names.delivery_record', 'delivery');
    case 'work_order_acceptance': return t('approvalInbox:recordBar.names.work_order_acceptance', 'client acceptance');
    case 'transfer_receipt': return t('approvalInbox:recordBar.names.transfer_receipt', 'transfer');
    case 'quantity_change': return t('approvalInbox:recordBar.names.quantity_change', 'quantity change');
    case 'certificate': return t('approvalInbox:recordBar.names.certificate', 'certificate');
    case 'equipment_plan': return t('approvalInbox:recordBar.names.equipment_plan', 'equipment plan');
    case 'check_in': return t('approvalInbox:recordBar.names.check_in', 'clock-ins');
    case 'stock_writeoff': return t('approvalInbox:recordBar.names.stock_writeoff', 'stock document');
    case 'attendance_decision': return t('approvalInbox:recordBar.names.attendance_decision', 'site report');
    case 'order_receiving': return t('approvalInbox:recordBar.names.order_receiving', 'receiving');
    case 'payment_request': return t('approvalInbox:recordBar.names.payment_request', 'payment request');
    case 'payment_list': return t('approvalInbox:recordBar.names.payment_list', 'payment list');
    case 'imprest': return t('approvalInbox:recordBar.names.imprest', 'site cash');
    default: return t('approvalInbox:recordBar.recordFallback', 'record');
  }
}

/** For a kind decided on its own page: the sentence that says so and one button that names the record. */
export const DecisionRecordBar: React.FC<{
  kind: DecisionQueueKind;
  href: string;
  state?: unknown;
  /** Evidence is missing or still loading: the button is held, with no link. */
  blocked: boolean;
  /** Extra status line, such as "Evidence has not loaded". */
  note?: React.ReactNode;
}> = ({ kind, href, state, blocked, note }) => {
  const { t } = useTranslation();
  const label = t('approvalInbox:recordBar.open', 'Open {{record}}', { record: recordName(kind, t as unknown as Translate) });
  return (
    <DecisionBar>
      <div className="flex w-full flex-wrap items-center justify-end gap-x-4 gap-y-2 max-sm:flex-col max-sm:items-stretch">
        <span className="text-control text-muted-foreground">{t('approvalInbox:recordBar.onRecordPage', 'The decision is made on the record page.')}</span>
        {note}
        {blocked
          ? <Button variant="primary" size="sm" disabled className="max-sm:w-full">{label}</Button>
          : <Link data-return-open="record-bar" to={href} state={state} className={buttonClasses('primary', 'sm', 'max-sm:w-full')}>{label} <span aria-hidden="true">›</span></Link>}
      </div>
    </DecisionBar>
  );
};
