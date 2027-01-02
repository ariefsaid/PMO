import React from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { cn } from '@/src/components/shadcn/cn';
import { ToggleGroup, ToggleGroupItem } from '@/src/components/shadcn/toggle-group';
import type { PaymentListDecision } from '@/src/lib/paymentRequests/contract';

/** "Pay" or "Not now" for one bill. The name of the group holds the name of the bill. */
export const DecisionToggle: React.FC<{ bill: string; value: PaymentListDecision | null; onChange: (value: PaymentListDecision) => void; large?: boolean; disabled?: boolean }> = ({ bill, value, onChange, large = false, disabled }) => {
  const { t } = useTranslation('paymentLists');
  const size = large ? 'h-[42px]' : undefined;
  return (
    <ToggleGroup aria-label={t('decide.group', { bill })} value={value} onValueChange={onChange} disabled={disabled} className={cn(large && 'min-w-0 flex-1')}>
      <ToggleGroupItem value="pay" className={size}>{value === 'pay' && <Icon name="check" aria-hidden />}{t('decide.pay')}</ToggleGroupItem>
      <ToggleGroupItem value="not_now" tone="foreground" className={size}>{t('decide.notNow')}</ToggleGroupItem>
    </ToggleGroup>
  );
};
