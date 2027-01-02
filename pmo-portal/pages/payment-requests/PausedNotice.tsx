import type React from 'react';
import { useTranslation } from 'react-i18next';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { Icon } from '@/src/components/blocks/Icon';

export interface PausedNoticeProps {
  paused: boolean;
  /** What the reader can still do, such as the cancel of an open request. */
  action?: React.ReactNode;
}

/** Says that payment requests are paused, because a connected system owns purchases in this organisation. The list, the form, the request and the payment lists show it. */
export const PausedNotice: React.FC<PausedNoticeProps> = ({ paused, action }) => {
  const { t } = useTranslation('paymentRequests');
  if (!paused) return null;
  return (
    <StatusNotice tone="warning" density="roomy" layout="row" foreground role="status" className="mb-[var(--space-panel-gap)] flex-wrap">
      <Icon name="info" aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{t('paused.title', 'Payment requests are paused')}</p>
        <p className="text-muted-foreground">{t('paused.text', 'A connected system owns supplier invoices in this organisation. You can read requests. Finance can cancel the open ones.')}</p>
      </div>
      {action}
    </StatusNotice>
  );
};
