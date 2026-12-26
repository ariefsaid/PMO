import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { cn } from '@/src/lib/ui/cn';

/** Retry beside a short failure line: outlined with its icon, so it reads as a control (the approved failed-section picture, #3630). */
export const RetryButton: React.FC<{ onRetry: () => void; retrying?: boolean }> = ({ onRetry, retrying = false }) => {
  const { t } = useTranslation('project');
  return (
    <Button variant="outline" size="sm" aria-disabled={retrying || undefined} onClick={retrying ? undefined : onRetry} className="max-sm:min-h-11 pointer-coarse:min-h-11">
      <Icon name="refresh" aria-hidden className={cn('size-4', retrying && 'animate-spin')} />
      {t('common.retry', 'Retry')}
    </Button>
  );
};
