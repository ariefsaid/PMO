import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/components/shadcn/cn';

/** #1574: how far a task is from its baseline: "+7 d", "2 d early", "On time". `worst` marks the one latest row. */
export const VarianceLabel: React.FC<{ days: number; worst?: boolean; className?: string }> = ({ days, worst, className }) => {
  const { t } = useTranslation('project');
  return (
    <span data-testid="variance-label" data-worst={worst || undefined} className={cn('whitespace-nowrap tabular-nums', worst ? 'text-destructive-text' : 'text-muted-foreground', className)}>
      {days > 0 ? t('projectDetail.baseline.late', '+{{count}} d', { count: days })
        : days < 0 ? t('projectDetail.baseline.early', '{{count}} d early', { count: -days })
          : t('projectDetail.baseline.onTime', 'On time')}
    </span>
  );
};
