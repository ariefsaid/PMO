import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/components/shadcn/cn';
import { formatNumberExact } from '@/src/lib/format';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { MobileActionBar } from './MobileActionBar';

export interface MobileActionStripProps {
  total: number;
  submitLabel?: string;
  reason?: string;
  statusText?: string | null;
  /** Target State 10: the last save failed — the outline button offers a retry and the status turns destructive. */
  saveFailed?: boolean;
  canSave: boolean;
  canSubmit: boolean;
  showSubmitHint?: boolean;
  saving?: boolean;
  submitting?: boolean;
  onSave: () => void;
  onSubmit: () => void;
}

/** Phone-only timesheet completion controls, kept clear of the device safe area. */
export const MobileActionStrip: React.FC<MobileActionStripProps> = ({
  total,
  submitLabel,
  reason,
  statusText,
  saveFailed = false,
  canSave,
  canSubmit,
  showSubmitHint = false,
  saving = false,
  submitting = false,
  onSave,
  onSubmit,
}) => {
  const { t } = useTranslation();
  const reasonId = useId();
  const shownReason = reason ?? (showSubmitHint ? t('timesheets.enterHoursToSubmit', 'Enter hours to submit') : undefined);
  const appEnv = (import.meta.env.VITE_APP_ENV ?? '').trim().toLowerCase();
  const hasEnvironmentBadge = appEnv !== '' && appEnv !== 'prod' && appEnv !== 'production';

  return (
    <MobileActionBar
      data-testid="timesheets-mobile-action-strip"
      className="fixed inset-x-0 z-20 border-t border-border bg-background px-3 pt-2 md:hidden"
      style={{
        // #2061: sit above the phone bottom bar (the token is 0px above the phone breakpoint).
        bottom: 'var(--phone-nav-height)',
        paddingBottom: `calc(env(safe-area-inset-bottom) + ${hasEnvironmentBadge ? '2.75rem' : '0.5rem'})`,
      }}
    >
      {/* VD-10: two lines — the status/reason line above ONE row of matched-height buttons. The
          week-total heading is screen-reader-only while the submit label already names the hours. */}
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-1.5">
        <p className={cn('text-center text-control font-semibold tabular text-foreground', submitLabel && 'sr-only')}>
          {t('timesheets.hoursThisWeek', '{{hours}} hours this week', {
            hours: formatNumberExact(total),
          })}
        </p>
        <span
          id={shownReason && shownReason === statusText ? reasonId : undefined}
          data-testid="timesheets-save-status"
          role="status"
          className={cn('block text-center text-control', saveFailed && statusText != null ? 'text-destructive-text' : 'text-muted-foreground')}
        >
          {saveFailed && statusText != null && <Icon name="alert" aria-hidden className="mr-1 inline-block size-3.5" />}
          {statusText ?? ''}
        </span>
        {shownReason && shownReason !== statusText && (
          <p id={shownReason ? reasonId : undefined} className="text-center text-control text-muted-foreground">
            {shownReason}
          </p>
        )}
        {/* VD-10: `1fr_1.6fr` gives the long submit label the wider share so both buttons stay
            single-line at one 44px height (no checkmark icons eating the label's room). */}
        <div className="grid grid-cols-[1fr_1.6fr] gap-2">
          <Button
            variant="outline"
            className="touch-target min-h-11 w-full"
            onClick={onSave}
            disabled={!canSave || saving || submitting}
            loading={saving}
          >
            {saveFailed
              ? t('timesheets:retrySave', 'Retry save')
              : saving ? t('timesheets:saveState.savingShort', 'Saving') : t('timesheets.saveDraft', 'Save draft')}
          </Button>
          <Button
            variant="primary"
            className="touch-target h-auto min-h-11 w-full min-w-0 whitespace-normal py-2 text-center"
            onClick={onSubmit}
            disabled={!canSubmit || saving || submitting}
            loading={submitting}
            aria-describedby={shownReason ? reasonId : undefined}
          >
            {submitLabel ?? t('timesheets.submitWeek', 'Submit week')}
          </Button>
        </div>
      </div>
    </MobileActionBar>
  );
};
