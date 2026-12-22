import React from 'react';
import { useTranslation } from 'react-i18next';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { Icon } from '@/src/components/blocks/Icon';
import { Button } from '@/src/components/shadcn/button';
import type { DecisionOutcome } from './decisionOutcomeContext';

/** The announced success line after a decision: what happened and which item opens next. */
export const DecisionOutcomeBanner: React.FC<{ outcome: DecisionOutcome | null; onDismiss: () => void }> = ({ outcome, onDismiss }) => {
  const { t } = useTranslation('approvalInbox');
  if (!outcome) return null;
  const warning = outcome.tone === 'warning';
  return (
    <StatusNotice
      tone={warning ? 'warning' : 'plain'}
      layout="row"
      role={warning ? 'alert' : 'status'}
      data-testid="decision-outcome"
      className={warning ? 'mb-3 items-center' : 'mb-3 items-center border-success/30 bg-success/10'}
    >
      <Icon name={warning ? 'alert' : 'check'} className={warning ? 'size-4 shrink-0' : 'size-4 shrink-0 text-success-text'} aria-hidden />
      <p className="min-w-0 flex-1 text-control text-foreground">
        <span className="font-semibold">{outcome.headline}</span>
        {outcome.detail && <span>{'. '}{outcome.detail}</span>}
      </p>
      <Button type="button" variant="ghost" size="sm" onClick={onDismiss} className="shrink-0">{t('outcome.dismiss', 'Dismiss')}</Button>
    </StatusNotice>
  );
};
