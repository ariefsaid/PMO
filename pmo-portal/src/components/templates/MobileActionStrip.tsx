import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumberExact } from '@/src/lib/format';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { MobileActionBar } from './MobileActionBar';

export interface MobileActionStripProps {
  total: number;
  submitLabel?: string;
  reason?: string;
  statusText?: string | null;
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
      <div className="mx-auto flex max-w-5xl flex-col gap-2">
        <p className="text-center text-control font-semibold tabular text-foreground">
          {t('timesheets.hoursThisWeek', '{{hours}} hours this week', {
            hours: formatNumberExact(total),
          })}
        </p>
        {(shownReason || statusText) && (
          <p id={shownReason ? reasonId : undefined} className="text-center text-control text-muted-foreground">
            {shownReason ?? statusText}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            className="touch-target w-full"
            onClick={onSave}
            disabled={!canSave || saving || submitting}
            loading={saving}
          >
            <Icon name="check" aria-hidden />
            {t('timesheets.saveDraft', 'Save draft')}
          </Button>
          <Button
            variant="primary"
            className="touch-target h-auto min-h-11 w-full min-w-0 whitespace-normal py-2 text-center"
            onClick={onSubmit}
            disabled={!canSubmit || saving || submitting}
            loading={submitting}
            aria-describedby={shownReason ? reasonId : undefined}
          >
            <Icon name="check" aria-hidden />
            {submitLabel ?? t('timesheets.submitWeek', 'Submit week')}
          </Button>
        </div>
      </div>
    </MobileActionBar>
  );
};
