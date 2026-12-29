import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { Icon } from '@/src/components/blocks/Icon';
import { Button } from '@/src/components/shadcn/button';
import { cn } from '@/src/components/shadcn/cn';
import type { DecisionOutcome } from './decisionOutcomeContext';

/** The one next step the line can offer. `ariaLabel` starts with `label` and names the item. */
export interface DecisionOutcomeAction { label: string; ariaLabel?: string; onClick: () => void }

/** The announced success line after a decision: what happened, which item is next and, when given, the button that opens it. */
export const DecisionOutcomeBanner: React.FC<{ outcome: DecisionOutcome | null; action?: DecisionOutcomeAction; onDismiss: () => void }> = ({ outcome, action, onDismiss }) => {
  const { t } = useTranslation('approvalInbox');
  const actionRef = useRef<HTMLButtonElement>(null);
  const outcomeId = outcome?.id;
  // The button that was pressed is gone after a decision, so the focus moves to the next step. Once per outcome only.
  useEffect(() => { if (outcomeId !== undefined) actionRef.current?.focus(); }, [outcomeId]);
  if (!outcome) return null;
  const warning = outcome.tone === 'warning';
  return (
    <StatusNotice
      tone={warning ? 'warning' : 'plain'}
      layout="row"
      role={warning ? 'alert' : 'status'}
      data-testid="decision-outcome"
      className={cn('mb-3 items-center', !warning && 'border-success/30 bg-success/10', action && 'max-sm:flex-col max-sm:items-stretch')}
    >
      <div className={cn('flex min-w-0 flex-1 items-center gap-2.5', action && 'max-sm:items-start')}>
        <Icon name={warning ? 'alert' : 'check'} className={warning ? 'size-4 shrink-0' : 'size-4 shrink-0 text-success-text'} aria-hidden />
        <p className="min-w-0 flex-1 text-control text-foreground">
          <span className="font-semibold">{outcome.headline}</span>
          {outcome.detail && <span>{'. '}{outcome.detail}</span>}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {action && <Button ref={actionRef} type="button" aria-label={action.ariaLabel} onClick={action.onClick} className="max-sm:min-h-11 max-sm:flex-1">{action.label}</Button>}
        <Button type="button" variant="ghost" size="sm" onClick={onDismiss} className={cn('shrink-0', action && 'max-sm:min-h-11')}>{t('outcome.dismiss', 'Dismiss')}</Button>
      </div>
    </StatusNotice>
  );
};
